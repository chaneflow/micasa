/**
 * JWT 签发与多角色鉴权中间件
 * 区分待登记临时访客（pending_guest，未写库）、正式客人（guest）、主人（host）与管理员（admin），
 * 并在服务端强制拦截未完成实名登记及已被拉黑封禁的微信号。
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { HttpError } from './errorHandler.js';

/** 生成管理员密码短指纹，使修改 ADMIN_PASSWORD 后旧后台 JWT 即时失效且不波及来客凭证 */
function computePasswordFingerprint(password) {
  return crypto.createHash('sha256').update(String(password || '')).digest('hex').slice(0, 16);
}

/** 签发未登记新客短效临时凭证（30 分钟，仅携带 openid，未写入 users 表） */
export function signPendingGuestToken(config, openid) {
  return jwt.sign({ openid, role: 'pending_guest' }, config.jwtSecret, { expiresIn: '30m' });
}

/** 签发正式来客 JWT（有效期 30 天） */
export function signGuestToken(config, userId) {
  return jwt.sign({ sub: userId, role: 'guest' }, config.jwtSecret, { expiresIn: '30d' });
}

/** 签发管理后台 JWT（有效期 7 天，绑定当前 ADMIN_PASSWORD 指纹） */
export function signAdminToken(config) {
  return jwt.sign(
    { role: 'admin', pwv: computePasswordFingerprint(config.adminPassword) },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

/** 从 Authorization 请求头提取 Bearer Token */
function extractBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

/**
 * 校验正式来客 JWT：实时加载用户档案，强制拒绝未登记（4034）与已封禁账号（4035）
 * 用于除登录、首次登记、主人绑定外的全部业务接口。
 */
export function requireGuestAuth(db, config) {
  return (req, _res, next) => {
    const token = extractBearer(req);
    if (!token) {
      return next(new HttpError(401, 4010, '未登录或登录已过期'));
    }
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      return next(new HttpError(401, 4010, '登录凭证无效或已过期'));
    }
    if (payload.role === 'pending_guest') {
      return next(new HttpError(403, 4034, '请先完成实名登记后再访问'));
    }
    if (payload.role !== 'guest' || !payload.sub) {
      return next(new HttpError(401, 4010, '无效的来客凭证'));
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user) {
      return next(new HttpError(401, 4010, '用户不存在或已被移除'));
    }
    if (user.is_blocked === 1) {
      return next(new HttpError(403, 4035, '当前账号已被限制访问'));
    }
    if (!user.real_name || !user.real_name.trim()) {
      return next(new HttpError(403, 4034, '请先完成实名登记后再访问'));
    }
    req.user = user;
    next();
  };
}

/**
 * 校验正式来客或待登记临时凭证（仅用于首次登记 PUT /profile 与主人绑定 POST /host/bind）
 */
export function requireGuestOrPendingAuth(db, config) {
  return (req, _res, next) => {
    const token = extractBearer(req);
    if (!token) {
      return next(new HttpError(401, 4010, '未登录或登录已过期'));
    }
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      return next(new HttpError(401, 4010, '登录凭证无效或已过期'));
    }

    if (payload.role === 'pending_guest' && payload.openid) {
      // 兼容并发场景：若该 openid 已建档则自动升级为 req.user
      const existing = db.prepare('SELECT * FROM users WHERE openid = ?').get(payload.openid);
      if (existing) {
        if (existing.is_blocked === 1) {
          return next(new HttpError(403, 4035, '当前账号已被限制访问'));
        }
        req.user = existing;
      } else {
        req.pendingOpenid = payload.openid;
      }
      return next();
    }

    if (payload.role !== 'guest' || !payload.sub) {
      return next(new HttpError(401, 4010, '无效的来客凭证'));
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
    if (!user) {
      return next(new HttpError(401, 4010, '用户不存在或已被移除'));
    }
    if (user.is_blocked === 1) {
      return next(new HttpError(403, 4035, '当前账号已被限制访问'));
    }
    req.user = user;
    next();
  };
}

/** 校验当前登录用户是否具备主人身份 */
export function requireHostAuth(req, _res, next) {
  if (!req.user || req.user.is_host !== 1) {
    return next(new HttpError(403, 4030, '仅主人身份可执行此操作'));
  }
  next();
}

/** 校验目标场次存在且当前用户已通过口令授权（主人豁免口令检查） */
export function requireGatheringAccess(db) {
  return (req, _res, next) => {
    const gatheringId = Number(req.params.id);
    if (!Number.isInteger(gatheringId) || gatheringId <= 0) {
      return next(new HttpError(400, 4001, '无效的场次编号'));
    }
    const gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(gatheringId);
    if (!gathering) {
      return next(new HttpError(404, 4040, '聚会场次不存在'));
    }
    if (gathering.status === 'draft' && req.user.is_host !== 1) {
      return next(new HttpError(404, 4040, '聚会场次尚未开放'));
    }
    if (gathering.invite_code && req.user.is_host !== 1) {
      const access = db
        .prepare('SELECT 1 FROM gathering_access WHERE gathering_id = ? AND user_id = ?')
        .get(gatheringId, req.user.id);
      if (!access) {
        return next(new HttpError(403, 4031, '需要通过本场口令校验后访问'));
      }
    }
    req.gathering = gathering;
    next();
  };
}

/** 校验管理员 JWT（同步核验密码指纹，防止轮换 ADMIN_PASSWORD 后旧 Token 继续可用） */
export function requireAdminAuth(config) {
  return (req, _res, next) => {
    const token = extractBearer(req);
    if (!token) {
      return next(new HttpError(401, 4012, '请先登录管理后台'));
    }
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      if (payload.role !== 'admin' || typeof payload.pwv !== 'string') {
        return next(new HttpError(401, 4012, '管理员凭证无效'));
      }
      const expected = Buffer.from(computePasswordFingerprint(config.adminPassword));
      const actual = Buffer.from(payload.pwv);
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        return next(new HttpError(401, 4012, '管理员密码已变更，请重新登录'));
      }
      req.admin = payload;
      next();
    } catch {
      return next(new HttpError(401, 4012, '管理员登录已过期，请重新登录'));
    }
  };
}
