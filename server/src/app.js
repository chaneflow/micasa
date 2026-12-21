/**
 * 应用入口与静态资源托管配置
 * 挂载 Gzip 压缩、安全响应头、/uploads、/fonts、/api/* 与 /admin SPA 静态产物，统一注册错误处理中间件。
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import { createHealthRouter } from './routes/health.js';
import { createMiniRouter } from './routes/mini/index.js';
import { createAdminRouter } from './routes/admin/index.js';
import { errorHandler } from './middleware/errorHandler.js';

/**
 * 构建 Express 实例（工厂函数形态便于测试直接注入 :memory: 数据库）
 */
export function createApp({ config, db }) {
  const app = express();

  // 信任反向代理头（飞牛 NAS 反代下准确提取 req.ip，避免限流误锁网关）
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  // 基础安全响应头
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // 开启 HTTP 压缩（跳过已压缩的二进制媒体与 ZIP 备份流，大幅优化家宽上行加载速度）
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.startsWith('/api/admin/backup/')) return false;
        return compression.filter(req, res);
      },
    })
  );

  app.use(express.json({ limit: '2mb' }));

  fs.mkdirSync(config.uploadsDir, { recursive: true });

  // 静态资源：上传图片（长期缓存）与 Instrument Serif 字体子集
  app.use(
    '/uploads',
    express.static(config.uploadsDir, {
      maxAge: '30d',
      immutable: true,
    })
  );

  app.use(
    '/fonts',
    express.static(config.fontsDir, {
      maxAge: '365d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
      },
    })
  );

  // 动态 API 禁止代理层误缓存
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // API 路由
  app.use('/api', createHealthRouter(db));
  app.use('/api/mini', createMiniRouter(db, config));
  app.use('/api/admin', createAdminRouter(db, config));

  // Web 管理后台静态托管于 /admin（带 hash 的静态资产长期缓存，HTML 不缓存）
  if (fs.existsSync(config.adminDistDir)) {
    app.use(
      '/admin',
      express.static(config.adminDistDir, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('/admin/*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.adminDistDir, 'index.html'));
    });
  }

  app.get('/', (_req, res) => {
    res.redirect('/admin/');
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ code: 4049, message: '接口不存在' });
  });

  app.use(errorHandler);

  return app;
}
