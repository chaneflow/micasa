/**
 * 系统运维统计与孤儿上传文件清理服务
 * 提供数据库体积、上传目录磁盘占用、表记录数概览以及未引用 WebP 孤儿文件安全回收。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 递归枚举 uploads 下所有业务子目录中的文件 */
function listUploadFiles(uploadsDir) {
  const results = [];
  if (!uploadsDir || !fs.existsSync(uploadsDir)) return results;

  for (const sub of ['dishes', 'covers']) {
    const dir = path.join(uploadsDir, sub);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dir, entry.name);
      const stat = fs.statSync(fullPath);
      results.push({
        urlPath: `/uploads/${sub}/${entry.name}`,
        fullPath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
  }
  return results;
}

/** 汇总当前数据库所有被引用的上传图片相对路径 */
function collectReferencedUploadPaths(db) {
  const refs = new Set();
  const dishRows = db.prepare('SELECT thumb_url, image_url FROM dishes').all();
  for (const r of dishRows) {
    if (r.thumb_url) refs.add(r.thumb_url);
    if (r.image_url) refs.add(r.image_url);
  }
  const gatheringRows = db.prepare('SELECT cover_url FROM gatherings').all();
  for (const r of gatheringRows) {
    if (r.cover_url) refs.add(r.cover_url);
  }
  return refs;
}

/** 查询数据库与上传存储体积、记录数及可清理孤儿文件数 */
export function getOpsStats(db, config, { orphanMinAgeMs = 60_000 } = {}) {
  let dbBytes = 0;
  if (config.dbPath && config.dbPath !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${config.dbPath}${suffix}`;
      if (fs.existsSync(f)) {
        dbBytes += fs.statSync(f).size;
      }
    }
  }

  const files = listUploadFiles(config.uploadsDir);
  const refs = collectReferencedUploadPaths(db);
  const now = Date.now();

  let uploadsBytes = 0;
  let orphanCount = 0;
  let orphanBytes = 0;

  for (const f of files) {
    uploadsBytes += f.size;
    if (!refs.has(f.urlPath) && now - f.mtimeMs >= orphanMinAgeMs) {
      orphanCount += 1;
      orphanBytes += f.size;
    }
  }

  const counts = {
    gatherings: db.prepare('SELECT COUNT(*) AS c FROM gatherings').get().c,
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    dishes: db.prepare('SELECT COUNT(*) AS c FROM dishes').get().c,
    orders: db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'active'").get().c,
  };

  let backupCount = 0;
  let backupBytes = 0;
  if (config.backupsDir && fs.existsSync(config.backupsDir)) {
    for (const entry of fs.readdirSync(config.backupsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.db')) continue;
      backupCount += 1;
      backupBytes += fs.statSync(path.join(config.backupsDir, entry.name)).size;
    }
  }

  return {
    dbBytes,
    uploadsBytes,
    uploadFileCount: files.length,
    orphanCount,
    orphanBytes,
    backupCount,
    backupBytes,
    counts,
  };
}

/**
 * 清理未被任何菜品或聚会场次引用的孤儿图片
 * 默认保留 60 秒内刚上传的文件，防止管理员正在编辑表单尚未保存时被误清理。
 */
export function cleanupOrphanUploads(db, uploadsDir, { minAgeMs = 60_000 } = {}) {
  const files = listUploadFiles(uploadsDir);
  const refs = collectReferencedUploadPaths(db);
  const now = Date.now();

  let deletedCount = 0;
  let freedBytes = 0;

  for (const f of files) {
    if (refs.has(f.urlPath)) continue;
    if (now - f.mtimeMs < minAgeMs) continue;
    try {
      fs.unlinkSync(f.fullPath);
      deletedCount += 1;
      freedBytes += f.size;
    } catch {
      // 忽略单文件并发删除异常
    }
  }

  return {
    scannedFiles: files.length,
    deletedCount,
    freedBytes,
  };
}
