/**
 * 连续 1-based 显示顺序管理（categories / dishes(按分类) / activities / guide_items）
 * 规则：
 * 1. 序号从 1 开始连续排列（1, 2, 3, ...），同序按 id 升序稳定排列。
 * 2. 新增未指定序号时自动追加到末尾（当前总数 + 1）；指定序号 N 时插入第 N 位，后续条目顺延。
 * 3. 修改序号为 N 时移动到第 N 位，区间内条目自动重排；传入 null 则回落到末尾。
 * 4. 删除条目后自动重新编号，后续条目序号自动递补，不留空号。
 */

function buildScopeSql(scope) {
  if (!scope) return { where: '', params: [] };
  return { where: `WHERE ${scope.column} = ?`, params: [scope.value] };
}

export function normalizeOrder(db, table, scope = null) {
  const { where, params } = buildScopeSql(scope);
  const rows = db
    .prepare(`SELECT id, sort_order FROM ${table} ${where} ORDER BY sort_order ASC, id ASC`)
    .all(...params);
  const updateStmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
  rows.forEach((row, idx) => {
    const expected = idx + 1;
    if (row.sort_order !== expected) {
      updateStmt.run(expected, row.id);
    }
  });
}

export function placeNewItemOrder(db, table, newId, targetOrder, scope = null) {
  const { where, params } = buildScopeSql(scope);
  const extraWhere = where ? `${where} AND id != ?` : 'WHERE id != ?';
  const others = db
    .prepare(`SELECT id FROM ${table} ${extraWhere} ORDER BY sort_order ASC, id ASC`)
    .all(...params, newId);

  const ordered = others.map((r) => r.id);
  if (targetOrder === null || targetOrder === undefined) {
    ordered.push(newId);
  } else {
    const clampedIndex = Math.max(0, Math.min(ordered.length, targetOrder - 1));
    ordered.splice(clampedIndex, 0, newId);
  }

  const updateStmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
  ordered.forEach((id, idx) => {
    updateStmt.run(idx + 1, id);
  });
}

export function moveItemOrder(db, table, itemId, targetOrder, scope = null) {
  const { where, params } = buildScopeSql(scope);
  const rows = db
    .prepare(`SELECT id FROM ${table} ${where} ORDER BY sort_order ASC, id ASC`)
    .all(...params);

  const oldIndex = rows.findIndex((r) => r.id === itemId);
  const others = rows.filter((r) => r.id !== itemId).map((r) => r.id);

  let insertIndex;
  if (targetOrder === undefined) {
    insertIndex = oldIndex >= 0 ? Math.min(oldIndex, others.length) : others.length;
  } else if (targetOrder === null) {
    insertIndex = others.length;
  } else {
    insertIndex = Math.max(0, Math.min(others.length, targetOrder - 1));
  }

  others.splice(insertIndex, 0, itemId);
  const updateStmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
  others.forEach((id, idx) => {
    updateStmt.run(idx + 1, id);
  });
}

export function normalizeAllOrders(db) {
  normalizeOrder(db, 'categories');
  const categoryIds = db.prepare('SELECT id FROM categories ORDER BY id ASC').all();
  for (const c of categoryIds) {
    normalizeOrder(db, 'dishes', { column: 'category_id', value: c.id });
  }
  normalizeOrder(db, 'activities');
  normalizeOrder(db, 'guide_items');
}
