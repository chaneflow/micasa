/**
 * 服务端生产/开发启动入口
 * 负责加载配置、初始化 SQLite 连接、监听端口并在优雅停机时执行 WAL checkpoint。
 */
import { loadConfig } from './config.js';
import { createDatabase } from './db/index.js';
import { createApp } from './app.js';
import { createLocalBackupSnapshot } from './services/backup.js';
import { archiveExpiredGatherings, resequenceGatheringIssueNos } from './services/queries.js';

const config = loadConfig();
const db = createDatabase(config.dbPath);
archiveExpiredGatherings(db);
resequenceGatheringIssueNos(db);
const app = createApp({ config, db });

// 每分钟自动扫描并归档已过聚会时间的场次（unref 避免阻断优雅停机）
const archiveTimer = setInterval(() => {
  try {
    archiveExpiredGatherings(db);
  } catch (err) {
    console.warn('[micasa] auto archive check failed:', err.message);
  }
}, 60 * 1000);
archiveTimer.unref();

// 周期自动生成本地 SQLite 热备快照（每周一次，保留最近 5 份，unref 避免阻断优雅停机）
const WEEKLY_BACKUP_MS = 7 * 24 * 60 * 60 * 1000;
const backupTimer =
  config.nodeEnv === 'production' && !db.memory
    ? setInterval(() => {
        createLocalBackupSnapshot(db, config.backupsDir, { keep: 5, tag: 'weekly' }).catch((err) => {
          console.warn('[backup] weekly snapshot failed:', err.message);
        });
      }, WEEKLY_BACKUP_MS)
    : null;
if (backupTimer) backupTimer.unref();

const server = app.listen(config.port, () => {
  console.log(`[micasa] server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
});

let isShuttingDown = false;

/** 优雅关闭 HTTP 服务、刷盘 WAL 日志并释放 SQLite 句柄（含重入保护与 5s 强制刷盘退出保底） */
function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[micasa] received ${signal}, closing gracefully...`);
  if (backupTimer) clearInterval(backupTimer);
  clearInterval(archiveTimer);

  const finalizeClose = (exitCode = 0) => {
    try {
      if (db.open) {
        db.pragma('wal_checkpoint(TRUNCATE)');
        db.close();
      }
    } catch {
      // 忽略停机刷盘异常
    }
    process.exit(exitCode);
  };

  const forceTimer = setTimeout(() => {
    console.warn('[micasa] graceful shutdown timed out, forcing WAL checkpoint and exit...');
    finalizeClose(0);
  }, 5000);
  forceTimer.unref();

  server.close(() => {
    clearTimeout(forceTimer);
    finalizeClose(0);
  });
  server.closeAllConnections?.();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
