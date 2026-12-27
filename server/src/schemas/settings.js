/**
 * 全站五类动态配置（settings 表）的 Zod 强校验定义与出厂默认值
 * 覆盖：ui_copy（全站文案）、module_config（模块与细粒度控件开关）、dictionaries（全站字典）、
 * location_guide（地图导航）、webhook_config（通知推送）。
 */
import { z } from 'zod';

/** 全站默认界面文案（不含表情符号，支持后台全量改写与一键恢复） */
export const DEFAULT_UI_COPY = {
  brandTitle: '欢迎来到我家',
  brandSubtitle: 'Mi Casa',
  tabHome: '首页',
  tabWall: '今晚的餐桌',
  tabProfile: '我的',

  loginLead: '饭菜与老友都在等你，进来坐坐吧',
  loginWelcomeTitle: '很高兴你来家里做客',
  loginWelcomeDesc: '登录即可查看近期聚会排期，挑几道今天想吃的菜',
  loginSubmitBtn: '微信一键快速登录',

  registerTitle: '怎么称呼你',
  registerSubtitle: '留个大家平时叫你的名字，方便主人接待与认人',
  registerInputPlaceholder: '输入真实姓名或常用称呼',
  registerDietaryTitle: '平时有哪些忌口（选填）',
  registerDietaryNotePlaceholder: '补充其他忌口或过敏原（选填）',
  registerPrivacyNotice: '真实姓名仅用于主人接待识别与同场聚会展示，不会对外公开',
  registerInviteRequiredTip: '仅限受邀亲友登记，请点击主人邀请卡片进入或输入聚会口令',
  registerSubmitBtn: '记住了，进去看看',

  homeHostBarTitle: '主人快捷面板',
  homeMainCta: '挑几道想吃的',
  homeUpdateCta: '修改我的选择',
  homeDeclineLink: '这次来不了？留句话',
  homeGuideOverline: 'HOW TO GET HERE',
  homeGuideTitle: '到家指南',
  homeGuideNavBtn: '打开地图导航',
  homeLockedBadge: '已锁定菜单',
  homeEmptyGatheringTitle: '暂时还没有开放中的聚会',
  homeEmptyGatheringDesc: '等主人发来下一场邀请卡片，我们再聚',
  homeScheduleOverline: 'SCHEDULE',
  homeScheduleTitle: '近期聚会排期',
  homeDropInBtn: '临时起意想来做客',
  homeDropInTitle: '临时起意预约',
  homeDropInSubtitle: '选个想来的时间，提交后立即通知主人确认',

  menuOverline: 'MENU',
  menuTitle: '挑几道想吃的',
  menuLockedBanner: '主人已开始采买备菜，菜单已锁定，仍可修改到达时间与同行人数',
  menuHotCategoryName: '大家已点',
  menuUnavailableLabel: '今天不供应',
  menuLockedItemTip: '已开始备菜',
  menuNextBtn: '下一步',
  menuSelectedPrefix: '已选',
  menuEmptyTip: '主人还在整理这份菜单',

  activityOverline: 'AFTER DINNER',
  activityTitle: '吃完玩点啥',
  rsvpGoingLabel: '欣然赴约',
  rsvpMaybeLabel: '还在确认',
  rsvpDeclinedLabel: '这次来不了',
  activitySectionTitle: '饭后想一起做什么',
  partySizeLabel: '同行人数',
  etaLabel: '预计什么时候到',
  dietarySectionTitle: '本场忌口确认',
  customActivityTitle: '还有什么特别想做的',
  customActivityPlaceholder: '想看的电影片单、想听的 BGM 或任何特别愿望',
  remarkTitle: '给主人留句话',
  remarkPlaceholder: '有什么想提前交代的都可以写在这里',
  declinedRemarkPlaceholder: '这次错过有点可惜，给主人留句祝福吧',
  submitCreateBtn: '就这些，帮我留座',
  submitUpdateBtn: '保存修改',
  confirmSheetTitle: '已为你留座',
  confirmSheetSubtitle: '锁单前都可以随时回来调整',
  confirmSheetWallBtn: '看看今晚的餐桌',

  wallOverline: 'TONIGHT',
  wallTitle: '今晚的餐桌',
  wallEmptyTip: '还没有人点菜，来做第一个吧',
  wallNoGatheringTitle: '暂时还没有开放中的聚会',
  wallNoGatheringDesc: '当前没有进行中的聚会场次，暂时无法点餐；等主人开席或发来邀请再来挑选吧',
  wallDishSectionTitle: '大家想吃的菜',
  wallGuestSectionTitle: '赴约的朋友',
  wallDeclinedCollapseTitle: '还在确认 / 这次来不了',
  wallMyEditLink: '去修改',

  profileOverline: 'PROFILE',
  profileTitle: '我的',
  profileMyPlanTitle: '本场我的安排',
  profileThemeTitle: '外观主题',
  profileHistoryTitle: '往期做客记录',
  profileHistoryEmpty: '还没有归档的往期聚会记录',
  profileCancelBtn: '取消本次赴约',
  profileHostBindTitle: '主人身份绑定',

  shareTitleTemplate: '{hostName}邀请你来家里吃「{title}」',
  inviteCodeTitle: '输入聚会口令',
  inviteCodeSubtitle: '这场聚会仅对受邀亲友开放',
  inviteCodePlaceholder: '请输入主人告知的口令',
  inviteCodeSubmitBtn: '验证进入',
};

export const uiCopySchema = z.object(
  Object.fromEntries(
    Object.entries(DEFAULT_UI_COPY).map(([k, v]) => [k, z.string().max(200).default(v)])
  )
);

export const DEFAULT_MODULE_CONFIG = {
  homeSections: [
    { key: 'hostToolbar', label: '主人快捷工具条', enabled: true },
    { key: 'brandHeader', label: '头部品牌与欢迎语', enabled: true },
    { key: 'gatheringCard', label: '场次主卡', enabled: true },
    { key: 'kitchenProgress', label: '厨房进度条', enabled: true },
    { key: 'personalStatus', label: '个人状态条', enabled: true },
    { key: 'entryList', label: '核心入口列表', enabled: true },
    { key: 'guideCard', label: '到家指南卡片', enabled: true },
    { key: 'declineLink', label: '这次来不了入口', enabled: true },
  ],
  homeEntries: [
    {
      id: 'entry-menu',
      indexLabel: '01',
      title: '挑几道想吃的',
      subtitle: '合餐点菜与按位饮品',
      target: 'menu',
      enabled: true,
    },
    {
      id: 'entry-activity',
      indexLabel: '02',
      title: '吃完玩点啥',
      subtitle: '预设活动与自由愿望',
      target: 'activity',
      enabled: true,
    },
    {
      id: 'entry-wall',
      indexLabel: '03',
      title: '今晚的餐桌',
      subtitle: '看看大家都选了什么',
      target: 'wall',
      enabled: true,
    },
  ],
  controls: {
    hostToolbarEnabled: true,
    menuShowHotCategory: true,
    dishShowTotalCount: true,
    dishShowCurrentCount: true,
    dishShowTags: true,
    activityShowRsvpSwitch: true,
    activityShowPresets: true,
    activityShowPartySize: true,
    activityShowEta: true,
    activityShowDietary: true,
    activityShowCustom: true,
    wallShowDishBars: true,
    wallShowInactiveFold: true,
    profileShowThemeSwitch: true,
    profileShowHistory: true,
    requireInviteForNewUser: false,
    profileAllowEditName: true,
    homeShowSchedule: true,
    homeShowDropIn: true,
  },
  defaultTheme: 'light',
  dishImageDesaturate: false,
};

const homeSectionSchema = z.object({
  key: z.enum([
    'hostToolbar',
    'brandHeader',
    'gatheringCard',
    'kitchenProgress',
    'personalStatus',
    'entryList',
    'guideCard',
    'declineLink',
  ]),
  label: z.string().trim().min(1).max(40),
  enabled: z.boolean(),
});

const homeEntrySchema = z.object({
  id: z.string().trim().min(1).max(40),
  indexLabel: z.string().trim().min(1).max(10),
  title: z.string().trim().min(1).max(40),
  subtitle: z.string().trim().max(80).default(''),
  target: z.enum(['menu', 'activity', 'wall', 'profile']),
  enabled: z.boolean().default(true),
});

export const controlsSchema = z.object({
  hostToolbarEnabled: z.boolean().default(true),
  menuShowHotCategory: z.boolean().default(true),
  dishShowTotalCount: z.boolean().default(true),
  dishShowCurrentCount: z.boolean().default(true),
  dishShowTags: z.boolean().default(true),
  activityShowRsvpSwitch: z.boolean().default(true),
  activityShowPresets: z.boolean().default(true),
  activityShowPartySize: z.boolean().default(true),
  activityShowEta: z.boolean().default(true),
  activityShowDietary: z.boolean().default(true),
  activityShowCustom: z.boolean().default(true),
  wallShowDishBars: z.boolean().default(true),
  wallShowInactiveFold: z.boolean().default(true),
  profileShowThemeSwitch: z.boolean().default(true),
  profileShowHistory: z.boolean().default(true),
  requireInviteForNewUser: z.boolean().default(false),
  profileAllowEditName: z.boolean().default(true),
  homeShowSchedule: z.boolean().default(true),
  homeShowDropIn: z.boolean().default(true),
});

export const moduleConfigSchema = z.object({
  homeSections: z.array(homeSectionSchema).default(DEFAULT_MODULE_CONFIG.homeSections),
  homeEntries: z.array(homeEntrySchema).default(DEFAULT_MODULE_CONFIG.homeEntries),
  controls: controlsSchema.default(DEFAULT_MODULE_CONFIG.controls),
  defaultTheme: z.enum(['light', 'night', 'system']).default('light'),
  dishImageDesaturate: z.boolean().default(false),
});

export const moduleOverridesSchema = z
  .object({
    homeSections: z.array(homeSectionSchema).optional(),
    homeEntries: z.array(homeEntrySchema).optional(),
    controls: controlsSchema.partial().optional(),
    defaultTheme: z.enum(['light', 'night', 'system']).optional(),
  })
  .default({});

export const DEFAULT_DICTIONARIES = {
  dietaryTags: [
    '不吃香菜',
    '不吃葱姜蒜',
    '不能吃辣',
    '不吃海鲜',
    '不吃坚果',
    '乳糖不耐受',
    '不吃牛羊肉',
    '不喝酒',
  ],
  spicyLevels: ['不辣', '微辣', '中辣', '特辣', '冷盘', '热饮', '冷饮'],
  dishTags: ['招牌拿手', '下饭', '清淡', '微醺', '耗时炖煮', '应季'],
  etaOptions: ['准点到达', '提前半小时', '晚到半小时', '晚到一小时', '饭点后再来'],
  kitchenStages: [
    { key: 'received', label: '正在收集大家的口味', sortOrder: 1, autoLockMenu: false },
    { key: 'shopping', label: '菜单已锁定', sortOrder: 2, autoLockMenu: true },
    { key: 'finished', label: '谢谢你来做客', sortOrder: 3, autoLockMenu: true },
  ],
};

const kitchenStageSchema = z.object({
  key: z.string().trim().min(1).max(32).regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().trim().min(1).max(40),
  sortOrder: z.number().int().min(0).max(999),
  autoLockMenu: z.boolean().default(false),
});

export const dictionariesSchema = z.object({
  dietaryTags: z.array(z.string().trim().min(1).max(30)).default(DEFAULT_DICTIONARIES.dietaryTags),
  spicyLevels: z.array(z.string().trim().min(1).max(20)).default(DEFAULT_DICTIONARIES.spicyLevels),
  dishTags: z.array(z.string().trim().min(1).max(20)).default(DEFAULT_DICTIONARIES.dishTags),
  etaOptions: z.array(z.string().trim().min(1).max(30)).default(DEFAULT_DICTIONARIES.etaOptions),
  kitchenStages: z
    .array(kitchenStageSchema)
    .min(1)
    .default(DEFAULT_DICTIONARIES.kitchenStages),
});

export const DEFAULT_LOCATION_GUIDE = {
  enabled: false,
  name: '',
  address: '',
  latitude: 0,
  longitude: 0,
};

export const locationGuideSchema = z.object({
  enabled: z.boolean().default(false),
  name: z.string().trim().max(80).default(''),
  address: z.string().trim().max(200).default(''),
  latitude: z.coerce.number().min(-90).max(90).default(0),
  longitude: z.coerce.number().min(-180).max(180).default(0),
});

export const DEFAULT_WEBHOOK_CONFIG = {
  enabled: false,
  channel: 'custom',
  url: '',
  secret: '',
  onOrderCreate: true,
  onOrderUpdate: true,
  onOrderCancel: true,
  onDropInRequest: true,
};

function isValidHttpUrl(val) {
  if (!val) return true;
  if (!/^https?:\/\//i.test(val)) return false;
  try {
    const u = new URL(val);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const webhookConfigSchema = z.object({
  enabled: z.boolean().default(false),
  channel: z.enum(['bark', 'feishu', 'wecom', 'custom']).default('custom'),
  url: z
    .string()
    .trim()
    .max(500)
    .default('')
    .refine(isValidHttpUrl, { message: 'Webhook 地址须为合法的 http:// 或 https:// URL' }),
  secret: z.string().trim().max(200).default(''),
  onOrderCreate: z.boolean().default(true),
  onOrderUpdate: z.boolean().default(true),
  onOrderCancel: z.boolean().default(true),
  onDropInRequest: z.boolean().default(true),
});

export const SETTINGS_SCHEMAS = {
  ui_copy: uiCopySchema,
  module_config: moduleConfigSchema,
  dictionaries: dictionariesSchema,
  location_guide: locationGuideSchema,
  webhook_config: webhookConfigSchema,
};

export const DEFAULT_SETTINGS = {
  ui_copy: DEFAULT_UI_COPY,
  module_config: DEFAULT_MODULE_CONFIG,
  dictionaries: DEFAULT_DICTIONARIES,
  location_guide: DEFAULT_LOCATION_GUIDE,
  webhook_config: DEFAULT_WEBHOOK_CONFIG,
};

/** 合并全局模块配置与单场专属覆盖（module_overrides） */
export function mergeModuleConfig(baseConfig, overridesRaw) {
  const base = moduleConfigSchema.parse(baseConfig || DEFAULT_MODULE_CONFIG);
  const overrides = moduleOverridesSchema.parse(overridesRaw || {});
  return {
    ...base,
    homeSections: overrides.homeSections || base.homeSections,
    homeEntries: overrides.homeEntries || base.homeEntries,
    controls: {
      ...base.controls,
      ...(overrides.controls || {}),
    },
    defaultTheme: overrides.defaultTheme || base.defaultTheme,
  };
}
