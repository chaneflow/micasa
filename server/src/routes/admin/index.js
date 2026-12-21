/**
 * Web 管理后台 API 路由入口（挂载于 /api/admin）
 * 负责管理员登录限流与 JWT 守卫，并按业务域挂载聚会、目录、人员回执与配置运维四个子模块。
 */
import { Router } from 'express';
import { adminLoginSchema } from '../../schemas/requests.js';
import { signAdminToken, requireAdminAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { timingSafePasswordEquals } from '../../services/inviteToken.js';
import { registerAdminGatheringRoutes } from './gatherings.js';
import { registerAdminCatalogRoutes } from './catalog.js';
import { registerAdminPeopleRoutes } from './people.js';
import { registerAdminSettingsRoutes } from './settings.js';
import { registerAdminDropInRoutes } from './dropIns.js';

export function createAdminRouter(db, config) {
  const router = Router();
  const authAdmin = requireAdminAuth(config);

  // 管理员登录防爆破限流（仅密码错误计次，登录成功自动清零）
  const loginLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: config.nodeEnv === 'test' ? 100 : 10,
    keyFn: (req) => `admin-login:${req.ip}`,
    countOnlyFailed: true,
    resetOnSuccess: true,
    message: '密码错误次数过多，请 5 分钟后再试',
  });

  // 管理员登录：恒定时间比对 ADMIN_PASSWORD 并签发 7 天 JWT
  router.post('/login', loginLimiter, (req, res) => {
    const body = adminLoginSchema.parse(req.body);
    if (!timingSafePasswordEquals(body.password, config.adminPassword)) {
      throw new HttpError(401, 4013, '管理员密码错误');
    }
    res.json({ code: 0, data: { token: signAdminToken(config) } });
  });

  // 以下全部接口均需管理员 JWT
  router.use(authAdmin);

  const ctx = { db, config };
  registerAdminGatheringRoutes(router, ctx);
  registerAdminCatalogRoutes(router, ctx);
  registerAdminPeopleRoutes(router, ctx);
  registerAdminSettingsRoutes(router, ctx);
  registerAdminDropInRoutes(router, ctx);

  return router;
}
