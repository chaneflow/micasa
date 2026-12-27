/**
 * 管理后台赴约回执与来客用户档案路由
 * 支持管理员不受锁单限制代客新建/修改任意回执，以及来客档案 CRUD 与主人身份授免。
 */
import crypto from 'node:crypto';
import { nowIso } from '../../db/index.js';
import {
  adminOrderWriteSchema,
  adminUserWriteSchema,
  adminUserBlockSchema,
} from '../../schemas/requests.js';
import { HttpError } from '../../middleware/errorHandler.js';
import {
  formatUser,
  getOrdersWithItems,
  upsertOrderTx,
  buildDisplayNameResolver,
  computeWxTag,
} from '../../services/queries.js';
import { parsePositiveId } from './helpers.js';

export function registerAdminPeopleRoutes(router, { db }) {
  // ---------- 赴约回执全量 CRUD（支持代客录单与无锁单限制编辑） ----------
  router.get('/orders', (req, res) => {
    const gatheringId = req.query.gatheringId ? Number(req.query.gatheringId) : null;
    const rows = gatheringId
      ? db
          .prepare(
            `SELECT o.*, u.openid AS user_openid, u.real_name AS user_real_name, g.title AS gathering_title, g.issue_no
             FROM orders o
             INNER JOIN users u ON u.id = o.user_id
             INNER JOIN gatherings g ON g.id = o.gathering_id
             WHERE o.gathering_id = ?
             ORDER BY o.updated_at DESC`
          )
          .all(gatheringId)
      : db
          .prepare(
            `SELECT o.*, u.openid AS user_openid, u.real_name AS user_real_name, g.title AS gathering_title, g.issue_no
             FROM orders o
             INNER JOIN users u ON u.id = o.user_id
             INNER JOIN gatherings g ON g.id = o.gathering_id
             ORDER BY o.updated_at DESC LIMIT 200`
          )
          .all();

    const resolveName = buildDisplayNameResolver(rows, {
      nameKey: 'user_real_name',
      openidKey: 'user_openid',
      userIdKey: 'user_id',
    });

    const detailedOrders = getOrdersWithItems(db, rows);
    res.json({
      code: 0,
      data: rows.map((r, idx) => ({
        ...detailedOrders[idx],
        userName: resolveName(r),
        wxTag: computeWxTag(r.user_openid),
        gatheringTitle: r.gathering_title,
        issueNo: r.issue_no,
      })),
    });
  });

  router.post('/orders', (req, res) => {
    const body = adminOrderWriteSchema.parse(req.body);
    const gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(body.gatheringId);
    if (!gathering) throw new HttpError(404, 4040, '聚会场次不存在');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(body.userId);
    if (!user) throw new HttpError(404, 4042, '来客用户不存在');

    const { order } = upsertOrderTx(db, { gathering, user, payload: body, isAdmin: true });
    res.status(201).json({ code: 0, data: order });
  });

  router.put('/orders/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '回执编号');
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4041, '回执记录不存在');

    const body = adminOrderWriteSchema.parse({
      ...req.body,
      gatheringId: req.body.gatheringId ?? existing.gathering_id,
      userId: req.body.userId ?? existing.user_id,
    });

    const gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(body.gatheringId);
    if (!gathering) throw new HttpError(404, 4040, '聚会场次不存在');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(body.userId);
    if (!user) throw new HttpError(404, 4042, '来客用户不存在');

    const { order } = upsertOrderTx(db, { gathering, user, payload: body, isAdmin: true });
    res.json({ code: 0, data: order });
  });

  router.delete('/orders/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '回执编号');
    const info = db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 4041, '回执记录不存在');
    res.json({ code: 0, data: { deleted: true } });
  });

  // ---------- 来客用户档案 CRUD ----------
  router.get('/users', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.*,
          (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'active' AND o.rsvp_status = 'going') AS visit_count
         FROM users u
         ORDER BY u.is_host DESC, u.id DESC`
      )
      .all();

    const nameCounts = new Map();
    for (const r of rows) {
      const norm = String(r.real_name || '').trim().toLowerCase();
      if (norm) nameCounts.set(norm, (nameCounts.get(norm) || 0) + 1);
    }

    res.json({
      code: 0,
      data: rows.map((r) => {
        const norm = String(r.real_name || '').trim().toLowerCase();
        return {
          ...formatUser(r),
          visitCount: r.visit_count,
          isDuplicateName: Boolean(norm && (nameCounts.get(norm) || 0) > 1),
        };
      }),
    });
  });

  // 后台代建来客使用 manual_<uuid> 占位 openid，避免与微信真实 openid 冲突
  router.post('/users', (req, res) => {
    const body = adminUserWriteSchema.parse(req.body);
    const now = nowIso();
    const openid = `manual_${crypto.randomUUID()}`;
    const info = db
      .prepare(
        `INSERT INTO users (openid, real_name, is_host, is_blocked, dietary_tags, dietary_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        openid,
        body.realName,
        body.isHost ? 1 : 0,
        body.isBlocked ? 1 : 0,
        JSON.stringify(body.dietaryTags),
        body.dietaryNote,
        now,
        now
      );
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ code: 0, data: formatUser(created) });
  });

  router.put('/users/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '用户编号');
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4042, '用户不存在');

    const body = adminUserWriteSchema.parse(req.body);
    db.prepare(
      `UPDATE users SET real_name = ?, is_host = ?, is_blocked = ?, dietary_tags = ?, dietary_note = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      body.realName,
      body.isHost ? 1 : 0,
      body.isBlocked ? 1 : 0,
      JSON.stringify(body.dietaryTags),
      body.dietaryNote,
      nowIso(),
      id
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.json({ code: 0, data: formatUser(updated) });
  });

  // 一键拉黑或解除封禁（拉黑保留 openid 防止对方重新打开小程序复活）
  router.patch('/users/:id/block', (req, res) => {
    const id = parsePositiveId(req.params.id, '用户编号');
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4042, '用户不存在');
    const body = adminUserBlockSchema.parse(req.body);
    const nextBlocked = body.isBlocked ? 1 : 0;
    db.prepare('UPDATE users SET is_blocked = ?, updated_at = ? WHERE id = ?').run(
      nextBlocked,
      nowIso(),
      id
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.json({ code: 0, data: formatUser(updated) });
  });

  router.delete('/users/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '用户编号');
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 4042, '用户不存在');
    res.json({ code: 0, data: { deleted: true } });
  });
}
