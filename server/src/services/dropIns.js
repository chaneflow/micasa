/**
 * 临时起意做客申请服务（供小程序主人面板与 Web 管理后台共用）
 * 保证所有审批流转都在 SQLite 同步事务内原子完成，且自动为申请人写入 gathering_access。
 */
import { nowIso } from '../db/index.js';
import { HttpError } from '../middleware/errorHandler.js';
import { sendDropInSubscribeMessage } from './wxAuth.js';
import { computeWxTag, buildDisplayNameResolver, resequenceGatheringIssueNos } from './queries.js';

/** 格式化单条临时起意申请记录 */
export function formatDropIn(row, displayGuestName = null) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    guestName: displayGuestName || row.guest_name || '客',
    guestWxTag: computeWxTag(row.guest_openid),
    desiredDate: row.desired_date,
    desiredTime: row.desired_time || '',
    partySize: row.party_size,
    message: row.message || '',
    status: row.status,
    hostReply: row.host_reply || '',
    gatheringId: row.gathering_id || null,
    gatheringTitle: row.gathering_title || '',
    gatheringDate: row.gathering_date || '',
    gatheringTime: row.gathering_time || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 按待审优先、创建时间倒序查询全量临时做客申请（同名自动附带微信短标识） */
export function listAllDropIns(db) {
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
       ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END ASC,
                d.created_at DESC,
                d.id DESC`
    )
    .all();
  const resolveGuestName = buildDisplayNameResolver(rows, {
    nameKey: 'guest_name',
    openidKey: 'guest_openid',
    userIdKey: 'user_id',
    fallback: '客',
  });
  return rows.map((r) => formatDropIn(r, resolveGuestName(r)));
}

/** 查询单条申请详情（含关联客人与场次信息） */
export function getDropInById(db, id) {
  const row = db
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
       WHERE d.id = ?`
    )
    .get(id);
  return formatDropIn(row);
}

/** 查询指定客人的最新一条临时起意申请 */
export function getLatestDropInForUser(db, userId) {
  const row = db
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
       ORDER BY CASE WHEN d.status = 'pending' THEN 0 ELSE 1 END ASC,
                d.id DESC
       LIMIT 1`
    )
    .get(userId);
  return formatDropIn(row);
}

/**
 * 事务内审批临时起意申请：
 * - accept_new：按期望日期时间新建 active 聚会，并为申请人写入 gathering_access；
 * - accept_existing：将申请人授权加入指定已有场次（免口令直达）；
 * - decline：标记为已婉拒并保留主人回复。
 */
export function reviewDropInTx(db, { id, payload }) {
  const existing = db
    .prepare(
      `SELECT d.*, u.real_name AS guest_name
       FROM drop_in_requests d
       INNER JOIN users u ON u.id = d.user_id
       WHERE d.id = ?`
    )
    .get(id);
  if (!existing) {
    throw new HttpError(404, 4047, '临时做客申请不存在');
  }
  if (existing.status !== 'pending') {
    throw new HttpError(409, 4097, '该申请已处理，无需重复审批');
  }

  const now = nowIso();
  const hostReply = payload.hostReply || '';

  return db.transaction(() => {
    if (payload.action === 'decline') {
      db.prepare(
        `UPDATE drop_in_requests
         SET status = 'declined', host_reply = ?, updated_at = ?
         WHERE id = ?`
      ).run(hostReply, now, id);
      return {
        request: getDropInById(db, id),
        createdGatheringId: null,
      };
    }

    if (payload.action === 'accept_existing') {
      if (!payload.gatheringId) {
        throw new HttpError(400, 4001, '请选择要邀入的聚会场次');
      }
      const target = db
        .prepare("SELECT * FROM gatherings WHERE id = ? AND status IN ('active', 'locked')")
        .get(payload.gatheringId);
      if (!target) {
        throw new HttpError(404, 4040, '目标聚会场次不存在或已归档');
      }

      db.prepare(
        'INSERT OR IGNORE INTO gathering_access (gathering_id, user_id, verified_at) VALUES (?, ?, ?)'
      ).run(target.id, existing.user_id, now);

      db.prepare(
        `UPDATE drop_in_requests
         SET status = 'accepted', gathering_id = ?, host_reply = ?, updated_at = ?
         WHERE id = ?`
      ).run(target.id, hostReply, now, id);

      return {
        request: getDropInById(db, id),
        createdGatheringId: null,
      };
    }

    // action === 'accept_new'：以申请期望日期时间快速建新局，并自动给申请人放行
    const guestLabel = existing.guest_name || '朋友';
    const title = payload.title || `${guestLabel}的临时小聚`;
    const eventDate = existing.desired_date;
    const eventTime = existing.desired_time || '18:30';
    const inviteCode = payload.inviteCode || '';

    const info = db
      .prepare(
        `INSERT INTO gatherings (
          issue_no, title, cover_url, event_date, event_time,
          announcement, invite_code, kitchen_status, kitchen_updated_at,
          status, is_default, guide_visibility, module_overrides, checked_state,
          created_at, updated_at
        ) VALUES ('', ?, '', ?, ?, ?, ?, 'received', ?, 'active', 0, 'verified', '{}', '{}', ?, ?)`
      )
      .run(title, eventDate, eventTime, hostReply, inviteCode, now, now, now);

    const newGatheringId = Number(info.lastInsertRowid);
    resequenceGatheringIssueNos(db);

    // 无论新局是否设口令，申请人本人直接获得该场次的入场授权
    db.prepare(
      'INSERT OR IGNORE INTO gathering_access (gathering_id, user_id, verified_at) VALUES (?, ?, ?)'
    ).run(newGatheringId, existing.user_id, now);

    db.prepare(
      `UPDATE drop_in_requests
       SET status = 'accepted', gathering_id = ?, host_reply = ?, updated_at = ?
       WHERE id = ?`
    ).run(newGatheringId, hostReply, now, id);

    return {
      request: getDropInById(db, id),
      createdGatheringId: newGatheringId,
    };
  })();
}

/** 审批临时起意申请后异步下发微信一次性订阅消息（未配置模板或失败时仅告警不阻塞响应） */
export function notifyDropInReviewed(db, config, reviewResult) {
  if (!config?.wxDropInTmplId || !reviewResult?.request) return;
  const reqItem = reviewResult.request;
  const userRow = db.prepare('SELECT openid FROM users WHERE id = ?').get(reqItem.userId);
  sendDropInSubscribeMessage(config, {
    openid: userRow?.openid,
    status: reqItem.status,
    gatheringTitle: reqItem.gatheringTitle,
    desiredDate: reqItem.desiredDate,
    desiredTime: reqItem.desiredTime,
    hostReply: reqItem.hostReply,
  }).catch((err) => console.warn('[wx subscribe] review notify failed:', err.message));
}
