/**
 * 小程序端认证、个人资料与主人快捷态路由
 * 包含：静默登录、实名与忌口档案读写、主人身份绑定、主人快捷建局与改场次。
 */
import { nowIso, getSetting, getAllSettings } from '../../db/index.js';
import {
  wxLoginSchema,
  updateProfileSchema,
  hostBindSchema,
  hostGatheringWriteSchema,
} from '../../schemas/requests.js';
import {
  signGuestToken,
  signPendingGuestToken,
  requireGuestOrPendingAuth,
  requireHostAuth,
} from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { HttpError, asyncHandler } from '../../middleware/errorHandler.js';
import { code2Session } from '../../services/wxAuth.js';
import {
  generateInviteToken,
  verifyInviteToken,
  timingSafePasswordEquals,
} from '../../services/inviteToken.js';
import { formatUser, formatGathering, computeWxTag, resequenceGatheringIssueNos } from '../../services/queries.js';

/** 校验新客登记携带的邀请凭证（inviteToken 或口令），匹配则返回授权场次 ID */
function resolveInviteGateGathering(db, config, { gatheringId, inviteToken, inviteCode }) {
  // 1. 优先校验指定场次的签名 inviteToken（支持 24 位分享凭证与 16 位小程序码 scene 凭证）
  if (gatheringId && inviteToken) {
    const g = db
      .prepare("SELECT * FROM gatherings WHERE id = ? AND status IN ('active', 'locked')")
      .get(gatheringId);
    if (g && g.invite_code) {
      const fullToken = generateInviteToken(config.jwtSecret, g.id, g.invite_code);
      const matched =
        verifyInviteToken(config.jwtSecret, g.id, g.invite_code, inviteToken) ||
        (inviteToken.length === 16 &&
          fullToken.length >= 16 &&
          verifyInviteToken(
            config.jwtSecret,
            g.id,
            g.invite_code,
            fullToken.slice(0, 16) === inviteToken ? fullToken : ''
          ));
      if (matched) return g.id;
    }
  }

  // 2. 校验手动输入的聚会口令（优先匹配指定场次，未指定则匹配任意开放/锁单且设口令的场次）
  if (inviteCode) {
    const candidates = gatheringId
      ? db
          .prepare("SELECT id, invite_code FROM gatherings WHERE id = ? AND status IN ('active', 'locked') AND invite_code != ''")
          .all(gatheringId)
      : db
          .prepare("SELECT id, invite_code FROM gatherings WHERE status IN ('active', 'locked') AND invite_code != ''")
          .all();
    for (const g of candidates) {
      if (timingSafePasswordEquals(inviteCode, g.invite_code)) {
        return g.id;
      }
    }
  }

  return null;
}

export function registerMiniAuthRoutes(router, { db, config, authGuest }) {
  const authGuestOrPending = requireGuestOrPendingAuth(db, config);

  // 仅对无效 code / 异常登录失败计次，正常微信登录不限次数（不误伤多人共享 Wi-Fi 或切换网络）
  const wxLoginLimiter = createRateLimiter({
    windowMs: 60_000,
    max: config.nodeEnv === 'test' ? 200 : 20,
    keyFn: (req) => `wx-login-fail:${req.ip}`,
    countOnlyFailed: true,
    resetOnSuccess: false,
    message: '无效登录请求过多，请稍后再试',
  });

  // 登记与改资料限流：优先按微信号隔离且仅失败计次，输对清零，不连累同 Wi-Fi 其他朋友
  const profileLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: config.nodeEnv === 'test' ? 200 : 10,
    keyFn: (req) => `profile:${req.user?.id || req.pendingOpenid || req.ip}`,
    countOnlyFailed: true,
    resetOnSuccess: true,
    message: '尝试失败次数过多，请 5 分钟后再试',
  });

  // 主人密码绑定限流：按微信号隔离且仅输错密码计次
  const hostBindLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: config.nodeEnv === 'test' ? 100 : 8,
    keyFn: (req) => `host-bind:${req.user?.id || req.pendingOpenid || req.ip}`,
    countOnlyFailed: true,
    resetOnSuccess: true,
    message: '密码尝试次数过多，请 5 分钟后再试',
  });

  // 微信静默登录：延迟建档，未入库新微信号仅签发短效 pending_guest 凭证，0 垃圾数据写库
  router.post(
    '/auth/wx-login',
    wxLoginLimiter,
    asyncHandler(async (req, res) => {
      const body = wxLoginSchema.parse(req.body);
      const { openid } = await code2Session(config, body.code, body.mockOpenid);

      const user = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
      if (user && user.is_blocked === 1) {
        throw new HttpError(403, 4035, '当前账号已被限制访问');
      }

      const settings = getAllSettings(db);

      if (!user) {
        const pendingToken = signPendingGuestToken(config, openid);
        return res.json({
          code: 0,
          data: {
            token: pendingToken,
            user: {
              id: null,
              openid,
              wxTag: computeWxTag(openid),
              isManual: false,
              realName: '',
              isRegistered: false,
              isHost: false,
              isBlocked: false,
              dietaryTags: [],
              dietaryNote: '',
            },
            uiCopy: settings.ui_copy,
            moduleConfig: settings.module_config,
            dictionaries: settings.dictionaries,
          },
        });
      }

      const token = signGuestToken(config, user.id);
      res.json({
        code: 0,
        data: {
          token,
          user: formatUser(user),
          uiCopy: settings.ui_copy,
          moduleConfig: settings.module_config,
          dictionaries: settings.dictionaries,
        },
      });
    })
  );

  // 读取本人实名与常用忌口档案
  router.get('/profile', authGuest, (req, res) => {
    res.json({
      code: 0,
      data: formatUser(req.user),
    });
  });

  // 首次实名登记（延迟建档并换发正式 JWT）或老客编辑资料（遵循实名锁定开关）
  router.put('/profile', authGuestOrPending, profileLimiter, (req, res) => {
    const body = updateProfileSchema.parse(req.body);
    const moduleCfg = getSetting(db, 'module_config');
    const controls = moduleCfg.controls || {};
    const now = nowIso();

    // 分支 A：未入库新微信号首次完成登记，此时才写入 users 表
    if (req.pendingOpenid) {
      const verifiedGatheringId = resolveInviteGateGathering(db, config, {
        gatheringId: body.gatheringId,
        inviteToken: body.inviteToken,
        inviteCode: body.inviteCode,
      });

      if (controls.requireInviteForNewUser && !verifiedGatheringId) {
        throw new HttpError(
          403,
          4036,
          '当前仅限受邀亲友登记，请通过主人邀请卡片进入或输入聚会口令'
        );
      }

      const created = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO users (openid, real_name, is_host, is_blocked, dietary_tags, dietary_note, created_at, updated_at)
             VALUES (?, ?, 0, 0, ?, ?, ?, ?)`
          )
          .run(
            req.pendingOpenid,
            body.realName,
            JSON.stringify(body.dietaryTags),
            body.dietaryNote,
            now,
            now
          );
        const newUserId = info.lastInsertRowid;
        if (verifiedGatheringId) {
          db.prepare(
            'INSERT OR IGNORE INTO gathering_access (gathering_id, user_id, verified_at) VALUES (?, ?, ?)'
          ).run(verifiedGatheringId, newUserId, now);
        }
        return db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId);
      })();

      const formalToken = signGuestToken(config, created.id);
      return res.json({
        code: 0,
        data: {
          ...formatUser(created),
          token: formalToken,
        },
      });
    }

    // 分支 B：已有用户更新资料（若已实名且开启实名锁定，非主人不可修改 realName）
    const wasRegistered = Boolean(req.user.real_name && req.user.real_name.trim());
    const nameChanged = body.realName !== req.user.real_name;
    if (wasRegistered && nameChanged && controls.profileAllowEditName === false && req.user.is_host !== 1) {
      throw new HttpError(403, 4037, '当前已开启实名锁定，如需修改姓名请联系主人');
    }

    db.prepare(
      `UPDATE users SET real_name = ?, dietary_tags = ?, dietary_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(body.realName, JSON.stringify(body.dietaryTags), body.dietaryNote, now, req.user.id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({
      code: 0,
      data: formatUser(updated),
    });
  });

  // 凭管理员密码将当前微信号绑定为主人身份（支持未建档首任主人直接激活并换发正式 JWT）
  router.post('/host/bind', authGuestOrPending, hostBindLimiter, (req, res) => {
    const body = hostBindSchema.parse(req.body);
    if (!timingSafePasswordEquals(body.adminPassword, config.adminPassword)) {
      throw new HttpError(403, 4032, '管理员密码不正确');
    }
    const now = nowIso();

    if (req.pendingOpenid) {
      const info = db
        .prepare(
          `INSERT INTO users (openid, real_name, is_host, is_blocked, dietary_tags, dietary_note, created_at, updated_at)
           VALUES (?, '主人', 1, 0, '[]', '', ?, ?)`
        )
        .run(req.pendingOpenid, now, now);
      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
      return res.json({
        code: 0,
        data: {
          ...formatUser(created),
          token: signGuestToken(config, created.id),
        },
      });
    }

    db.prepare('UPDATE users SET is_host = 1, updated_at = ? WHERE id = ?').run(now, req.user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({
      code: 0,
      data: formatUser(updated),
    });
  });

  // 小程序主人快捷新建聚会场次（默认设为首页场次并生成分享用 inviteToken）
  router.post('/host/gatherings', authGuest, requireHostAuth, (req, res) => {
    const body = hostGatheringWriteSchema.parse(req.body);
    const dictionaries = getSetting(db, 'dictionaries');
    const kitchenStatus = body.kitchenStatus || dictionaries.kitchenStages[0]?.key || 'received';
    const stage = dictionaries.kitchenStages.find((s) => s.key === kitchenStatus);

    let nextStatus = body.status || 'active';
    if (stage?.autoLockMenu && nextStatus === 'active') {
      nextStatus = 'locked';
    }

    const now = nowIso();
    const created = db.transaction(() => {
      const shouldSetDefault = body.isDefault !== false;
      if (shouldSetDefault) {
        db.prepare('UPDATE gatherings SET is_default = 0 WHERE is_default = 1').run();
      }
      const info = db
        .prepare(
          `INSERT INTO gatherings (
            issue_no, title, cover_url, event_date, event_time,
            announcement, invite_code, kitchen_status, kitchen_updated_at,
            status, is_default, guide_visibility, module_overrides, checked_state,
            created_at, updated_at
          ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', ?, ?)`
        )
        .run(
          body.issueNo || '',
          body.title,
          body.eventDate || '',
          body.eventTime || '',
          body.announcement || '',
          body.inviteCode || '',
          kitchenStatus,
          now,
          nextStatus,
          shouldSetDefault ? 1 : 0,
          body.guideVisibility || 'verified',
          now,
          now
        );

      const newId = info.lastInsertRowid;
      resequenceGatheringIssueNos(db);
      return db.prepare('SELECT * FROM gatherings WHERE id = ?').get(newId);
    })();

    res.status(201).json({
      code: 0,
      data: formatGathering(created, {
        includeInviteCode: true,
        includeInviteToken: true,
        jwtSecret: config.jwtSecret,
      }),
    });
  });

  // 小程序主人快捷修改场次、口令或播报厨房进度（改口令同事务清空旧授权）
  router.put('/host/gatherings/:id', authGuest, requireHostAuth, (req, res) => {
    const gatheringId = Number(req.params.id);
    if (!Number.isInteger(gatheringId) || gatheringId <= 0) {
      throw new HttpError(400, 4001, '无效的场次编号');
    }
    const existing = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(gatheringId);
    if (!existing) {
      throw new HttpError(404, 4040, '聚会场次不存在');
    }

    const body = hostGatheringWriteSchema.partial().parse(req.body);
    const dictionaries = getSetting(db, 'dictionaries');
    const now = nowIso();

    const stages = dictionaries.kitchenStages || [];
    let nextKitchenStatus = body.kitchenStatus ?? existing.kitchen_status;
    let nextStatus = body.status ?? existing.status;

    if (body.kitchenStatus !== undefined && body.status === undefined) {
      const targetStage = stages.find((s) => s.key === nextKitchenStatus);
      if (nextKitchenStatus !== existing.kitchen_status && targetStage?.autoLockMenu && nextStatus === 'active') {
        nextStatus = 'locked';
      }
    } else if (body.status !== undefined && body.kitchenStatus === undefined) {
      const currentStage = stages.find((s) => s.key === existing.kitchen_status);
      if (nextStatus === 'locked' && !currentStage?.autoLockMenu) {
        const lockStage = stages.find((s) => s.autoLockMenu);
        if (lockStage) nextKitchenStatus = lockStage.key;
      } else if (nextStatus === 'active' && currentStage?.autoLockMenu) {
        const openStage = stages.find((s) => !s.autoLockMenu);
        if (openStage) nextKitchenStatus = openStage.key;
      }
    }

    const kitchenChanged = nextKitchenStatus !== existing.kitchen_status;

    const nextInviteCode = body.inviteCode !== undefined ? body.inviteCode : existing.invite_code;
    const inviteCodeChanged = nextInviteCode !== existing.invite_code;

    const updated = db.transaction(() => {
      if (body.isDefault === true) {
        db.prepare('UPDATE gatherings SET is_default = 0 WHERE is_default = 1 AND id != ?').run(
          gatheringId
        );
      }

      db.prepare(
        `UPDATE gatherings SET
          issue_no = ?, title = ?, event_date = ?, event_time = ?,
          announcement = ?, invite_code = ?, kitchen_status = ?, kitchen_updated_at = ?,
          status = ?, is_default = ?, guide_visibility = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        body.issueNo !== undefined ? body.issueNo : existing.issue_no,
        body.title !== undefined ? body.title : existing.title,
        body.eventDate !== undefined ? body.eventDate : existing.event_date,
        body.eventTime !== undefined ? body.eventTime : existing.event_time,
        body.announcement !== undefined ? body.announcement : existing.announcement,
        nextInviteCode,
        nextKitchenStatus,
        kitchenChanged ? now : existing.kitchen_updated_at,
        nextStatus,
        body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.is_default,
        body.guideVisibility !== undefined ? body.guideVisibility : existing.guide_visibility,
        now,
        gatheringId
      );

      // 口令变更时清空已授权名单，令旧分享卡片同步作废
      if (inviteCodeChanged) {
        db.prepare('DELETE FROM gathering_access WHERE gathering_id = ?').run(gatheringId);
      }

      resequenceGatheringIssueNos(db);
      return db.prepare('SELECT * FROM gatherings WHERE id = ?').get(gatheringId);
    })();

    res.json({
      code: 0,
      data: formatGathering(updated, {
        includeInviteCode: true,
        includeInviteToken: true,
        jwtSecret: config.jwtSecret,
      }),
    });
  });
}
