/**
 * 小程序端聚会浏览与门禁路由
 * 包含：欢迎首页（含 inviteToken 自动授权与场次覆盖合并）、口令校验、双栏菜单、预设活动与今晚的餐桌。
 */
import crypto from 'node:crypto';
import { nowIso, getAllSettings, parseJsonSafe } from '../../db/index.js';
import { mergeModuleConfig } from '../../schemas/settings.js';
import { verifyInviteCodeSchema } from '../../schemas/requests.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { HttpError } from '../../middleware/errorHandler.js';
import {
  generateInviteToken,
  verifyInviteToken,
  timingSafePasswordEquals,
} from '../../services/inviteToken.js';
import {
  formatUser,
  formatGathering,
  getDishesWithStats,
  getOrderWithItems,
  buildWallData,
  buildDisplayNameResolver,
  computeWxTag,
  archiveExpiredGatherings,
} from '../../services/queries.js';
import { getLatestDropInForUser } from '../../services/dropIns.js';

/** 返回带弱 ETag 的动态 JSON 响应，内容未变更时直接回 304 节省家宽上行 */
function sendJsonWithEtag(req, res, data, hashTarget = data) {
  const hashSource = hashTarget === data ? null : JSON.stringify(hashTarget);
  const body = JSON.stringify({ code: 0, data });
  const etag = `W/"${crypto.createHash('sha1').update(hashSource || body).digest('hex').slice(0, 16)}"`;
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('ETag', etag);
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  return res.type('application/json').send(body);
}

export function registerMiniGatheringRoutes(router, { db, config, authGuest, checkGathering }) {
  // 手动输入口令防爆破限流（按用户 + 场次隔离，仅输错口令计次，输对清零，不连累同 Wi-Fi 其他朋友）
  const inviteCodeLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    max: config.nodeEnv === 'test' ? 100 : 10,
    keyFn: (req) => `invite:${req.user?.id || req.ip}:${req.params.id}`,
    countOnlyFailed: true,
    resetOnSuccess: true,
    message: '口令尝试次数过多，请 5 分钟后再试',
  });

  // 欢迎首页：自动核验 inviteToken 并落库授权，合并单场 moduleOverrides 与动态文案
  router.get('/home', authGuest, (req, res) => {
    archiveExpiredGatherings(db);
    const rawGatheringId = req.query.gatheringId ? Number(req.query.gatheringId) : null;
    const inviteToken = typeof req.query.inviteToken === 'string' ? req.query.inviteToken.trim() : '';

    const settings = getAllSettings(db);
    const isHost = req.user.is_host === 1;

    // 1. 按优先级定位目标场次：显式 gatheringId > 默认首页场次 > 最近进行中场次
    let gathering = null;
    if (rawGatheringId && Number.isInteger(rawGatheringId) && rawGatheringId > 0) {
      gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(rawGatheringId);
      if (gathering && gathering.status === 'draft' && !isHost) {
        gathering = null;
      }
    }
    if (!gathering) {
      gathering = db
        .prepare("SELECT * FROM gatherings WHERE is_default = 1 AND status IN ('active', 'locked') LIMIT 1")
        .get();
    }
    if (!gathering) {
      gathering = db
        .prepare("SELECT * FROM gatherings WHERE status IN ('active', 'locked') ORDER BY id DESC LIMIT 1")
        .get();
    }
    if (!gathering && isHost) {
      gathering = db.prepare('SELECT * FROM gatherings ORDER BY id DESC LIMIT 1').get();
    }

    // 2. 查询当前用户已授权场次集合、近期聚会排期（未授权私密场次严格脱敏）及临时起意状态
    const buildHomeExtras = () => {
      const accessRows = db
        .prepare('SELECT gathering_id FROM gathering_access WHERE user_id = ?')
        .all(req.user.id);
      const accessSet = new Set(accessRows.map((r) => r.gathering_id));

      const availableRows = isHost
        ? db
            .prepare("SELECT * FROM gatherings WHERE status != 'archived' ORDER BY is_default DESC, id DESC")
            .all()
        : db
            .prepare(
              `SELECT DISTINCT g.*
               FROM gatherings g
               LEFT JOIN gathering_access ga ON ga.gathering_id = g.id AND ga.user_id = ?
               WHERE g.status IN ('active', 'locked')
                 AND (g.invite_code = '' OR ga.user_id IS NOT NULL)
               ORDER BY g.is_default DESC, g.id DESC`
            )
            .all(req.user.id);

      const availableGatherings = availableRows.map((g) => ({
        id: g.id,
        issueNo: g.issue_no || `Vol.${String(g.id).padStart(2, '0')}`,
        title: g.title,
        status: g.status,
        isDefault: g.is_default === 1,
        eventDate: g.event_date,
        eventTime: g.event_time,
      }));

      // 近期排期按日期/时间升序排列；未解锁的口令场次仅暴露日期与时间，标题脱敏为「私密聚会」
      const scheduleRows = db
        .prepare(
          `SELECT * FROM gatherings
           WHERE status IN ('active', 'locked')
           ORDER BY CASE WHEN event_date = '' THEN 1 ELSE 0 END ASC,
                    event_date ASC,
                    event_time ASC,
                    id ASC`
        )
        .all();

      const scheduleGatherings = scheduleRows.map((g) => {
        const hasInviteCode = Boolean(g.invite_code);
        const itemHasAccess = !hasInviteCode || isHost || accessSet.has(g.id);
        return {
          id: g.id,
          eventDate: g.event_date || '',
          eventTime: g.event_time || '',
          status: g.status,
          isDefault: g.is_default === 1,
          hasInviteCode,
          hasAccess: itemHasAccess,
          issueNo: itemHasAccess ? g.issue_no || `Vol.${String(g.id).padStart(2, '0')}` : '',
          title: itemHasAccess ? g.title : '私密聚会',
        };
      });

      const myLatestDropIn = getLatestDropInForUser(db, req.user.id);
      const pendingDropInCount = isHost
        ? Number(
            db.prepare("SELECT COUNT(*) AS cnt FROM drop_in_requests WHERE status = 'pending'").get()
              ?.cnt || 0
          )
        : 0;

      return { availableGatherings, scheduleGatherings, myLatestDropIn, pendingDropInCount };
    };

    if (!gathering) {
      const extras = buildHomeExtras();
      return sendJsonWithEtag(req, res, {
        user: formatUser(req.user),
        gathering: null,
        requiresInviteCode: false,
        dropInSubscribeTemplateId: config.wxDropInTmplId || '',
        ...extras,
        uiCopy: settings.ui_copy,
        moduleConfig: settings.module_config,
        dictionaries: settings.dictionaries,
      });
    }

    // 3. 口令与邀请签名凭证（inviteToken）自动授权校验
    let hasAccess = !gathering.invite_code || isHost;
    if (!hasAccess) {
      const existingAccess = db
        .prepare('SELECT 1 FROM gathering_access WHERE gathering_id = ? AND user_id = ?')
        .get(gathering.id, req.user.id);
      if (existingAccess) {
        hasAccess = true;
      } else if (inviteToken) {
        // 兼容分享卡片 24 位凭证与小程序码 scene 16 位截断凭证
        const fullToken = generateInviteToken(config.jwtSecret, gathering.id, gathering.invite_code);
        const tokenMatched =
          verifyInviteToken(config.jwtSecret, gathering.id, gathering.invite_code, inviteToken) ||
          (inviteToken.length === 16 &&
            fullToken.length >= 16 &&
            verifyInviteToken(
              config.jwtSecret,
              gathering.id,
              gathering.invite_code,
              fullToken.slice(0, 16) === inviteToken ? fullToken : ''
            ));
        if (tokenMatched) {
          db.prepare(
            'INSERT OR IGNORE INTO gathering_access (gathering_id, user_id, verified_at) VALUES (?, ?, ?)'
          ).run(gathering.id, req.user.id, nowIso());
          hasAccess = true;
        }
      }
    }

    const effectiveModuleConfig = mergeModuleConfig(
      settings.module_config,
      parseJsonSafe(gathering.module_overrides, {})
    );

    const extras = buildHomeExtras();

    // 未通过口令授权时严格脱敏：仅下发日期、时间与「私密聚会」占位，阻断真实标题、封面、公告、名单与到家指南泄漏
    if (!hasAccess) {
      return sendJsonWithEtag(req, res, {
        user: formatUser(req.user),
        requiresInviteCode: true,
        dropInSubscribeTemplateId: config.wxDropInTmplId || '',
        gathering: {
          id: gathering.id,
          issueNo: '',
          title: '私密聚会',
          coverUrl: '',
          eventDate: gathering.event_date || '',
          eventTime: gathering.event_time || '',
          status: gathering.status,
          hasInviteCode: true,
        },
        ...extras,
        uiCopy: settings.ui_copy,
        moduleConfig: effectiveModuleConfig,
        dictionaries: settings.dictionaries,
      });
    }

    // 4. 查询已确认赴约嘉宾头像堆叠与本人当前回执（同场重名自动附带微信短标识区分）
    const confirmedRows = db
      .prepare(
        `SELECT u.id AS user_id, u.openid AS user_openid, u.real_name, o.party_size
         FROM orders o
         INNER JOIN users u ON u.id = o.user_id
         WHERE o.gathering_id = ? AND o.status = 'active' AND o.rsvp_status = 'going'
         ORDER BY o.created_at ASC`
      )
      .all(gathering.id);
    const resolveConfirmedName = buildDisplayNameResolver(confirmedRows, {
      nameKey: 'real_name',
      openidKey: 'user_openid',
      userIdKey: 'user_id',
      fallback: '客',
    });
    const confirmedGuests = confirmedRows.map((r) => ({
      userId: r.user_id,
      realName: resolveConfirmedName(r),
      wxTag: computeWxTag(r.user_openid),
      partySize: r.party_size,
    }));

    const confirmedPeopleTotal = confirmedGuests.reduce((sum, g) => sum + g.partySize, 0);

    const myOrderRow = db
      .prepare("SELECT * FROM orders WHERE gathering_id = ? AND user_id = ? AND status = 'active'")
      .get(gathering.id, req.user.id);
    const myOrder = getOrderWithItems(db, myOrderRow);

    // 5. 按场次可见策略下发到家指南（已归档场次自动隐藏）
    let guideItems = [];
    let locationGuide = null;
    const isConfirmedGoing = myOrder && myOrder.rsvpStatus === 'going';
    const showGuide =
      gathering.status !== 'archived' &&
      (gathering.guide_visibility === 'verified' ||
        (gathering.guide_visibility === 'confirmed' && (isConfirmedGoing || isHost)));

    if (showGuide) {
      guideItems = db
        .prepare('SELECT * FROM guide_items WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC')
        .all()
        .map((g) => ({
          id: g.id,
          title: g.title,
          content: g.content,
          copyable: g.copyable === 1,
        }));
      if (settings.location_guide.enabled && settings.location_guide.name) {
        locationGuide = settings.location_guide;
      }
    }

    // 已通过口令/授权的来客也可拿到 HMAC inviteToken 用于代转发微信卡片（明文口令仍仅限主人）
    sendJsonWithEtag(req, res, {
      user: formatUser(req.user),
      requiresInviteCode: false,
      dropInSubscribeTemplateId: config.wxDropInTmplId || '',
      gathering: formatGathering(gathering, {
        includeInviteCode: isHost,
        includeInviteToken: true,
        jwtSecret: config.jwtSecret,
      }),
      confirmedGuests,
      confirmedPeopleTotal,
      myOrder,
      guideItems,
      locationGuide,
      ...extras,
      uiCopy: settings.ui_copy,
      moduleConfig: effectiveModuleConfig,
      dictionaries: settings.dictionaries,
    });
  });

  // 手动输入聚会口令校验并写入 gathering_access
  router.post('/gatherings/:id/verify-code', authGuest, inviteCodeLimiter, (req, res) => {
    const gatheringId = Number(req.params.id);
    if (!Number.isInteger(gatheringId) || gatheringId <= 0) {
      throw new HttpError(400, 4001, '无效的场次编号');
    }
    const gathering = db.prepare('SELECT * FROM gatherings WHERE id = ?').get(gatheringId);
    if (!gathering || (gathering.status === 'draft' && req.user.is_host !== 1)) {
      throw new HttpError(404, 4040, '聚会场次不存在');
    }

    const body = verifyInviteCodeSchema.parse(req.body);
    if (gathering.invite_code && !timingSafePasswordEquals(body.inviteCode, gathering.invite_code)) {
      throw new HttpError(403, 4033, '口令不正确，请向主人确认');
    }

    db.prepare(
      'INSERT OR IGNORE INTO gathering_access (gathering_id, user_id, verified_at) VALUES (?, ?, ?)'
    ).run(gatheringId, req.user.id, nowIso());

    res.json({
      code: 0,
      data: { verified: true, gatheringId },
    });
  });

  // 双栏选菜页：返回分类菜品、永久登场场次数、本场热度与「大家已点」聚合
  router.get('/gatherings/:id/menu', authGuest, checkGathering, (req, res) => {
    const gatheringId = req.gathering.id;
    const allDishes = getDishesWithStats(db, { gatheringId, includeUnavailable: true });

    // 本人已点但中途停供的菜品依然保留展示，便于客人保留或减份移除
    const myOrderRow = db
      .prepare("SELECT * FROM orders WHERE gathering_id = ? AND user_id = ? AND status = 'active'")
      .get(gatheringId, req.user.id);
    const myOrder = getOrderWithItems(db, myOrderRow);
    const myDishIds = new Set((myOrder?.items || []).map((i) => i.dishId));

    const visibleDishes = allDishes.filter((d) => d.isAvailable || myDishIds.has(d.id));

    const catMap = new Map();
    const catRows = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all();
    for (const c of catRows) {
      catMap.set(c.id, { id: c.id, name: c.name, sortOrder: c.sort_order, dishes: [] });
    }
    for (const d of visibleDishes) {
      const cat = catMap.get(d.categoryId);
      if (cat) cat.dishes.push(d);
    }

    const categories = Array.from(catMap.values()).filter((c) => c.dishes.length > 0);
    const hotDishes = visibleDishes
      .filter((d) => d.currentCount > 0)
      .sort((a, b) => b.currentCount - a.currentCount || b.totalGatheringCount - a.totalGatheringCount);

    res.json({
      code: 0,
      data: {
        gathering: formatGathering(req.gathering),
        categories,
        hotDishes,
        myOrder,
      },
    });
  });

  // 预设活动列表及本场想玩人数统计
  router.get('/gatherings/:id/activities', authGuest, checkGathering, (req, res) => {
    const gatheringId = req.gathering.id;
    const activities = db
      .prepare('SELECT * FROM activities WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC')
      .all();

    const activeOrders = db
      .prepare(
        "SELECT activity_ids FROM orders WHERE gathering_id = ? AND status = 'active' AND rsvp_status = 'going'"
      )
      .all(gatheringId);

    const countMap = new Map();
    for (const o of activeOrders) {
      const ids = parseJsonSafe(o.activity_ids, []);
      for (const id of ids) {
        countMap.set(Number(id), (countMap.get(Number(id)) || 0) + 1);
      }
    }

    res.json({
      code: 0,
      data: activities.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description || '',
        sortOrder: a.sort_order,
        wantCount: countMap.get(a.id) || 0,
      })),
    });
  });

  // 今晚的餐桌：全员汇总统计、菜品热度横条与嘉宾心愿卡片流（弱 ETag 忽略 syncedAt）
  router.get('/gatherings/:id/wall', authGuest, checkGathering, (req, res) => {
    const formattedGathering = formatGathering(req.gathering);
    const wall = buildWallData(db, req.gathering.id, req.user.id);
    const payload = {
      gathering: formattedGathering,
      ...wall,
    };
    const hashTarget = {
      gathering: formattedGathering,
      dishBars: wall.dishBars,
      goingCards: wall.goingCards,
      maybeCards: wall.maybeCards,
      declinedCards: wall.declinedCards,
    };
    sendJsonWithEtag(req, res, payload, hashTarget);
  });
}
