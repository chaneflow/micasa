/**
 * SQLite 数据库连接初始化、建表、版本迁移与配置表读写封装
 * 注意：better-sqlite3 为同步驱动，禁止对其查询包装 async/await。
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DEFAULT_SETTINGS, SETTINGS_SCHEMAS } from '../schemas/settings.js';
import { seedDatabase } from './seed.js';
import { normalizeAllOrders } from '../services/ordering.js';

/** 返回当前 ISO-8601 UTC 时间戳 */
export function nowIso() {
  return new Date().toISOString();
}

/** 安全解析 JSON 字符串，解析失败时回退默认值 */
export function parseJsonSafe(text, fallback) {
  if (typeof text !== 'string' || !text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/**
 * 创建并初始化 SQLite 实例
 * 启动必配 WAL、synchronous=NORMAL、foreign_keys=ON、busy_timeout=5000
 */
export function createDatabase(dbPath = ':memory:', options = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  initSchema(db);
  runMigrations(db);

  if (options.seed !== false) {
    seedDatabase(db);
  }

  return db;
}

const CURRENT_SCHEMA_VERSION = 5;

function runMigrations(db) {
  const currentVersion = Number(db.pragma('user_version', { simple: true }) || 0);
  if (currentVersion >= CURRENT_SCHEMA_VERSION) return;

  db.transaction(() => {
    // v2：为 users 表补齐 is_blocked 封禁标记（存量库平滑升级）
    if (currentVersion < 2) {
      const cols = db.prepare('PRAGMA table_info(users)').all();
      if (!cols.some((c) => c.name === 'is_blocked')) {
        db.exec('ALTER TABLE users ADD COLUMN is_blocked INTEGER NOT NULL DEFAULT 0');
      }
    }
    // v3：新增 drop_in_requests 临时起意做客申请表（需主人审批）
    if (currentVersion < 3) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS drop_in_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          desired_date TEXT NOT NULL,
          desired_time TEXT NOT NULL DEFAULT '',
          party_size INTEGER NOT NULL DEFAULT 1 CHECK (party_size >= 1 AND party_size <= 10),
          message TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
          host_reply TEXT NOT NULL DEFAULT '',
          gathering_id INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (gathering_id) REFERENCES gatherings(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_drop_in_status
          ON drop_in_requests(status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_drop_in_user
          ON drop_in_requests(user_id, status);
      `);
    }
    // v4：统一将 categories / dishes / activities / guide_items 整理为从 1 开始的连续序号
    if (currentVersion < 4) {
      normalizeAllOrders(db);
    }
    // v5：补齐 orders(user_id) 与 gathering_access(user_id) 高频查询索引
    if (currentVersion < 5) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_orders_user_status
          ON orders(user_id, status, rsvp_status);
        CREATE INDEX IF NOT EXISTS idx_gathering_access_user
          ON gathering_access(user_id);
      `);
    }
    db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION}`);
  })();
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      openid TEXT UNIQUE NOT NULL,
      real_name TEXT NOT NULL DEFAULT '',
      is_host INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      dietary_tags TEXT NOT NULL DEFAULT '[]',
      dietary_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gatherings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      issue_no TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      cover_url TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL DEFAULT '',
      event_time TEXT NOT NULL DEFAULT '',
      announcement TEXT NOT NULL DEFAULT '',
      invite_code TEXT NOT NULL DEFAULT '',
      kitchen_status TEXT NOT NULL DEFAULT 'received',
      kitchen_updated_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'locked', 'archived')),
      is_default INTEGER NOT NULL DEFAULT 0,
      guide_visibility TEXT NOT NULL DEFAULT 'verified' CHECK (guide_visibility IN ('hidden', 'verified', 'confirmed')),
      module_overrides TEXT NOT NULL DEFAULT '{}',
      checked_state TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_gatherings_single_default
      ON gatherings(is_default)
      WHERE is_default = 1;

    CREATE TABLE IF NOT EXISTS gathering_access (
      gathering_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      verified_at TEXT NOT NULL,
      PRIMARY KEY (gathering_id, user_id),
      FOREIGN KEY (gathering_id) REFERENCES gatherings(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_gathering_access_user
      ON gathering_access(user_id);

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      ingredients_hint TEXT NOT NULL DEFAULT '',
      thumb_url TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      count_mode TEXT NOT NULL DEFAULT 'vote' CHECK (count_mode IN ('vote', 'portion')),
      tags TEXT NOT NULL DEFAULT '[]',
      spicy_level TEXT NOT NULL DEFAULT '不辣',
      base_gathering_count INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_dishes_category ON dishes(category_id, sort_order);

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gathering_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      rsvp_status TEXT NOT NULL DEFAULT 'going' CHECK (rsvp_status IN ('going', 'maybe', 'declined')),
      party_size INTEGER NOT NULL DEFAULT 1 CHECK (party_size >= 0 AND party_size <= 10),
      eta TEXT NOT NULL DEFAULT '',
      activity_ids TEXT NOT NULL DEFAULT '[]',
      activity_titles_snapshot TEXT NOT NULL DEFAULT '[]',
      custom_activity TEXT NOT NULL DEFAULT '',
      dietary_tags_snapshot TEXT NOT NULL DEFAULT '[]',
      dietary_note_snapshot TEXT NOT NULL DEFAULT '',
      remark TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (gathering_id, user_id),
      FOREIGN KEY (gathering_id) REFERENCES gatherings(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_gathering_active
      ON orders(gathering_id, status, rsvp_status);

    CREATE INDEX IF NOT EXISTS idx_orders_user_status
      ON orders(user_id, status, rsvp_status);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      dish_id INTEGER,
      dish_name_snapshot TEXT NOT NULL,
      count_mode_snapshot TEXT NOT NULL DEFAULT 'vote' CHECK (count_mode_snapshot IN ('vote', 'portion')),
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1 AND quantity <= 10),
      UNIQUE (order_id, dish_id),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_order_items_dish_id
      ON order_items(dish_id);

    CREATE TABLE IF NOT EXISTS guide_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      copyable INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drop_in_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      desired_date TEXT NOT NULL,
      desired_time TEXT NOT NULL DEFAULT '',
      party_size INTEGER NOT NULL DEFAULT 1 CHECK (party_size >= 1 AND party_size <= 10),
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
      host_reply TEXT NOT NULL DEFAULT '',
      gathering_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (gathering_id) REFERENCES gatherings(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_drop_in_status
      ON drop_in_requests(status, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_drop_in_user
      ON drop_in_requests(user_id, status);
  `);
}

/** 按数据库实例隔离的 settings 写穿缓存，避免高频轮询重复查询与 Zod 校验 */
const settingsCache = new WeakMap();

function getDbSettingsCache(db) {
  let cache = settingsCache.get(db);
  if (!cache) {
    cache = new Map();
    settingsCache.set(db, cache);
  }
  return cache;
}

/** 读取单类系统配置并经 Zod 校验兜底（命中写穿缓存时返回深拷贝防外部误改） */
export function getSetting(db, key) {
  const schema = SETTINGS_SCHEMAS[key];
  const fallback = DEFAULT_SETTINGS[key];
  if (!schema) {
    throw new Error(`Unknown setting key: ${key}`);
  }
  const cache = getDbSettingsCache(db);
  if (cache.has(key)) {
    return structuredClone(cache.get(key));
  }
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  let value;
  if (!row) {
    value = schema.parse(fallback);
  } else {
    const parsedJson = parseJsonSafe(row.value, fallback);
    const result = schema.safeParse(parsedJson);
    value = result.success ? result.data : schema.parse(fallback);
  }
  cache.set(key, value);
  return structuredClone(value);
}

/** 一次性读取全部五类动态配置 */
export function getAllSettings(db) {
  return {
    ui_copy: getSetting(db, 'ui_copy'),
    module_config: getSetting(db, 'module_config'),
    dictionaries: getSetting(db, 'dictionaries'),
    location_guide: getSetting(db, 'location_guide'),
    webhook_config: getSetting(db, 'webhook_config'),
  };
}

/** 校验并持久化单类动态配置，同时刷新写穿缓存 */
export function setSetting(db, key, value) {
  const schema = SETTINGS_SCHEMAS[key];
  if (!schema) {
    throw new Error(`Unknown setting key: ${key}`);
  }
  const validated = schema.parse(value);
  const now = nowIso();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(validated), now);
  getDbSettingsCache(db).set(key, validated);
  return structuredClone(validated);
}

/** 一键将全站文案恢复为出厂默认文案 */
export function resetUiCopy(db) {
  return setSetting(db, 'ui_copy', DEFAULT_SETTINGS.ui_copy);
}
