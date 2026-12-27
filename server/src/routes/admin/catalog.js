/**
 * 管理后台内容目录与媒体上传路由
 * 包含：菜品分类 CRUD（支持删前迁移）、菜品 CRUD 与批量上下架、图片上传、预设活动 CRUD、到家指南 CRUD。
 */
import multer from 'multer';
import { nowIso, getSetting } from '../../db/index.js';
import {
  categoryWriteSchema,
  dishWriteSchema,
  batchAvailabilitySchema,
  activityWriteSchema,
  guideItemWriteSchema,
} from '../../schemas/requests.js';
import { HttpError, asyncHandler } from '../../middleware/errorHandler.js';
import {
  processDishImage,
  processCoverImage,
  safeDeleteUpload,
} from '../../services/imageProcessor.js';
import { getDishesWithStats } from '../../services/queries.js';
import {
  normalizeOrder,
  placeNewItemOrder,
  moveItemOrder,
} from '../../services/ordering.js';
import { parsePositiveId } from './helpers.js';

/** 仅当某上传图片路径不再被任何菜品或聚会场次引用时，才安全删除磁盘文件 */
export function deleteUploadIfUnreferenced(db, uploadsDir, urlPath) {
  if (!urlPath || typeof urlPath !== 'string') return;
  const inDishes = db
    .prepare('SELECT 1 FROM dishes WHERE thumb_url = ? OR image_url = ? LIMIT 1')
    .get(urlPath, urlPath);
  if (inDishes) return;
  const inGatherings = db
    .prepare('SELECT 1 FROM gatherings WHERE cover_url = ? LIMIT 1')
    .get(urlPath);
  if (inGatherings) return;
  safeDeleteUpload(uploadsDir, urlPath);
}

export function registerAdminCatalogRoutes(router, { db, config }) {
  // 内存接收上传图片，限制单文件 15MB 且仅允许 image/* MIME
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!file.mimetype || !file.mimetype.startsWith('image/')) {
        return cb(new HttpError(400, 4003, '仅支持上传图片文件'));
      }
      cb(null, true);
    },
  });

  // ---------- 菜品分类 CRUD ----------
  router.get('/categories', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM dishes d WHERE d.category_id = c.id) AS dish_count
         FROM categories c
         ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    res.json({
      code: 0,
      data: rows.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: c.sort_order,
        dishCount: c.dish_count,
        createdAt: c.created_at,
      })),
    });
  });

  router.post('/categories', (req, res) => {
    const body = categoryWriteSchema.parse(req.body);
    const createdId = db.transaction(() => {
      const info = db
        .prepare('INSERT INTO categories (name, sort_order, created_at) VALUES (?, ?, ?)')
        .run(body.name, 99999, nowIso());
      const newId = Number(info.lastInsertRowid);
      placeNewItemOrder(db, 'categories', newId, body.sortOrder);
      return newId;
    })();
    const row = db.prepare('SELECT * FROM categories WHERE id = ?').get(createdId);
    res.status(201).json({
      code: 0,
      data: { id: row.id, name: row.name, sortOrder: row.sort_order, dishCount: 0, createdAt: row.created_at },
    });
  });

  router.put('/categories/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '分类编号');
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4043, '分类不存在');

    const body = categoryWriteSchema.parse(req.body);
    db.transaction(() => {
      db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(body.name, id);
      moveItemOrder(db, 'categories', id, body.sortOrder);
    })();
    const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    res.json({
      code: 0,
      data: { id: updated.id, name: updated.name, sortOrder: updated.sort_order, createdAt: updated.created_at },
    });
  });

  // 删除分类：若含菜品则必须提供 migrateToCategoryId 在同事务内迁移后再删，并重排剩余顺序
  router.delete('/categories/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '分类编号');
    const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4043, '分类不存在');

    const migrateTo = req.query.migrateToCategoryId ? Number(req.query.migrateToCategoryId) : null;
    const dishCnt = db.prepare('SELECT COUNT(*) AS cnt FROM dishes WHERE category_id = ?').get(id).cnt;

    if (dishCnt > 0) {
      if (!migrateTo || migrateTo === id) {
        throw new HttpError(409, 4095, `该分类下仍有 ${dishCnt} 道菜品，请先选择迁移目标分类`);
      }
      const target = db.prepare('SELECT id FROM categories WHERE id = ?').get(migrateTo);
      if (!target) throw new HttpError(404, 4043, '迁移目标分类不存在');

      db.transaction(() => {
        const maxOrder = db
          .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM dishes WHERE category_id = ?')
          .get(migrateTo).m;
        db.prepare('UPDATE dishes SET category_id = ?, sort_order = sort_order + ? WHERE category_id = ?').run(
          migrateTo,
          maxOrder,
          id
        );
        normalizeOrder(db, 'dishes', { column: 'category_id', value: migrateTo });
        db.prepare('DELETE FROM categories WHERE id = ?').run(id);
        normalizeOrder(db, 'categories');
      })();
    } else {
      db.transaction(() => {
        db.prepare('DELETE FROM categories WHERE id = ?').run(id);
        normalizeOrder(db, 'categories');
      })();
    }

    res.json({ code: 0, data: { deleted: true } });
  });

  // ---------- 菜品 CRUD 与批量上下架 ----------
  router.get('/dishes', (req, res) => {
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const sortBy = req.query.sortBy;
    let dishes = getDishesWithStats(db, { includeUnavailable: true });
    if (categoryId) {
      dishes = dishes.filter((d) => d.categoryId === categoryId);
    }
    if (sortBy === 'totalGatheringCount') {
      dishes.sort((a, b) => b.totalGatheringCount - a.totalGatheringCount || a.sortOrder - b.sortOrder);
    }
    res.json({ code: 0, data: dishes });
  });

  router.post('/dishes', (req, res) => {
    const body = dishWriteSchema.parse(req.body);
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(body.categoryId);
    if (!cat) throw new HttpError(400, 4006, '所属分类不存在');

    const now = nowIso();
    const newId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO dishes (
            category_id, name, description, ingredients_hint,
            thumb_url, image_url, count_mode, tags, spicy_level,
            base_gathering_count, is_available, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          body.categoryId,
          body.name,
          body.description,
          body.ingredientsHint,
          body.thumbUrl,
          body.imageUrl,
          body.countMode,
          JSON.stringify(body.tags),
          body.spicyLevel,
          body.baseGatheringCount,
          body.isAvailable ? 1 : 0,
          99999,
          now,
          now
        );
      const id = Number(info.lastInsertRowid);
      placeNewItemOrder(db, 'dishes', id, body.sortOrder, { column: 'category_id', value: body.categoryId });
      return id;
    })();

    const dish = getDishesWithStats(db, { includeUnavailable: true }).find((d) => d.id === newId);
    res.status(201).json({ code: 0, data: dish });
  });

  router.put('/dishes/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '菜品编号');
    const existing = db.prepare('SELECT * FROM dishes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4044, '菜品不存在');

    const body = dishWriteSchema.parse(req.body);
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(body.categoryId);
    if (!cat) throw new HttpError(400, 4006, '所属分类不存在');

    db.transaction(() => {
      db.prepare(
        `UPDATE dishes SET
          category_id = ?, name = ?, description = ?, ingredients_hint = ?,
          thumb_url = ?, image_url = ?, count_mode = ?, tags = ?, spicy_level = ?,
          base_gathering_count = ?, is_available = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        body.categoryId,
        body.name,
        body.description,
        body.ingredientsHint,
        body.thumbUrl,
        body.imageUrl,
        body.countMode,
        JSON.stringify(body.tags),
        body.spicyLevel,
        body.baseGatheringCount,
        body.isAvailable ? 1 : 0,
        nowIso(),
        id
      );

      if (existing.category_id !== body.categoryId) {
        normalizeOrder(db, 'dishes', { column: 'category_id', value: existing.category_id });
        placeNewItemOrder(
          db,
          'dishes',
          id,
          body.sortOrder === undefined ? null : body.sortOrder,
          { column: 'category_id', value: body.categoryId }
        );
      } else {
        moveItemOrder(db, 'dishes', id, body.sortOrder, { column: 'category_id', value: body.categoryId });
      }
    })();

    // 清理不再被任何记录引用的旧菜品缩略图与预览大图
    if (existing.thumb_url && existing.thumb_url !== body.thumbUrl) {
      deleteUploadIfUnreferenced(db, config.uploadsDir, existing.thumb_url);
    }
    if (existing.image_url && existing.image_url !== body.imageUrl) {
      deleteUploadIfUnreferenced(db, config.uploadsDir, existing.image_url);
    }

    const dish = getDishesWithStats(db, { includeUnavailable: true }).find((d) => d.id === id);
    res.json({ code: 0, data: dish });
  });

  router.delete('/dishes/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '菜品编号');
    const existing = db.prepare('SELECT * FROM dishes WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4044, '菜品不存在');

    db.transaction(() => {
      db.prepare('DELETE FROM dishes WHERE id = ?').run(id);
      normalizeOrder(db, 'dishes', { column: 'category_id', value: existing.category_id });
    })();
    if (existing.thumb_url) deleteUploadIfUnreferenced(db, config.uploadsDir, existing.thumb_url);
    if (existing.image_url) deleteUploadIfUnreferenced(db, config.uploadsDir, existing.image_url);

    res.json({ code: 0, data: { deleted: true } });
  });

  router.patch('/dishes/batch-availability', (req, res) => {
    const body = batchAvailabilitySchema.parse(req.body);
    const now = nowIso();
    const placeholders = body.dishIds.map(() => '?').join(',');
    const info = db
      .prepare(`UPDATE dishes SET is_available = ?, updated_at = ? WHERE id IN (${placeholders})`)
      .run(body.isAvailable ? 1 : 0, now, ...body.dishIds);
    res.json({ code: 0, data: { updatedCount: info.changes } });
  });

  // ---------- 图片上传（?type=dish|cover） ----------
  router.post(
    '/upload',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new HttpError(400, 4003, '请先选择需要上传的图片');
      }
      const type = req.query.type === 'cover' ? 'cover' : 'dish';

      if (type === 'cover') {
        const result = await processCoverImage(req.file.buffer, config.uploadsDir);
        if (req.body?.oldCoverUrl) {
          deleteUploadIfUnreferenced(db, config.uploadsDir, req.body.oldCoverUrl);
        }
        return res.json({ code: 0, data: result });
      }

      const moduleCfg = getSetting(db, 'module_config');
      const result = await processDishImage(req.file.buffer, config.uploadsDir, {
        desaturate: Boolean(moduleCfg.dishImageDesaturate),
      });
      if (req.body?.oldThumbUrl) deleteUploadIfUnreferenced(db, config.uploadsDir, req.body.oldThumbUrl);
      if (req.body?.oldImageUrl) deleteUploadIfUnreferenced(db, config.uploadsDir, req.body.oldImageUrl);

      res.json({ code: 0, data: result });
    })
  );

  // ---------- 预设活动 CRUD ----------
  router.get('/activities', (_req, res) => {
    const rows = db.prepare('SELECT * FROM activities ORDER BY sort_order ASC, id ASC').all();
    res.json({
      code: 0,
      data: rows.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description || '',
        isEnabled: a.is_enabled === 1,
        sortOrder: a.sort_order,
        createdAt: a.created_at,
      })),
    });
  });

  router.post('/activities', (req, res) => {
    const body = activityWriteSchema.parse(req.body);
    const createdId = db.transaction(() => {
      const info = db
        .prepare(
          'INSERT INTO activities (title, description, is_enabled, sort_order, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(body.title, body.description, body.isEnabled ? 1 : 0, 99999, nowIso());
      const newId = Number(info.lastInsertRowid);
      placeNewItemOrder(db, 'activities', newId, body.sortOrder);
      return newId;
    })();
    const a = db.prepare('SELECT * FROM activities WHERE id = ?').get(createdId);
    res.status(201).json({
      code: 0,
      data: {
        id: a.id,
        title: a.title,
        description: a.description,
        isEnabled: a.is_enabled === 1,
        sortOrder: a.sort_order,
        createdAt: a.created_at,
      },
    });
  });

  router.put('/activities/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '活动编号');
    const existing = db.prepare('SELECT * FROM activities WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4045, '预设活动不存在');

    const body = activityWriteSchema.parse(req.body);
    db.transaction(() => {
      db.prepare('UPDATE activities SET title = ?, description = ?, is_enabled = ? WHERE id = ?').run(
        body.title,
        body.description,
        body.isEnabled ? 1 : 0,
        id
      );
      moveItemOrder(db, 'activities', id, body.sortOrder);
    })();
    const a = db.prepare('SELECT * FROM activities WHERE id = ?').get(id);
    res.json({
      code: 0,
      data: {
        id: a.id,
        title: a.title,
        description: a.description,
        isEnabled: a.is_enabled === 1,
        sortOrder: a.sort_order,
        createdAt: a.created_at,
      },
    });
  });

  router.delete('/activities/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '活动编号');
    const changes = db.transaction(() => {
      const info = db.prepare('DELETE FROM activities WHERE id = ?').run(id);
      if (info.changes > 0) normalizeOrder(db, 'activities');
      return info.changes;
    })();
    if (changes === 0) throw new HttpError(404, 4045, '预设活动不存在');
    res.json({ code: 0, data: { deleted: true } });
  });

  // ---------- 到家指南自定义条目 CRUD（不含 Wi-Fi） ----------
  router.get('/guide-items', (_req, res) => {
    const rows = db.prepare('SELECT * FROM guide_items ORDER BY sort_order ASC, id ASC').all();
    res.json({
      code: 0,
      data: rows.map((g) => ({
        id: g.id,
        title: g.title,
        content: g.content,
        copyable: g.copyable === 1,
        isEnabled: g.is_enabled === 1,
        sortOrder: g.sort_order,
        createdAt: g.created_at,
        updatedAt: g.updated_at,
      })),
    });
  });

  router.post('/guide-items', (req, res) => {
    const body = guideItemWriteSchema.parse(req.body);
    const now = nowIso();
    const createdId = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO guide_items (title, content, copyable, is_enabled, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(body.title, body.content, body.copyable ? 1 : 0, body.isEnabled ? 1 : 0, 99999, now, now);
      const newId = Number(info.lastInsertRowid);
      placeNewItemOrder(db, 'guide_items', newId, body.sortOrder);
      return newId;
    })();
    const g = db.prepare('SELECT * FROM guide_items WHERE id = ?').get(createdId);
    res.status(201).json({
      code: 0,
      data: {
        id: g.id,
        title: g.title,
        content: g.content,
        copyable: g.copyable === 1,
        isEnabled: g.is_enabled === 1,
        sortOrder: g.sort_order,
        createdAt: g.created_at,
        updatedAt: g.updated_at,
      },
    });
  });

  router.put('/guide-items/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '指南条目编号');
    const existing = db.prepare('SELECT * FROM guide_items WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 4046, '指南条目不存在');

    const body = guideItemWriteSchema.parse(req.body);
    db.transaction(() => {
      db.prepare(
        `UPDATE guide_items SET title = ?, content = ?, copyable = ?, is_enabled = ?, updated_at = ?
         WHERE id = ?`
      ).run(body.title, body.content, body.copyable ? 1 : 0, body.isEnabled ? 1 : 0, nowIso(), id);
      moveItemOrder(db, 'guide_items', id, body.sortOrder);
    })();
    const g = db.prepare('SELECT * FROM guide_items WHERE id = ?').get(id);
    res.json({
      code: 0,
      data: {
        id: g.id,
        title: g.title,
        content: g.content,
        copyable: g.copyable === 1,
        isEnabled: g.is_enabled === 1,
        sortOrder: g.sort_order,
        createdAt: g.created_at,
        updatedAt: g.updated_at,
      },
    });
  });

  router.delete('/guide-items/:id', (req, res) => {
    const id = parsePositiveId(req.params.id, '指南条目编号');
    const changes = db.transaction(() => {
      const info = db.prepare('DELETE FROM guide_items WHERE id = ?').run(id);
      if (info.changes > 0) normalizeOrder(db, 'guide_items');
      return info.changes;
    })();
    if (changes === 0) throw new HttpError(404, 4046, '指南条目不存在');
    res.json({ code: 0, data: { deleted: true } });
  });
}
