/**
 * 小程序端赴约回执与历史做客记录路由
 * 包含：获取本人本场回执、事务 Upsert 提交/修改、取消本次赴约、已归档往期记录。
 */
import { nowIso } from '../../db/index.js';
import { upsertOrderSchema } from '../../schemas/requests.js';
import { HttpError } from '../../middleware/errorHandler.js';
import {
  getOrderWithItems,
  getOrdersWithItems,
  upsertOrderTx,
  archiveExpiredGatherings,
} from '../../services/queries.js';
import { dispatchOrderWebhook } from '../../services/webhook.js';

export function registerMiniOrderRoutes(router, { db, config, authGuest, checkGathering }) {
  // 读取本人在目标场次的有效赴约回执
  router.get('/gatherings/:id/order', authGuest, checkGathering, (req, res) => {
    const orderRow = db
      .prepare("SELECT * FROM orders WHERE gathering_id = ? AND user_id = ? AND status = 'active'")
      .get(req.gathering.id, req.user.id);
    res.json({
      code: 0,
      data: getOrderWithItems(db, orderRow),
    });
  });

  // 事务内 Upsert 本场回执，并在提交后异步分发 Webhook 通知
  router.put('/gatherings/:id/order', authGuest, checkGathering, (req, res) => {
    const payload = upsertOrderSchema.parse(req.body);
    const { order, isCreate } = upsertOrderTx(db, {
      gathering: req.gathering,
      user: req.user,
      payload,
      isAdmin: false,
    });

    const dishSummary = order.items
      .map((i) => (i.countMode === 'portion' ? `${i.dishName}x${i.quantity}` : i.dishName))
      .join('、');
    const dietarySummary = [...order.dietaryTags, order.dietaryNote].filter(Boolean).join('、');

    dispatchOrderWebhook(
      db,
      isCreate ? 'order_create' : 'order_update',
      {
        gatheringId: req.gathering.id,
        gatheringTitle: req.gathering.title,
        guestName: req.user.real_name || '未登记来客',
        rsvpStatus: order.rsvpStatus,
        partySize: order.partySize,
        eta: order.eta,
        dishSummary,
        dietarySummary,
        remark: order.remark,
      },
      config
    );

    res.json({
      code: 0,
      data: order,
    });
  });

  // 取消本次赴约回执（标记为 cancelled，不计入人数与菜品永久登场次数）
  router.delete('/gatherings/:id/order', authGuest, checkGathering, (req, res) => {
    const existing = db
      .prepare("SELECT * FROM orders WHERE gathering_id = ? AND user_id = ? AND status = 'active'")
      .get(req.gathering.id, req.user.id);

    if (!existing) {
      throw new HttpError(404, 4041, '尚未提交本场回执');
    }

    db.prepare("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      nowIso(),
      existing.id
    );

    dispatchOrderWebhook(
      db,
      'order_cancel',
      {
        gatheringId: req.gathering.id,
        gatheringTitle: req.gathering.title,
        guestName: req.user.real_name || '未登记来客',
        rsvpStatus: existing.rsvp_status,
        partySize: 0,
        remark: '已主动取消本次赴约',
      },
      config
    );

    res.json({
      code: 0,
      data: { cancelled: true },
    });
  });

  // 查询本人在已归档聚会中的往期做客记录（只读）
  router.get('/orders/history', authGuest, (req, res) => {
    archiveExpiredGatherings(db);
    const rows = db
      .prepare(
        `SELECT o.*, g.issue_no, g.title AS gathering_title, g.event_date, g.event_time, g.cover_url
         FROM orders o
         INNER JOIN gatherings g ON g.id = o.gathering_id
         WHERE o.user_id = ? AND o.status = 'active' AND g.status = 'archived'
         ORDER BY g.event_date DESC, g.id DESC`
      )
      .all(req.user.id);

    const detailedOrders = getOrdersWithItems(db, rows);
    const history = rows.map((row, idx) => ({
      ...detailedOrders[idx],
      gathering: {
        id: row.gathering_id,
        issueNo: row.issue_no || `Vol.${String(row.gathering_id).padStart(2, '0')}`,
        title: row.gathering_title,
        eventDate: row.event_date || '',
        eventTime: row.event_time || '',
        coverUrl: row.cover_url || '',
      },
    }));

    res.json({
      code: 0,
      data: history,
    });
  });
}
