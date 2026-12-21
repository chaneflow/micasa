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
