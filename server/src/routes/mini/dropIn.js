/**
 * 小程序端临时起意做客申请路由
 * 客人可发起申请、查看最新状态与撤回待审申请；主人可在小程序端快速审批（建新局 / 邀入已有场次 / 婉拒）。
 */
import { nowIso } from '../../db/index.js';
import { dropInCreateSchema, dropInReviewSchema } from '../../schemas/requests.js';
import { requireHostAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { dispatchDropInWebhook } from '../../services/webhook.js';
import { sendDropInSubscribeMessage } from '../../services/wxAuth.js';
import {
  formatDropIn,
  listAllDropIns,
  getDropInById,
  reviewDropInTx,
} from '../../services/dropIns.js';

export function registerMiniDropInRoutes(router, { db, config, authGuest }) {
  // 按微信号限制提交频率，防止误触或刷屏通知主人
  const dropInLimiter = createRateLimiter({
    windowMs: 10 * 60_000,
    max: config.nodeEnv === 'test' ? 100 : 5,
    keyFn: (req) => `drop-in:${req.user?.id || req.ip}`,
    countOnlyFailed: false,
    message: '提交过于频繁，请稍后再试',
  });

  // 查看本人的临时起意做客申请记录（最近 10 条）
  router.get('/drop-ins/mine', authGuest, (req, res) => {
    const rows = db
      .prepare(
        `SELECT d.*,
                u.real_name AS guest_name,
                u.openid AS guest_openid,
                g.title AS gathering_title,
                g.event_date AS gathering_date,
                g.event_time AS gathering_time
         FROM drop_in_requests d
         INNER JOIN users u ON u.id = d.user_id
         LEFT JOIN gatherings g ON g.id = d.gathering_id
         WHERE d.user_id = ?
         ORDER BY d.id DESC
         LIMIT 10`
      )
      .all(req.user.id);

    res.json({ code: 0, data: rows.map(formatDropIn) });
  });

  // 客人提交临时起意做客申请（仅创建 pending 申请并推送通知给主人，不自动建局或放行）
  router.post('/drop-ins', authGuest, dropInLimiter, (req, res) => {
    const body = dropInCreateSchema.parse(req.body);

    const pending = db
      .prepare("SELECT id FROM drop_in_requests WHERE user_id = ? AND status = 'pending' LIMIT 1")
      .get(req.user.id);
    if (pending) {
      throw new HttpError(409, 4092, '你已有一条待主人确认的申请，请等待回复或先撤回后再提交');
    }

    const now = nowIso();
    const info = db
      .prepare(
        `INSERT INTO drop_in_requests (
          user_id, desired_date, desired_time, party_size, message,
          status, host_reply, gathering_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', '', NULL, ?, ?)`
      )
      .run(
        req.user.id,
        body.desiredDate,
        body.desiredTime,
        body.partySize,
        body.message,
        now,
        now
      );

    const created = getDropInById(db, Number(info.lastInsertRowid));

    dispatchDropInWebhook(db, {
      requestId: created.id,
      guestName: req.user.real_name || '朋友',
      desiredDate: created.desiredDate,
      desiredTime: created.desiredTime,
      partySize: created.partySize,
      message: created.message,
    });

    res.status(201).json({ code: 0, data: created });
  });

  // 客人撤回本人尚未审批的临时起意申请
  router.delete('/drop-ins/:id', authGuest, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 4001, '无效的申请编号');
    }

    const row = db
      .prepare('SELECT id, user_id, status FROM drop_in_requests WHERE id = ?')
      .get(id);
    if (!row || row.user_id !== req.user.id) {
      throw new HttpError(404, 4040, '申请不存在');
    }
    if (row.status !== 'pending') {
      throw new HttpError(409, 4091, '该申请已由主人处理，无法撤回');
    }

    db.prepare('DELETE FROM drop_in_requests WHERE id = ?').run(id);
    res.json({ code: 0, data: { deleted: true, id } });
  });

  // 主人端查看全部临时起意做客申请（待审置顶）
  router.get('/host/drop-ins', authGuest, requireHostAuth, (_req, res) => {
    res.json({ code: 0, data: listAllDropIns(db) });
  });

  // 主人端快速审批临时起意申请
  router.post('/host/drop-ins/:id/review', authGuest, requireHostAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 4001, '无效的申请编号');
    }
    const payload = dropInReviewSchema.parse(req.body);
    const result = reviewDropInTx(db, { id, payload });
    if (config?.wxDropInTmplId && result?.request) {
      const userRow = db
        .prepare('SELECT openid FROM users WHERE id = ?')
        .get(result.request.userId);
      sendDropInSubscribeMessage(config, {
        openid: userRow?.openid,
        status: result.request.status,
        gatheringTitle: result.request.gatheringTitle,
        desiredDate: result.request.desiredDate,
        desiredTime: result.request.desiredTime,
        hostReply: result.request.hostReply,
      }).catch((err) => console.warn('[wx subscribe] host review notify failed:', err.message));
    }
    res.json({ code: 0, data: result });
  });
}
