/**
 * 小程序端 API 路由入口（挂载于 /api/mini）
 * 按业务域组合认证/主人态、聚会浏览门禁、回执与历史三大子模块。
 */
import { Router } from 'express';
import { requireGuestAuth, requireGatheringAccess } from '../../middleware/auth.js';
import { registerMiniAuthRoutes } from './auth.js';
import { registerMiniGatheringRoutes } from './gathering.js';
import { registerMiniOrderRoutes } from './order.js';
import { registerMiniDropInRoutes } from './dropIn.js';

export function createMiniRouter(db, config) {
  const router = Router();
  const authGuest = requireGuestAuth(db, config);
  const checkGathering = requireGatheringAccess(db);

  const ctx = { db, config, authGuest, checkGathering };
  registerMiniAuthRoutes(router, ctx);
  registerMiniGatheringRoutes(router, ctx);
  registerMiniOrderRoutes(router, ctx);
  registerMiniDropInRoutes(router, ctx);

  return router;
}
