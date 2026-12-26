/**
 * 管理后台聚会工作台与聚会场次管理路由
 * 包含：工作台统计与忌口碰撞、买菜划勾持久化、场次全量 CRUD、复制场次、状态/进度切换、小程序码生成。
 */
import { nowIso, getSetting, parseJsonSafe } from '../../db/index.js';
import {
  gatheringWriteSchema,
  gatheringStatusSchema,
  checkedStateSchema,
} from '../../schemas/requests.js';
import { HttpError, asyncHandler } from '../../middleware/errorHandler.js';
import { generateInviteToken } from '../../services/inviteToken.js';
import { generateWxaCode } from '../../services/wxAuth.js';
import { safeDeleteUpload } from '../../services/imageProcessor.js';
import { createLocalBackupSnapshot } from '../../services/backup.js';
import {
  formatGathering,
  buildDashboardData,
  archiveExpiredGatherings,
  resequenceGatheringIssueNos,
} from '../../services/queries.js';
import { parsePositiveId } from './helpers.js';

/** 场次归档后异步生成一份本地 DB 快照（保留最近 5 份，不阻塞响应） */
function triggerArchiveSnapshot(db, config, gatheringId) {
  if (!config.backupsDir || db.memory) return;
  createLocalBackupSnapshot(db, config.backupsDir, {
    keep: 5,
    tag: `archive-g${gatheringId}`,
  }).catch((err) => {
    console.warn('[backup] archive snapshot failed:', err.message);
  });
}

export function registerAdminGatheringRoutes(router, { db, config }) {
  // 聚会工作台汇总（支持按 gatheringId 切换任意场次）
  router.get('/dashboard', (req, res) => {
    archiveExpiredGatherings(db);
    const gatheringId = req.query.gatheringId ? Number(req.query.gatheringId) : null;
    let gathering = null;
    if (gatheringId && Number.isInteger(gatheringId) && gatheringId > 0) {
      gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(gatheringId);
    }
    if (!gathering) {
      gathering =
        db.prepare('SELECT * FROM gatherings WHERE is_default = 1 LIMIT 1').get() ||
        db.prepare('SELECT * FROM gatherings ORDER BY id DESC LIMIT 1').get();
    }

    const gatherings = db
      .prepare(
        `SELECT * FROM gatherings
         ORDER BY
           CASE WHEN event_date = '' THEN 0 ELSE 1 END ASC,
           event_date DESC,
           CASE WHEN event_time = '' THEN '23:59' ELSE event_time END DESC,
           id DESC`
      )
      .all()
      .map((g) =>
        formatGathering(g, {
          includeInviteCode: true,
          includeInviteToken: true,
          jwtSecret: config.jwtSecret,
        })
      );

    if (!gathering) {
      return res.json({ code: 0, data: { gatherings, dashboard: null } });
    }

    res.json({
      code: 0,
      data: {
        gatherings,
        dashboard: buildDashboardData(db, gathering, config.jwtSecret),
      },
    });
  });

  // 持久化手机端买菜/备料划勾状态（支持单键原子合并防双人并发覆盖，兼容全量对象）
  router.patch('/gatherings/:id/checked-state', (req, res) => {
    const id = parsePositiveId(req.params.id, '场次编号');
    const body = checkedStateSchema.parse(req.body);

    const nextState = db.transaction(() => {
      const gathering = db.prepare('SELECT id, checked_state FROM gatherings WHERE id = ?').get(id);
      if (!gathering) throw new HttpError(404, 4040, '聚会场次不存在');

      let merged;
      if ('key' in body) {
        const current = parseJsonSafe(gathering.checked_state, {});
        merged = { ...current, [body.key]: body.checked };
      } else {
        merged = body.checkedState;
      }

      db.prepare('UPDATE gatherings SET checked_state = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(merged),
        nowIso(),
        id
      );
      return merged;
    })();

    res.json({ code: 0, data: { checkedState: nextState } });
  });

  // 聚会场次列表（附带本场赴约人数与组数）
  router.get('/gatherings', (_req, res) => {
    archiveExpiredGatherings(db);
    const rows = db
      .prepare(
        `SELECT g.*,
          (SELECT COUNT(*) FROM orders o WHERE o.gathering_id = g.id AND o.status = 'active' AND o.rsvp_status = 'going') AS going_orders,
          (SELECT COALESCE(SUM(o.party_size), 0) FROM orders o WHERE o.gathering_id = g.id AND o.status = 'active' AND o.rsvp_status = 'going') AS going_people
         FROM gatherings g
         ORDER BY
           CASE WHEN g.event_date = '' THEN 0 ELSE 1 END ASC,
           g.event_date DESC,
           CASE WHEN g.event_time = '' THEN '23:59' ELSE g.event_time END DESC,
           g.id DESC`
      )
      .all();

    res.json({
      code: 0,
      data: rows.map((r) => ({
        ...formatGathering(r, {
          includeInviteCode: true,
          includeInviteToken: true,
          includeCheckedState: true,
          jwtSecret: config.jwtSecret,
        }),
        goingOrders: r.going_orders,
        goingPeople: r.going_people,
      })),
    });
  });

  // 新建聚会场次（自动补全期号并保证全局最多 1 个默认首页场次）
  router.post('/gatherings', (req, res) => {
    const body = gatheringWriteSchema.parse(req.body);
    const dictionaries = getSetting(db, 'dictionaries');
    const stage = dictionaries.kitchenStages.find((s) => s.key === body.kitchenStatus);
    let nextStatus = body.status;
    if (stage?.autoLockMenu && nextStatus === 'active') {
      nextStatus = 'locked';
    }

    const now = nowIso();
    const created = db.transaction(() => {
      if (body.isDefault) {
        db.prepare('UPDATE gatherings SET is_default = 0 WHERE is_default = 1').run();
      }
      const info = db
        .prepare(
          `INSERT INTO gatherings (
            issue_no, title, cover_url, event_date, event_time,
            announcement, invite_code, kitchen_status, kitchen_updated_at,
            status, is_default, guide_visibility, module_overrides, checked_state,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`
        )
        .run(
          body.issueNo || '',
          body.title,
          body.coverUrl || '',
          body.eventDate || '',
          body.eventTime || '',
          body.announcement || '',
          body.inviteCode || '',
          body.kitchenStatus,
          now,
          nextStatus,
          body.isDefault ? 1 : 0,
          body.guideVisibility,
          JSON.stringify(body.moduleOverrides || {}),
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

  // 编辑聚会场次（改口令同事务清授权；替换或清空封面图时回收孤儿旧图）
  router.put('/gatherings/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '场次编号');
    const existing = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4040, '聚会场次不存在');

    const body = gatheringWriteSchema.parse(req.body);
    const dictionaries = getSetting(db, 'dictionaries');
    const now = nowIso();
    const inviteCodeChanged = body.inviteCode !== existing.invite_code;
    const kitchenChanged = body.kitchenStatus !== existing.kitchen_status;
    const stage = dictionaries.kitchenStages.find((s) => s.key === body.kitchenStatus);
    let nextStatus = body.status;
    if (kitchenChanged && stage?.autoLockMenu && nextStatus === 'active') {
      nextStatus = 'locked';
    }
    const oldCoverUrl = existing.cover_url;

    const updated = db.transaction(() => {
      if (body.isDefault) {
        db.prepare('UPDATE gatherings SET is_default = 0 WHERE is_default = 1 AND id != ?').run(id);
      }
      db.prepare(
        `UPDATE gatherings SET
          issue_no = ?, title = ?, cover_url = ?, event_date = ?, event_time = ?,
          announcement = ?, invite_code = ?, kitchen_status = ?, kitchen_updated_at = ?,
          status = ?, is_default = ?, guide_visibility = ?, module_overrides = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        body.issueNo || existing.issue_no,
        body.title,
        body.coverUrl || '',
        body.eventDate || '',
        body.eventTime || '',
        body.announcement || '',
        body.inviteCode || '',
        body.kitchenStatus,
        kitchenChanged ? now : existing.kitchen_updated_at,
        nextStatus,
        body.isDefault ? 1 : 0,
        body.guideVisibility,
        JSON.stringify(body.moduleOverrides || {}),
        now,
        id
      );

      if (inviteCodeChanged) {
        db.prepare('DELETE FROM gathering_access WHERE gathering_id = ?').run(id);
      }

      resequenceGatheringIssueNos(db);
      return db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    })();

    if (existing.status !== 'archived' && updated.status === 'archived') {
      triggerArchiveSnapshot(db, config, id);
    }

    // 旧封面不再被任何场次引用时清理磁盘文件
    if (oldCoverUrl && oldCoverUrl !== updated.cover_url) {
      const stillUsed = db
        .prepare('SELECT 1 FROM gatherings WHERE cover_url = ? LIMIT 1')
        .get(oldCoverUrl);
      if (!stillUsed) safeDeleteUpload(config.uploadsDir, oldCoverUrl);
    }

    res.json({
      code: 0,
      data: formatGathering(updated, {
        includeInviteCode: true,
        includeInviteToken: true,
        jwtSecret: config.jwtSecret,
      }),
    });
  });

  // 复制历史场次开新局（初始为草稿态，保留公告、封面、口令与覆盖配置）
  router.post('/gatherings/:id/duplicate', (req, res) => {
    const id = parsePositiveId(req.params.id, '场次编号');
    const src = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    if (!src) throw new HttpError(404, 4040, '原聚会场次不存在');

    const now = nowIso();
    const created = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO gatherings (
            issue_no, title, cover_url, event_date, event_time,
            announcement, invite_code, kitchen_status, kitchen_updated_at,
            status, is_default, guide_visibility, module_overrides, checked_state,
            created_at, updated_at
          ) VALUES ('', ?, ?, '', ?, ?, ?, 'received', ?, 'draft', 0, ?, ?, '{}', ?, ?)`
        )
        .run(
          `${src.title}（新一场）`,
          src.cover_url,
          src.event_time,
          src.announcement,
          src.invite_code,
          now,
          src.guide_visibility,
          src.module_overrides,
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

  // 快捷切换场次状态、设为默认首页或播报厨房进度（按字典触发自动锁菜）
  router.post('/gatherings/:id/status', (req, res) => {
    const id = parsePositiveId(req.params.id, '场次编号');
    const existing = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4040, '聚会场次不存在');

    const body = gatheringStatusSchema.parse(req.body);
    const dictionaries = getSetting(db, 'dictionaries');
    const now = nowIso();

    const stages = dictionaries.kitchenStages || [];
    let nextKitchen = body.kitchenStatus ?? existing.kitchen_status;
    let nextStatus = body.status ?? existing.status;

    if (body.kitchenStatus !== undefined && body.status === undefined) {
      const targetStage = stages.find((s) => s.key === nextKitchen);
      if (nextKitchen !== existing.kitchen_status && targetStage?.autoLockMenu && nextStatus === 'active') {
        nextStatus = 'locked';
      }
    } else if (body.status !== undefined && body.kitchenStatus === undefined) {
      const currentStage = stages.find((s) => s.key === existing.kitchen_status);
      if (nextStatus === 'locked' && !currentStage?.autoLockMenu) {
        const lockStage = stages.find((s) => s.autoLockMenu);
        if (lockStage) nextKitchen = lockStage.key;
      } else if (nextStatus === 'active' && currentStage?.autoLockMenu) {
        const openStage = stages.find((s) => !s.autoLockMenu);
        if (openStage) nextKitchen = openStage.key;
      }
    }

    const kitchenChanged = nextKitchen !== existing.kitchen_status;

    const updated = db.transaction(() => {
      if (body.isDefault === true) {
        db.prepare('UPDATE gatherings SET is_default = 0 WHERE is_default = 1 AND id != ?').run(id);
      }
      db.prepare(
        `UPDATE gatherings SET
          status = ?, is_default = ?, kitchen_status = ?, kitchen_updated_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextStatus,
        body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.is_default,
        nextKitchen,
        kitchenChanged ? now : existing.kitchen_updated_at,
        now,
        id
      );
      return db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    })();

    if (existing.status !== 'archived' && updated.status === 'archived') {
      triggerArchiveSnapshot(db, config, id);
    }

    res.json({
      code: 0,
      data: formatGathering(updated, {
        includeInviteCode: true,
        includeInviteToken: true,
        jwtSecret: config.jwtSecret,
      }),
    });
  });

  // 删除场次（支持 preserveCounts=true 在删除前将本场菜品贡献 +1 固化至 base_gathering_count）
  router.delete('/gatherings/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '场次编号');
    const existing = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4040, '聚会场次不存在');

    const preserveCounts = req.query.preserveCounts === 'true' || req.query.preserveCounts === '1';

    db.transaction(() => {
      if (preserveCounts) {
        const dishIds = db
          .prepare(
            `SELECT DISTINCT oi.dish_id
             FROM order_items oi
             INNER JOIN orders o ON o.id = oi.order_id
             WHERE o.gathering_id = ?
               AND o.status = 'active'
               AND o.rsvp_status = 'going'
               AND oi.dish_id IS NOT NULL`
          )
          .all(id);

        const incStmt = db.prepare(
          'UPDATE dishes SET base_gathering_count = base_gathering_count + 1 WHERE id = ?'
        );
        for (const row of dishIds) {
          incStmt.run(row.dish_id);
        }
      }
      db.prepare('DELETE FROM gatherings WHERE id = ?').run(id);
      resequenceGatheringIssueNos(db);
    })();

    if (existing.cover_url) {
      const stillUsed = db
        .prepare('SELECT 1 FROM gatherings WHERE cover_url = ? LIMIT 1')
        .get(existing.cover_url);
      if (!stillUsed) safeDeleteUpload(config.uploadsDir, existing.cover_url);
    }

    res.json({ code: 0, data: { deleted: true, preserveCounts } });
  });

  // 生成本场带 inviteToken 的无限制小程序码 PNG
  router.get(
    '/gatherings/:id/wxacode',
    asyncHandler(async (req, res) => {
      const id = parsePositiveId(req.params.id, '场次编号');
      const gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(id);
      if (!gathering) throw new HttpError(404, 4040, '聚会场次不存在');

      const inviteToken = generateInviteToken(config.jwtSecret, gathering.id, gathering.invite_code);
      const pngBuffer = await generateWxaCode(config, { gatheringId: gathering.id, inviteToken });

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pngBuffer);
    })
  );
}
