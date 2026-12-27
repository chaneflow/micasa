/**
 * 核心领域查询、序列化与事务写入服务
 * 集中维护菜品永久登场去重场次、本场热度、回执 Upsert 事务、菜单墙聚合与工作台忌口碰撞数据。
 */
import crypto from 'node:crypto';
import { nowIso, parseJsonSafe, getSetting } from '../db/index.js';
import { generateInviteToken } from './inviteToken.js';
import { HttpError } from '../middleware/errorHandler.js';

/** 根据微信 openid 生成稳定且脱敏的 4 位唯一短标识（后台代建账号统一标为「代建」） */
export function computeWxTag(openid) {
  if (!openid || typeof openid !== 'string') return '';
  if (openid.startsWith('manual_')) return '代建';
  return crypto.createHash('sha256').update(openid).digest('hex').slice(0, 4).toUpperCase();
}

/**
 * 构建同列表重名自动消歧解析器
 * 仅当同一批记录中存在 2 个及以上不同微信号使用相同姓名时，自动附加「(#微信短标识)」区分；
 * 不重名时保持原样干净展示，避免冗余干扰。
 */
export function buildDisplayNameResolver(
  rows,
  { nameKey = 'real_name', openidKey = 'openid', userIdKey = 'user_id', fallback = '未登记来客' } = {}
) {
  const nameToUsers = new Map();
  for (const row of rows) {
    const base = String(row[nameKey] || '').trim() || fallback;
    const norm = base.toLowerCase();
    if (!nameToUsers.has(norm)) {
      nameToUsers.set(norm, new Set());
    }
    nameToUsers.get(norm).add(row[userIdKey]);
  }
  const dupNames = new Set();
  for (const [norm, userSet] of nameToUsers.entries()) {
    if (userSet.size > 1) {
      dupNames.add(norm);
    }
  }

  return (row) => {
    const base = String(row[nameKey] || '').trim() || fallback;
    if (!dupNames.has(base.toLowerCase())) {
      return base;
    }
    const tag = computeWxTag(row[openidKey]);
    return tag ? `${base} (#${tag})` : `${base} (#${row[userIdKey]})`;
  };
}

/** 格式化来客/主人用户记录 */
export function formatUser(row) {
  if (!row) return null;
  const wxTag = computeWxTag(row.openid);
  return {
    id: row.id,
    openid: row.openid,
    wxTag,
    isManual: String(row.openid || '').startsWith('manual_'),
    realName: row.real_name,
    isRegistered: Boolean(row.real_name && row.real_name.trim().length > 0),
    isHost: row.is_host === 1,
    isBlocked: row.is_blocked === 1,
    dietaryTags: parseJsonSafe(row.dietary_tags, []),
    dietaryNote: row.dietary_note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 格式化聚会场次记录（按角色按需附带明文口令、划勾状态与 HMAC inviteToken） */
export function formatGathering(row, options = {}) {
  if (!row) return null;
  const issueNo = row.issue_no || `Vol.${String(row.id).padStart(2, '0')}`;
  const result = {
    id: row.id,
    issueNo,
    title: row.title,
    coverUrl: row.cover_url || '',
    eventDate: row.event_date || '',
    eventTime: row.event_time || '',
    announcement: row.announcement || '',
    hasInviteCode: Boolean(row.invite_code),
    kitchenStatus: row.kitchen_status || 'received',
    kitchenUpdatedAt: row.kitchen_updated_at || row.updated_at,
    status: row.status,
    isDefault: row.is_default === 1,
    guideVisibility: row.guide_visibility || 'verified',
    moduleOverrides: parseJsonSafe(row.module_overrides, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (options.includeInviteCode) {
    result.inviteCode = row.invite_code || '';
  }
  if (options.includeCheckedState) {
    result.checkedState = parseJsonSafe(row.checked_state, {});
  }
  if (options.includeInviteToken && options.jwtSecret) {
    result.inviteToken = generateInviteToken(options.jwtSecret, row.id, row.invite_code);
  }
  return result;
}

/** 解析聚会本地时间（YYYY-MM-DD + 可选 HH:mm，缺省时间按当日 23:59 计）；无日期返回 null */
function parseGatheringTimestamp(eventDate, eventTime) {
  const dateStr = String(eventDate || '').trim();
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!dm) return null;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);

  let hour = 23;
  let minute = 59;
  const timeStr = String(eventTime || '').trim();
  const tm = /^(\d{2}):(\d{2})$/.exec(timeStr);
  if (tm) {
    hour = Number(tm[1]);
    minute = Number(tm[2]);
  }
  const ts = new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
  return Number.isNaN(ts) ? null : ts;
}

const ARCHIVE_THROTTLE_MS = 15_000;
const lastArchiveCheckMap = new WeakMap();

/** 场次写入或时间变更后重置自动归档节流时间戳，确保过期日期即时生效 */
export function invalidateArchiveCheckCache(db) {
  lastArchiveCheckMap.delete(db);
}

/**
 * 自动归档聚会时间早于当前真实时间的进行中场次（active / locked）
 * 若被归档场次为默认首页场次，自动顺延下一场最近未过期的进行中场次为默认场次。
 */
export function archiveExpiredGatherings(db, nowDate = null) {
  const isCustomClock = nowDate instanceof Date;
  const nowTs = isCustomClock ? nowDate.getTime() : Date.now();
  if (!isCustomClock) {
    const lastChecked = lastArchiveCheckMap.get(db) || 0;
    if (nowTs - lastChecked < ARCHIVE_THROTTLE_MS) {
      return [];
    }
    lastArchiveCheckMap.set(db, nowTs);
  }
  const candidates = db
    .prepare(
      "SELECT id, event_date, event_time, is_default FROM gatherings WHERE status IN ('active', 'locked') AND event_date != ''"
    )
    .all();

  const expiredIds = [];
  let archivedDefault = false;
  for (const row of candidates) {
    const ts = parseGatheringTimestamp(row.event_date, row.event_time);
    if (ts !== null && ts < nowTs) {
      expiredIds.push(row.id);
      if (row.is_default === 1) archivedDefault = true;
    }
  }
  if (expiredIds.length === 0) return [];

  const now = nowIso();
  db.transaction(() => {
    const updateStmt = db.prepare(
      `UPDATE gatherings
       SET status = 'archived', is_default = 0, kitchen_status = 'finished', kitchen_updated_at = ?, updated_at = ?
       WHERE id = ? AND status IN ('active', 'locked')`
    );
    for (const id of expiredIds) {
      updateStmt.run(now, now, id);
    }
    if (archivedDefault) {
      const nextDefault = db
        .prepare(
          `SELECT id FROM gatherings
           WHERE status IN ('active', 'locked')
           ORDER BY CASE WHEN event_date = '' THEN 1 ELSE 0 END ASC, event_date ASC, id ASC
           LIMIT 1`
        )
        .get();
      if (nextDefault) {
        db.prepare('UPDATE gatherings SET is_default = 1, updated_at = ? WHERE id = ?').run(
          now,
          nextDefault.id
        );
      }
    }
  })();

  return expiredIds;
}

/**
 * 按真实聚会时间顺序自动重排全部场次期号（Vol.01 起连续 1-based 递增）
 * 有日期场次按 event_date ASC、event_time ASC（空时间按 23:59）排序；未定日期场次排在末尾按 id ASC 顺延。
 */
export function resequenceGatheringIssueNos(db) {
  invalidateArchiveCheckCache(db);
  const rows = db
    .prepare(
      `SELECT id, issue_no FROM gatherings
       ORDER BY
         CASE WHEN event_date = '' THEN 1 ELSE 0 END ASC,
         event_date ASC,
         CASE WHEN event_time = '' THEN '23:59' ELSE event_time END ASC,
         created_at ASC,
         id ASC`
    )
    .all();

  const updateStmt = db.prepare('UPDATE gatherings SET issue_no = ? WHERE id = ?');
  rows.forEach((row, idx) => {
    const expected = `Vol.${String(idx + 1).padStart(2, '0')}`;
    if (row.issue_no !== expected) {
      updateStmt.run(expected, row.id);
    }
  });
}

/**
 * 统一解析聚会场次 status 与 kitchen_status 的双向联动关系
 * 保证后台创建/编辑/快捷状态切换与小程序主人端建局/编辑 5 处入口行为完全自洽：
 * 1. 新建或切至标记了 autoLockMenu 的厨房进度时，处于 active 的场次自动转为 locked；
 * 2. 将已锁单（或归档重开）场次显式改为 active 且未指定新进度时，若原进度含 autoLockMenu，自动回退至首个开放收集阶段；
 * 3. 将开放中场次显式改为 locked 且未指定新进度时，若原进度未锁单，自动推进至首个 autoLockMenu 阶段。
 */
export function resolveGatheringLifecycle({ existing = null, status, kitchenStatus, kitchenStages = [] }) {
  const stages = Array.isArray(kitchenStages) ? kitchenStages : [];
  const defaultOpenKey = stages.find((s) => !s.autoLockMenu)?.key || stages[0]?.key || 'received';
  const defaultLockKey = stages.find((s) => s.autoLockMenu)?.key || null;

  if (!existing) {
    let nextKitchenStatus = kitchenStatus || defaultOpenKey;
    let nextStatus = status || 'active';
    const targetStage = stages.find((s) => s.key === nextKitchenStatus);
    if (nextStatus === 'active' && targetStage?.autoLockMenu) {
      if (kitchenStatus !== undefined) {
        nextStatus = 'locked';
      } else {
        nextKitchenStatus = defaultOpenKey;
      }
    } else if (nextStatus === 'locked' && !targetStage?.autoLockMenu && defaultLockKey && kitchenStatus === undefined) {
      nextKitchenStatus = defaultLockKey;
    }
    return {
      status: nextStatus,
      kitchenStatus: nextKitchenStatus,
      kitchenChanged: true,
    };
  }

  const statusChanged = status !== undefined && status !== existing.status;
  const kitchenExplicitlyChanged = kitchenStatus !== undefined && kitchenStatus !== existing.kitchen_status;
  let nextStatus = status ?? existing.status;
  let nextKitchenStatus = kitchenStatus ?? existing.kitchen_status;

  if (kitchenExplicitlyChanged) {
    const targetStage = stages.find((s) => s.key === nextKitchenStatus);
    if (nextStatus === 'active' && targetStage?.autoLockMenu) {
      nextStatus = 'locked';
    } else if (!statusChanged && nextStatus === 'locked' && targetStage && !targetStage.autoLockMenu) {
      nextStatus = 'active';
    }
  } else if (statusChanged) {
    const curStage = stages.find((s) => s.key === nextKitchenStatus);
    if (nextStatus === 'locked' && !curStage?.autoLockMenu && defaultLockKey) {
      nextKitchenStatus = defaultLockKey;
    } else if (nextStatus === 'active' && curStage?.autoLockMenu) {
      nextKitchenStatus = defaultOpenKey;
    }
  } else {
    const curStage = stages.find((s) => s.key === nextKitchenStatus);
    if (nextStatus === 'active' && curStage?.autoLockMenu && status === undefined) {
      nextStatus = 'locked';
    }
  }

  return {
    status: nextStatus,
    kitchenStatus: nextKitchenStatus,
    kitchenChanged: nextKitchenStatus !== existing.kitchen_status,
  };
}

/** 判断目标场次当前是否处于菜单锁定状态（兼容显式 locked 状态与 autoLockMenu 厨房进度阶段） */
export function isGatheringMenuLocked(db, gathering) {
  if (!gathering) return false;
  if (gathering.status === 'locked') return true;
  if (gathering.status === 'active' && gathering.kitchen_status) {
    const dictionaries = getSetting(db, 'dictionaries');
    const stage = (dictionaries.kitchenStages || []).find((s) => s.key === gathering.kitchen_status);
    if (stage?.autoLockMenu) return true;
  }
  return false;
}

/**
 * 查询全部菜品并计算永久登场去重场次与本场热度
 * 永久场次口径：base_gathering_count + COUNT(DISTINCT active & going gathering_id)
 */
export function getDishesWithStats(db, { gatheringId = null, includeUnavailable = true } = {}) {
  const whereClause = includeUnavailable ? '' : 'WHERE d.is_available = 1';
  const rows = db
    .prepare(
      `SELECT
        d.*,
        c.name AS category_name,
        c.sort_order AS category_sort_order,
        COALESCE(stats.db_gathering_count, 0) AS db_gathering_count
       FROM dishes d
       INNER JOIN categories c ON c.id = d.category_id
       LEFT JOIN (
         SELECT oi.dish_id, COUNT(DISTINCT o.gathering_id) AS db_gathering_count
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE oi.dish_id IS NOT NULL
           AND o.status = 'active'
           AND o.rsvp_status = 'going'
         GROUP BY oi.dish_id
       ) stats ON stats.dish_id = d.id
       ${whereClause}
       ORDER BY c.sort_order ASC, c.id ASC, d.sort_order ASC, d.id ASC`
    )
    .all();

  const currentMap = new Map();
  if (gatheringId) {
    const curRows = db
      .prepare(
        `SELECT
          oi.dish_id,
          COUNT(DISTINCT o.user_id) AS people_count,
          COALESCE(SUM(oi.quantity), 0) AS total_quantity
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.gathering_id = ?
           AND o.status = 'active'
           AND o.rsvp_status = 'going'
           AND oi.dish_id IS NOT NULL
         GROUP BY oi.dish_id`
      )
      .all(gatheringId);

    for (const r of curRows) {
      currentMap.set(r.dish_id, {
        peopleCount: r.people_count,
        totalQuantity: r.total_quantity,
      });
    }
  }

  return rows.map((d) => {
    const cur = currentMap.get(d.id) || { peopleCount: 0, totalQuantity: 0 };
    const dbCount = Number(d.db_gathering_count || 0);
    const baseCount = Number(d.base_gathering_count || 0);
    return {
      id: d.id,
      categoryId: d.category_id,
      categoryName: d.category_name,
      name: d.name,
      description: d.description || '',
      ingredientsHint: d.ingredients_hint || '',
      thumbUrl: d.thumb_url || '',
      imageUrl: d.image_url || '',
      countMode: d.count_mode,
      tags: parseJsonSafe(d.tags, []),
      spicyLevel: d.spicy_level || '不辣',
      baseGatheringCount: baseCount,
      dbGatheringCount: dbCount,
      totalGatheringCount: baseCount + dbCount,
      currentCount: d.count_mode === 'portion' ? cur.totalQuantity : cur.peopleCount,
      currentPeopleCount: cur.peopleCount,
      currentQuantity: cur.totalQuantity,
      isAvailable: d.is_available === 1,
      sortOrder: d.sort_order,
      createdAt: d.created_at,
      updatedAt: d.updated_at,
    };
  });
}

/** 批量查询多条回执的菜品明细，消除墙面与工作台的 1+N 查询 */
function getOrderItemsMap(db, orderIds) {
  const map = new Map();
  if (!orderIds || orderIds.length === 0) return map;
  const placeholders = orderIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT
        oi.order_id,
        oi.id,
        oi.dish_id,
        oi.dish_name_snapshot,
        oi.count_mode_snapshot,
        oi.quantity,
        d.is_available AS current_is_available,
        d.thumb_url AS current_thumb_url
       FROM order_items oi
       LEFT JOIN dishes d ON d.id = oi.dish_id
       WHERE oi.order_id IN (${placeholders})
       ORDER BY oi.id ASC`
    )
    .all(...orderIds);

  for (const item of rows) {
    if (!map.has(item.order_id)) map.set(item.order_id, []);
    map.get(item.order_id).push({
      id: item.id,
      dishId: item.dish_id,
      dishName: item.dish_name_snapshot,
      countMode: item.count_mode_snapshot,
      quantity: item.quantity,
      isAvailable: item.dish_id ? item.current_is_available === 1 : false,
      thumbUrl: item.current_thumb_url || '',
    });
  }
  return map;
}

/** 组装回执对象与菜品明细 */
function formatOrderRow(orderRow, items = []) {
  return {
    id: orderRow.id,
    gatheringId: orderRow.gathering_id,
    userId: orderRow.user_id,
    rsvpStatus: orderRow.rsvp_status,
    partySize: orderRow.party_size,
    eta: orderRow.eta || '',
    activityIds: parseJsonSafe(orderRow.activity_ids, []),
    activityTitles: parseJsonSafe(orderRow.activity_titles_snapshot, []),
    customActivity: orderRow.custom_activity || '',
    dietaryTags: parseJsonSafe(orderRow.dietary_tags_snapshot, []),
    dietaryNote: orderRow.dietary_note_snapshot || '',
    remark: orderRow.remark || '',
    status: orderRow.status,
    items,
    createdAt: orderRow.created_at,
    updatedAt: orderRow.updated_at,
  };
}

/** 查询单条回执及其菜品明细（附带每道菜当前供应状态与缩略图） */
export function getOrderWithItems(db, orderRow) {
  if (!orderRow) return null;
  const itemsMap = getOrderItemsMap(db, [orderRow.id]);
  return formatOrderRow(orderRow, itemsMap.get(orderRow.id) || []);
}

/** 批量组装多条回执及其菜品明细（一次 IN 查询消除列表场景 1+N 查询） */
export function getOrdersWithItems(db, orderRows) {
  if (!Array.isArray(orderRows) || orderRows.length === 0) return [];
  const itemsMap = getOrderItemsMap(
    db,
    orderRows.map((r) => r.id)
  );
  return orderRows.map((row) => formatOrderRow(row, itemsMap.get(row.id) || []));
}

/**
 * 在单一 SQLite 事务内执行回执 Upsert
 * 严格校验场次状态、锁单菜品冻结、停供菜品减份兼容（new_qty <= old_qty）及 vote/portion 数量语义。
 */
export function upsertOrderTx(db, { gathering, user, payload, isAdmin = false }) {
  const tx = db.transaction(() => {
    if (!isAdmin && (gathering.status === 'draft' || gathering.status === 'archived')) {
      throw new HttpError(409, 4092, '当前场次未开放或已归档，无法提交');
    }

    const existingOrder = db
      .prepare('SELECT * FROM orders WHERE gathering_id = ? AND user_id = ?')
      .get(gathering.id, user.id);

    const existingItems = existingOrder
      ? db
          .prepare('SELECT dish_id, quantity, dish_name_snapshot, count_mode_snapshot FROM order_items WHERE order_id = ?')
          .all(existingOrder.id)
      : [];

    const existingItemMap = new Map();
    for (const row of existingItems) {
      if (row.dish_id) {
        existingItemMap.set(row.dish_id, row.quantity);
      }
    }

    // 合并重复 dishId
    const dedupMap = new Map();
    for (const item of payload.items || []) {
      dedupMap.set(item.dishId, item.quantity);
    }

    const isDeclined = payload.rsvpStatus === 'declined';
    const nextPartySize = isDeclined ? 0 : Math.max(1, Math.min(10, payload.partySize || 1));
    const requestedItems = isDeclined
      ? []
      : Array.from(dedupMap.entries()).map(([dishId, quantity]) => ({ dishId, quantity }));

    // 锁单校验（仅限制非管理员客人修改菜品；兼容 status='locked' 与 autoLockMenu 厨房阶段）
    if (!isAdmin && isGatheringMenuLocked(db, gathering)) {
      const sameSize = requestedItems.length === existingItemMap.size;
      const allSame =
        sameSize &&
        requestedItems.every((it) => existingItemMap.get(it.dishId) === it.quantity);

      // 锁单阶段允许客人切换为 declined 留下缺席祝福（与取消赴约一致）；其余情况禁止增删改菜品
      if (!allSame && !isDeclined) {
        throw new HttpError(
          409,
          4093,
          '主人已开始采买备菜，菜单已锁定，无法增删菜品，仍可修改到达时间、同行人数与备注'
        );
      }
    }

    // 批量预取所选菜品，校验存在性、停供兼容规则和 vote/portion 数量语义
    const dishMap = new Map();
    if (requestedItems.length > 0) {
      const dishPlaceholders = requestedItems.map(() => '?').join(',');
      const dishRows = db
        .prepare(`SELECT * FROM dishes WHERE id IN (${dishPlaceholders})`)
        .all(...requestedItems.map((it) => it.dishId));
      for (const d of dishRows) {
        dishMap.set(d.id, d);
      }
    }

    const resolvedItems = [];
    for (const item of requestedItems) {
      const dish = dishMap.get(item.dishId);
      if (!dish) {
        throw new HttpError(400, 4005, '所选菜品不存在或已被删除');
      }
      const normalizedQty = dish.count_mode === 'vote' ? 1 : Math.max(1, Math.min(10, item.quantity));

      if (!isAdmin && dish.is_available === 0) {
        const oldQty = existingItemMap.get(dish.id) || 0;
        if (oldQty === 0 || normalizedQty > oldQty) {
          throw new HttpError(409, 4094, `「${dish.name}」今天不供应，无法新增或加份`);
        }
      }

      resolvedItems.push({
        dishId: dish.id,
        dishName: dish.name,
        countMode: dish.count_mode,
        quantity: normalizedQty,
      });
    }

    // 校验并快照活动标题
    const uniqueActIds = isDeclined
      ? []
      : Array.from(new Set((payload.activityIds || []).map(Number)));
    const activityTitles = [];
    const validActIds = [];
    if (uniqueActIds.length > 0) {
      const placeholders = uniqueActIds.map(() => '?').join(',');
      const actRows = db
        .prepare(`SELECT id, title FROM activities WHERE id IN (${placeholders}) ORDER BY sort_order ASC, id ASC`)
        .all(...uniqueActIds);
      for (const a of actRows) {
        validActIds.push(a.id);
        activityTitles.push(a.title);
      }
    }

    const now = nowIso();
    const nextStatus = payload.status || 'active';

    let orderId;
    const isCreate = !existingOrder || existingOrder.status === 'cancelled';

    if (existingOrder) {
      orderId = existingOrder.id;
      db.prepare(
        `UPDATE orders SET
          rsvp_status = ?,
          party_size = ?,
          eta = ?,
          activity_ids = ?,
          activity_titles_snapshot = ?,
          custom_activity = ?,
          dietary_tags_snapshot = ?,
          dietary_note_snapshot = ?,
          remark = ?,
          status = ?,
          updated_at = ?
         WHERE id = ?`
      ).run(
        payload.rsvpStatus,
        nextPartySize,
        isDeclined ? '' : payload.eta || '',
        JSON.stringify(validActIds),
        JSON.stringify(activityTitles),
        isDeclined ? '' : payload.customActivity || '',
        JSON.stringify(payload.dietaryTags || []),
        payload.dietaryNote || '',
        payload.remark || '',
        nextStatus,
        now,
        orderId
      );
      db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
    } else {
      const info = db
        .prepare(
          `INSERT INTO orders (
            gathering_id, user_id, rsvp_status, party_size, eta,
            activity_ids, activity_titles_snapshot, custom_activity,
            dietary_tags_snapshot, dietary_note_snapshot, remark, status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          gathering.id,
          user.id,
          payload.rsvpStatus,
          nextPartySize,
          isDeclined ? '' : payload.eta || '',
          JSON.stringify(validActIds),
          JSON.stringify(activityTitles),
          isDeclined ? '' : payload.customActivity || '',
          JSON.stringify(payload.dietaryTags || []),
          payload.dietaryNote || '',
          payload.remark || '',
          nextStatus,
          now,
          now
        );
      orderId = info.lastInsertRowid;
    }

    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, dish_id, dish_name_snapshot, count_mode_snapshot, quantity)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const item of resolvedItems) {
      insertItem.run(orderId, item.dishId, item.dishName, item.countMode, item.quantity);
    }

    const savedRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    return {
      order: getOrderWithItems(db, savedRow),
      isCreate,
    };
  });

  return tx();
}

/** 组装「今晚的餐桌」全员汇总、菜品热度细横条与嘉宾心愿卡片流 */
export function buildWallData(db, gatheringId, currentUserId = null) {
  const orderRows = db
    .prepare(
      `SELECT o.*, u.openid AS user_openid, u.real_name AS user_real_name, u.is_host AS user_is_host
       FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE o.gathering_id = ? AND o.status = 'active'
       ORDER BY o.updated_at DESC, o.id DESC`
    )
    .all(gatheringId);

  const resolveDisplayName = buildDisplayNameResolver(orderRows, {
    nameKey: 'user_real_name',
    openidKey: 'user_openid',
    userIdKey: 'user_id',
  });

  const goingOrders = [];
  const maybeOrders = [];
  const declinedOrders = [];
  const dishStatsMap = new Map();

  let goingPeopleTotal = 0;

  const itemsMap = getOrderItemsMap(db, orderRows.map((r) => r.id));

  for (const row of orderRows) {
    const detailed = formatOrderRow(row, itemsMap.get(row.id) || []);
    const card = {
      ...detailed,
      userName: resolveDisplayName(row),
      wxTag: computeWxTag(row.user_openid),
      isHost: row.user_is_host === 1,
      isMe: currentUserId != null && row.user_id === currentUserId,
    };

    if (row.rsvp_status === 'going') {
      goingPeopleTotal += card.partySize;
      goingOrders.push(card);

      for (const item of card.items) {
        const key = item.dishId ? `d_${item.dishId}` : `n_${item.dishName}`;
        if (!dishStatsMap.has(key)) {
          dishStatsMap.set(key, {
            dishId: item.dishId,
            dishName: item.dishName,
            countMode: item.countMode,
            peopleCount: 0,
            totalQuantity: 0,
            guests: [],
          });
        }
        const stat = dishStatsMap.get(key);
        stat.peopleCount += 1;
        stat.totalQuantity += item.quantity;
        stat.guests.push({
          userId: card.userId,
          userName: card.userName,
          quantity: item.quantity,
        });
      }
    } else if (row.rsvp_status === 'maybe') {
      maybeOrders.push(card);
    } else {
      declinedOrders.push(card);
    }
  }

  // 本人卡片置顶
  goingOrders.sort((a, b) => Number(b.isMe) - Number(a.isMe));
  maybeOrders.sort((a, b) => Number(b.isMe) - Number(a.isMe));

  const dishBars = Array.from(dishStatsMap.values())
    .map((d) => ({
      ...d,
      score: d.countMode === 'portion' ? d.totalQuantity : d.peopleCount,
    }))
    .sort((a, b) => b.score - a.score || a.dishName.localeCompare(b.dishName, 'zh-CN'));

  const maxScore = dishBars.length > 0 ? dishBars[0].score : 1;
  const normalizedBars = dishBars.map((d) => ({
    ...d,
    percent: Math.max(12, Math.round((d.score / maxScore) * 100)),
  }));

  return {
    summary: {
      goingPeopleTotal,
      goingOrderCount: goingOrders.length,
      maybeCount: maybeOrders.length,
      declinedCount: declinedOrders.length,
      dishCount: normalizedBars.length,
      syncedAt: nowIso(),
    },
    dishBars: normalizedBars,
    goingCards: goingOrders,
    maybeCards: maybeOrders,
    declinedCards: declinedOrders,
  };
}

/** 组装管理后台工作台数据：指标卡、带忌口碰撞高亮的买菜划勾表、忌口总表与纯文本清单 */
export function buildDashboardData(db, gathering, jwtSecret) {
  const dictionaries = getSetting(db, 'dictionaries');
  const orderRows = db
    .prepare(
      `SELECT o.*, u.openid AS user_openid, u.real_name AS user_real_name, u.is_host AS user_is_host
       FROM orders o
       INNER JOIN users u ON u.id = o.user_id
       WHERE o.gathering_id = ?
       ORDER BY o.status ASC, o.updated_at DESC`
    )
    .all(gathering.id);

  const resolveDisplayName = buildDisplayNameResolver(orderRows, {
    nameKey: 'user_real_name',
    openidKey: 'user_openid',
    userIdKey: 'user_id',
  });

  const dishInfoRows = db.prepare('SELECT id, ingredients_hint, category_id, count_mode FROM dishes').all();
  const catRows = db.prepare('SELECT id, name, sort_order FROM categories').all();
  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const dishInfoMap = new Map(dishInfoRows.map((d) => [d.id, d]));

  const checkedState = parseJsonSafe(gathering.checked_state, {});
  const dishSummaryMap = new Map();
  const dietaryOverview = [];
  const activityCountMap = new Map();
  const customWishes = [];

  let goingPeopleTotal = 0;
  let goingGroupCount = 0;
  let maybeGroupCount = 0;
  let declinedGroupCount = 0;

  const itemsMap = getOrderItemsMap(db, orderRows.map((r) => r.id));

  const orders = orderRows.map((row) => {
    const detailed = formatOrderRow(row, itemsMap.get(row.id) || []);
    const full = {
      ...detailed,
      userName: resolveDisplayName(row),
      wxTag: computeWxTag(row.user_openid),
      isHost: row.user_is_host === 1,
    };

    if (row.status === 'active') {
      if (row.rsvp_status === 'going') {
        goingGroupCount += 1;
        goingPeopleTotal += full.partySize;

        if (full.dietaryTags.length > 0 || full.dietaryNote) {
          dietaryOverview.push({
            userId: full.userId,
            userName: full.userName,
            dietaryTags: full.dietaryTags,
            dietaryNote: full.dietaryNote,
          });
        }

        for (const title of full.activityTitles) {
          activityCountMap.set(title, (activityCountMap.get(title) || 0) + 1);
        }

        if (full.customActivity) {
          customWishes.push({
            userId: full.userId,
            userName: full.userName,
            text: full.customActivity,
          });
        }

        for (const item of full.items) {
          const checkKey = item.dishId ? `dish_${item.dishId}` : `name_${item.dishName}`;
          if (!dishSummaryMap.has(checkKey)) {
            const dInfo = item.dishId ? dishInfoMap.get(item.dishId) : null;
            const cat = dInfo ? catMap.get(dInfo.category_id) : null;
            dishSummaryMap.set(checkKey, {
              checkKey,
              dishId: item.dishId,
              dishName: item.dishName,
              categoryName: cat ? cat.name : '其他',
              categorySort: cat ? cat.sort_order : 9999,
              countMode: item.countMode,
              ingredientsHint: dInfo ? dInfo.ingredients_hint || '' : '',
              peopleCount: 0,
              totalQuantity: 0,
              checked: Boolean(checkedState[checkKey]),
              guests: [],
            });
          }
          const entry = dishSummaryMap.get(checkKey);
          entry.peopleCount += 1;
          entry.totalQuantity += item.quantity;
          entry.guests.push({
            userId: full.userId,
            userName: full.userName,
            quantity: item.quantity,
            dietaryTags: full.dietaryTags,
            dietaryNote: full.dietaryNote,
          });
        }
      } else if (row.rsvp_status === 'maybe') {
        maybeGroupCount += 1;
      } else if (row.rsvp_status === 'declined') {
        declinedGroupCount += 1;
      }
    }

    return full;
  });

  const dishSummary = Array.from(dishSummaryMap.values()).sort(
    (a, b) => a.categorySort - b.categorySort || b.peopleCount - a.peopleCount
  );

  const checkedCount = dishSummary.filter((d) => d.checked).length;

  const activitySummary = Array.from(activityCountMap.entries())
    .map(([title, count]) => ({ title, count }))
    .sort((a, b) => b.count - a.count);

  // 生成纯文本结构化买菜清单
  const gInfo = formatGathering(gathering, {
    includeInviteCode: true,
    includeCheckedState: true,
    includeInviteToken: true,
    jwtSecret,
  });
  const lines = [
    `【Mi Casa 备菜清单】${gInfo.issueNo} ${gInfo.title}`,
    `时间：${gInfo.eventDate || '待定'} ${gInfo.eventTime || ''} | 赴约：${goingPeopleTotal} 人（${goingGroupCount} 组）`,
    '',
    '一、待准备菜品',
  ];

  if (dishSummary.length === 0) {
    lines.push('暂无点单菜品');
  } else {
    for (const d of dishSummary) {
      const mark = d.checked ? '[已购]' : '[待购]';
      const qtyLabel = d.countMode === 'portion' ? `共 ${d.totalQuantity} 份` : `${d.peopleCount} 人想吃`;
      const hint = d.ingredientsHint ? ` | 备料：${d.ingredientsHint}` : '';
      const dietaryAlerts = d.guests
        .filter((g) => g.dietaryTags.length > 0 || g.dietaryNote)
        .map((g) => `${g.userName}(${[...g.dietaryTags, g.dietaryNote].filter(Boolean).join('/')})`);
      const alertStr = dietaryAlerts.length > 0 ? ` | 忌口注意：${dietaryAlerts.join('、')}` : '';
      lines.push(`${mark} ${d.dishName}（${qtyLabel}）${hint}${alertStr}`);
    }
  }

  if (dietaryOverview.length > 0) {
    lines.push('', '二、全员忌口避雷');
    for (const d of dietaryOverview) {
      const detail = [...d.dietaryTags, d.dietaryNote].filter(Boolean).join('、');
      lines.push(`- ${d.userName}：${detail}`);
    }
  }

  return {
    gathering: gInfo,
    kitchenStages: dictionaries.kitchenStages,
    metrics: {
      goingPeopleTotal,
      goingGroupCount,
      maybeGroupCount,
      declinedGroupCount,
      dishTotalCount: dishSummary.length,
      dishCheckedCount: checkedCount,
    },
    dishSummary,
    dietaryOverview,
    activitySummary,
    customWishes,
    shoppingListText: lines.join('\n'),
    orders,
  };
}
