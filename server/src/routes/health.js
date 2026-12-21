/**
 * 容器与反向代理健康检查探针路由（GET /api/health）
 */
import { Router } from 'express';

export function createHealthRouter(db) {
  const router = Router();
  router.get('/health', (_req, res) => {
    db.prepare('SELECT 1').get();
    res.json({
      code: 0,
      data: {
        status: 'ok',
        timestamp: new Date().toISOString(),
      },
    });
  });
  return router;
}
