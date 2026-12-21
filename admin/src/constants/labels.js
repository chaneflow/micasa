/**
 * 管理后台共享枚举文案与页面控件元数据
 * 统一供工作台、聚会场次、系统配置等视图复用，避免多处硬编码重复定义。
 */

/** 聚会场次状态中文映射 */
export const GATHERING_STATUS_LABELS = {
  draft: '草稿',
  active: '开放点菜中',
  locked: '已锁菜备料',
  archived: '已归档',
};

/** 赴约三态中文映射 */
export const RSVP_STATUS_LABELS = {
  going: '欣然赴约',
  maybe: '还在确认',
  declined: '这次来不了',
};

/** 场次级覆盖三态下拉选项 */
export const TRI_STATE_OPTIONS = [
  { label: '沿用全局', value: 'inherit' },
  { label: '强制开启', value: 'on' },
  { label: '强制关闭', value: 'off' },
];

/** 小程序 15 项页面级细粒度控件元数据（配置中枢与场次覆盖共用） */
export const PAGE_CONTROL_DEFS = [
  { key: 'hostToolbarEnabled', label: '小程序主人快捷工具条', desc: '首页顶部对主人身份展示切场次/建局/转发工具条' },
  { key: 'menuShowHotCategory', label: '点菜页「大家已点」聚合分类', desc: '左侧栏顶部展示本场已有朋友点选的菜品汇总' },
  { key: 'dishShowTotalCount', label: '菜品卡「累计 N 场」口碑标签', desc: '展示菜品历史永久登场聚会场次数' },
  { key: 'dishShowCurrentCount', label: '菜品卡「本场热度」标签', desc: '展示本场 N 人想吃 / 共 M 份' },
  { key: 'dishShowTags', label: '菜品卡口味与自定义标签', desc: '展示辣度/冷热与自定义推荐标签' },
  { key: 'activityShowRsvpSwitch', label: '活动页「三态赴约切换」', desc: '允许切换欣然赴约 / 还在确认 / 这次来不了' },
  { key: 'activityShowPresets', label: '活动页「预设活动多选」', desc: '双列展示后台维护的饭后预设活动' },
  { key: 'activityShowPartySize', label: '活动页「同行人数步进器」', desc: '允许选择 1-10 位同行人数' },
  { key: 'activityShowEta', label: '活动页「预计到达时间」', desc: '展示快捷芯片与具体时间选择' },
  { key: 'activityShowDietary', label: '活动页「本场忌口确认」', desc: '自动带出常用忌口并支持本场临时微调' },
  { key: 'activityShowCustom', label: '活动页「自由定制栏」', desc: '多行输入框收集片单、BGM 或特别愿望' },
  { key: 'wallShowDishBars', label: '菜单墙「菜品热度细横条」', desc: '按人气降序展示全员菜品对比条' },
  { key: 'wallShowInactiveFold', label: '菜单墙「待定/缺席折叠区」', desc: '底部轻量折叠展示无法到场好友留言' },
  { key: 'profileShowThemeSwitch', label: '我的页「夜宴主题切换开关」', desc: '允许来客自主在日间与夜宴深色间切换' },
  { key: 'profileShowHistory', label: '我的页「往期做客记录」', desc: '展示本人参与过的历史归档场次' },
  { key: 'requireInviteForNewUser', label: '仅受邀新客可登记（私密门禁）', desc: '开启后未入库新微信号须凭邀请卡片或场次口令方可登记入库' },
  { key: 'profileAllowEditName', label: '允许客人登记后自行改名', desc: '关闭后已登记客人仅可在后台由主人改名，防止反复改名冒充他人' },
  { key: 'homeShowSchedule', label: '首页「近期聚会排期」列表', desc: '展示所有开放/锁单场次排期，未授权私密场次仅显示日期时间并需输入邀请码解锁' },
  { key: 'homeShowDropIn', label: '首页「临时起意想来做客」申请入口', desc: '允许客人主动提交临时来访时间与留言，提交后推送通知由主人审批' },
];
