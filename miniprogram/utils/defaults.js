/**
 * 小程序前端全量配置默认值兜底表
 * 保证在网络未就绪或后台字段缺省时页面不白屏，服务端下发数据后按字段合并覆盖。
 */
const DEFAULT_UI_COPY = {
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

const DEFAULT_MODULE_CONFIG = {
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
    { id: 'entry-menu', indexLabel: '01', title: '挑几道想吃的', subtitle: '合餐点菜与按位饮品', target: 'menu', enabled: true },
    { id: 'entry-activity', indexLabel: '02', title: '吃完玩点啥', subtitle: '预设活动与自由愿望', target: 'activity', enabled: true },
    { id: 'entry-wall', indexLabel: '03', title: '今晚的餐桌', subtitle: '看看大家都选了什么', target: 'wall', enabled: true },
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

const DEFAULT_DICTIONARIES = {
  dietaryTags: ['不吃香菜', '不吃葱姜蒜', '不能吃辣', '不吃海鲜', '不吃坚果', '乳糖不耐受', '不吃牛羊肉', '不喝酒'],
  spicyLevels: ['不辣', '微辣', '中辣', '特辣', '冷盘', '热饮', '冷饮'],
  dishTags: ['招牌拿手', '下饭', '清淡', '微醺', '耗时炖煮', '应季'],
  etaOptions: ['准点到达', '提前半小时', '晚到半小时', '晚到一小时', '饭点后再来'],
  kitchenStages: [
    { key: 'received', label: '正在收集大家的口味', sortOrder: 1, autoLockMenu: false },
    { key: 'shopping', label: '菜单已锁定', sortOrder: 2, autoLockMenu: true },
    { key: 'finished', label: '谢谢你来做客', sortOrder: 3, autoLockMenu: true },
  ],
};

function mergeCopy(remote) {
  return Object.assign({}, DEFAULT_UI_COPY, remote || {});
}

function mergeModules(remote) {
  const r = remote || {};
  return {
    homeSections: Array.isArray(r.homeSections) && r.homeSections.length ? r.homeSections : DEFAULT_MODULE_CONFIG.homeSections,
    homeEntries: Array.isArray(r.homeEntries) && r.homeEntries.length ? r.homeEntries : DEFAULT_MODULE_CONFIG.homeEntries,
    controls: Object.assign({}, DEFAULT_MODULE_CONFIG.controls, r.controls || {}),
    defaultTheme: r.defaultTheme || DEFAULT_MODULE_CONFIG.defaultTheme,
    dishImageDesaturate: Boolean(r.dishImageDesaturate),
  };
}

function mergeDictionaries(remote) {
  const r = remote || {};
  return {
    dietaryTags: Array.isArray(r.dietaryTags) ? r.dietaryTags : DEFAULT_DICTIONARIES.dietaryTags,
    spicyLevels: Array.isArray(r.spicyLevels) ? r.spicyLevels : DEFAULT_DICTIONARIES.spicyLevels,
    dishTags: Array.isArray(r.dishTags) ? r.dishTags : DEFAULT_DICTIONARIES.dishTags,
    etaOptions: Array.isArray(r.etaOptions) ? r.etaOptions : DEFAULT_DICTIONARIES.etaOptions,
    kitchenStages: Array.isArray(r.kitchenStages) && r.kitchenStages.length ? r.kitchenStages : DEFAULT_DICTIONARIES.kitchenStages,
  };
}

module.exports = {
  DEFAULT_UI_COPY,
  DEFAULT_MODULE_CONFIG,
  DEFAULT_DICTIONARIES,
  mergeCopy,
  mergeModules,
  mergeDictionaries,
};
