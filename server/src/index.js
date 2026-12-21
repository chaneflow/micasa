/**
 * 服务端生产/开发启动入口
 * 负责加载配置、初始化 SQLite 连接、监听端口并在优雅停机时执行 WAL checkpoint。
 */
import { loadConfig } from './config.js';
import { createDatabase } from './db/index.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = createDatabase(config.dbPath);
const app = createApp({ config, db });

const server = app.listen(config.port, () => {
  console.log(`[micasa] server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
});

/** 优雅关闭 HTTP 服务、刷盘 WAL 日志并释放 SQLite 句柄 */
function shutdown(signal) {
  console.log(`[micasa] received ${signal}, closing gracefully...`);
  server.close(() => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // 忽略停机刷盘异常
    }
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
