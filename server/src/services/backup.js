/**
 * SQLite 在线一致性热备份导出服务
 * 通过 better-sqlite3 的 db.backup() 生成一致快照，并连同 uploads/ 打包为 ZIP 流下载。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import archiver from 'archiver';

/** 在线导出 micasa.db 快照与上传图片压缩包 */
export async function streamBackupZip(db, uploadsDir, res) {
  const tmpName = `micasa-backup-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.db`;
  const tmpDbPath = path.join(os.tmpdir(), tmpName);

  try {
    await db.backup(tmpDbPath);

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="micasa-backup-${stamp}.zip"`);

    const archive = archiver('zip', { zlib: { level: 6 } });

    const cleanup = () => {
      try {
        if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
      } catch {
        // ignore
      }
    };

    res.on('close', cleanup);
    archive.on('error', (err) => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ code: 5000, message: err.message });
      } else {
        res.destroy(err);
      }
    });

    archive.pipe(res);
    archive.file(tmpDbPath, { name: 'micasa.db' });

    if (uploadsDir && fs.existsSync(uploadsDir)) {
      archive.directory(uploadsDir, 'uploads');
    }

    await archive.finalize();
  } catch (err) {
    try {
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

/**
 * 在线生成本地轻量数据库快照（存于 data/backups/）并自动清理超出的历史快照
 * 适用于场次归档或周期定时备份，不阻塞业务请求。
 */
export async function createLocalBackupSnapshot(db, backupsDir, { keep = 5, tag = 'auto' } = {}) {
  if (!backupsDir) return null;
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeTag = String(tag || 'auto').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `micasa-${safeTag}-${stamp}.db`;
  const targetPath = path.join(backupsDir, fileName);

  await db.backup(targetPath);

  const files = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.db'))
    .map((e) => {
      const fullPath = path.join(backupsDir, e.name);
      return { name: e.name, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const old of files.slice(Math.max(1, keep))) {
    try {
      fs.unlinkSync(old.fullPath);
    } catch {
      // ignore
    }
  }

  return { fileName, targetPath, retainedCount: Math.min(files.length, Math.max(1, keep)) };
}
