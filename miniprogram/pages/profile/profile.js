/**
 * 「我的」个人中心与历史做客记录页
 * 承载个人实名与常用忌口编辑、本场安排与取消赴约、日/夜宴/跟随系统主题切换、
 * 往期归档场次只读浏览及主人身份密码绑定入口。
 */
const { request, setToken } = require('../../utils/request');
const { FILM_PALETTES, syncNativeChrome, getAccentColor, getDangerColor } = require('../../utils/theme');
const { syncPageTabBar, setPageTabBarHidden } = require('../../utils/format');

Page({
  data: {
    isNight: false,
    themeMode: 'light',
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    filmPalettes: FILM_PALETTES,
    user: null,
    gathering: null,
    myOrder: null,
    hasActiveOrder: false,
    cancelledNotice: false,
    history: [],
    uiCopy: {},
    controls: {},
    dietaryOptions: [],

    // 编辑个人资料抽屉
    showEditSheet: false,
    editName: '',
    editTagMap: {},
    editNote: '',
    savingProfile: false,

    // 主人身份绑定抽屉
    showHostSheet: false,
    hostPassword: '',
    bindingHost: false,
  },

  onShow() {
    const app = getApp();
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    this.setData({
      isNight: app.globalData.isNight,
      themeMode: app.globalData.themeMode,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy,
      controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
      dietaryOptions: (app.globalData.dictionaries && app.globalData.dictionaries.dietaryTags) || [],
    });
    syncPageTabBar(this, 2);
    setPageTabBarHidden(this, false);
    this.loadProfileData();
  },

  onHide() {
    setPageTabBarHidden(this, false);
  },

  async loadProfileData() {
    const app = getApp();
    try {
      const user = await app.ensureLogin();
      if (!user) {
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      if (!user.isRegistered) {
        wx.redirectTo({ url: '/pages/register/register' });
        return;
      }

      const [profile, history] = await Promise.all([
        request({ url: '/api/mini/profile' }),
        request({ url: '/api/mini/orders/history' }),
      ]);
      app.globalData.user = profile;

      let gathering = app.globalData.activeGathering;
      let gid = app.globalData.activeGatheringId;
      if (!gathering || !gid || !app._remoteConfigSynced) {
        try {
          const home = await request({
            url: gid ? `/api/mini/home?gatheringId=${gid}` : '/api/mini/home',
            silent: true,
          });
          if (home) {
            app.syncRemoteConfig({
              uiCopy: home.uiCopy,
              moduleConfig: home.moduleConfig,
              dictionaries: home.dictionaries,
            });
            syncPageTabBar(this, 2);
            if (
              home.gathering &&
              !home.requiresInviteCode &&
              (home.gathering.status === 'active' || home.gathering.status === 'locked')
            ) {
              gathering = home.gathering;
              gid = home.gathering.id;
              app.globalData.activeGathering = gathering;
              app.globalData.activeGatheringId = gid;
            } else {
              gathering = null;
              gid = null;
              app.globalData.activeGathering = null;
              app.globalData.activeGatheringId = null;
            }
          }
        } catch (e) {}
      }

      let myOrder = null;
      if (gid) {
        try {
          myOrder = await request({
            url: `/api/mini/gatherings/${gid}/order`,
            silent: true,
          });
        } catch (e) {}
      }

      const hasActiveOrder = Boolean(myOrder && myOrder.status === 'active');

      this.setData({
        user: profile,
        gathering: gathering || null,
        myOrder: hasActiveOrder ? myOrder : null,
        hasActiveOrder,
        cancelledNotice: hasActiveOrder ? false : this.data.cancelledNotice,
        history: (history || []).map((h) =>
          Object.assign({}, h, {
            dishSummary: (h.items || []).map((i) => i.dishName).join('、'),
          })
        ),
        uiCopy: app.globalData.uiCopy,
        controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
        dietaryOptions: (app.globalData.dictionaries && app.globalData.dictionaries.dietaryTags) || [],
      });
    } catch (e) {
      console.error('[profile] loadProfileData failed:', e);
    }
  },

  selectThemeMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!mode) return;
    const app = getApp();
    const isNight = app.applyTheme(mode, true);
    this.setData({
      themeMode: mode,
      isNight,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
    });
    syncPageTabBar(this, 2);
    const tips = {
      light: '已切换为日间相纸模式',
      night: '已切换为夜宴深色模式',
      system: `已设为跟随系统（当前${isNight ? '深色' : '日间'}）`,
    };
    wx.showToast({ title: tips[mode] || '主题已切换', icon: 'none', duration: 1500 });
  },

  selectPalette(e) {
    const key = e.currentTarget.dataset.palette;
    if (!key) return;
    const app = getApp();
    const next = app.applyPalette(key, true);
    this.setData({
      palette: next,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
    });
    syncPageTabBar(this, 2);
    const matched = FILM_PALETTES.find((p) => p.key === next);
    wx.showToast({ title: `已切换：${matched ? matched.label : next}`, icon: 'none', duration: 1500 });
  },

  goEditOrder() {
    const g = this.data.gathering;
    if (!g) return;
    if (g.status === 'locked' && !this.data.hasActiveOrder) {
      wx.navigateTo({ url: `/pages/activity/activity?gatheringId=${g.id}` });
      return;
    }
    wx.navigateTo({ url: `/pages/menu/menu?gatheringId=${g.id}` });
  },

  confirmCancelOrder() {
    const g = this.data.gathering;
    if (!g || !this.data.hasActiveOrder) return;
    wx.showModal({
      title: '取消本次赴约',
      content: '确定取消本场聚会的赴约与点菜记录吗？取消后仍可随时重新提交。',
      confirmText: '确认取消',
      confirmColor: getDangerColor(this.data.isNight, this.data.palette),
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await request({
            url: `/api/mini/gatherings/${g.id}/order`,
            method: 'DELETE',
          });
          const app = getApp();
          app.globalData.draftOrder = null;
          this.setData({
            myOrder: null,
            hasActiveOrder: false,
            cancelledNotice: true,
          });
          wx.showToast({ title: '已取消本次赴约', icon: 'none' });
        } catch (e) {
          // request 已提示错误，同时重拉同步真实状态
          this.loadProfileData();
        }
      },
    });
  },

  openEditSheet() {
    const u = this.data.user || {};
    const tagMap = {};
    (u.dietaryTags || []).forEach((t) => {
      tagMap[t] = true;
    });
    setPageTabBarHidden(this, true);
    this.setData({
      showEditSheet: true,
      editName: u.realName || '',
      editTagMap: tagMap,
      editNote: u.dietaryNote || '',
    });
  },

  closeEditSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showEditSheet: false });
  },

  onEditNameInput(e) {
    if (e && e.detail && typeof e.detail.value === 'string') {
      this.setData({ editName: e.detail.value });
    }
  },

  onEditNameBlur(e) {
    if (e && e.detail && typeof e.detail.value === 'string') {
      this.setData({ editName: e.detail.value });
    }
  },

  onEditNoteInput(e) {
    this.setData({ editNote: e.detail.value });
  },

  toggleEditTag(e) {
    const tag = e.currentTarget.dataset.tag;
    const map = Object.assign({}, this.data.editTagMap);
    if (map[tag]) {
      delete map[tag];
    } else {
      map[tag] = true;
    }
    this.setData({ editTagMap: map });
  },

  async saveProfile(e) {
    const rawFormName =
      e && e.detail && e.detail.value && typeof e.detail.value.editName === 'string'
        ? e.detail.value.editName
        : this.data.editName;
    const realName = (rawFormName || '').trim();
    if (realName !== this.data.editName) {
      this.setData({ editName: realName });
    }
    if (realName.length < 2 || realName.length > 20) {
      wx.showToast({ title: '称呼需为 2 至 20 个字', icon: 'none' });
      return;
    }
    this.setData({ savingProfile: true });
    try {
      const updated = await request({
        url: '/api/mini/profile',
        method: 'PUT',
        data: {
          realName,
          dietaryTags: Object.keys(this.data.editTagMap),
          dietaryNote: (this.data.editNote || '').trim(),
        },
      });
      const app = getApp();
      app.globalData.user = updated;
      setPageTabBarHidden(this, false);
      this.setData({ user: updated, showEditSheet: false });
      wx.showToast({ title: '个人资料已更新', icon: 'none' });
    } finally {
      this.setData({ savingProfile: false });
    }
  },

  openHostSheet() {
    setPageTabBarHidden(this, true);
    this.setData({ showHostSheet: true, hostPassword: '' });
  },

  closeHostSheet() {
    setPageTabBarHidden(this, false);
    this.setData({ showHostSheet: false });
  },

  onHostPwdInput(e) {
    this.setData({ hostPassword: e.detail.value });
  },

  async submitHostBind() {
    if (!this.data.hostPassword.trim()) {
      wx.showToast({ title: '请输入管理员密码', icon: 'none' });
      return;
    }
    this.setData({ bindingHost: true });
    try {
      const updated = await request({
        url: '/api/mini/host/bind',
        method: 'POST',
        data: { adminPassword: this.data.hostPassword },
      });
      if (updated && updated.token) {
        setToken(updated.token);
      }
      const app = getApp();
      app.globalData.user = updated;
      setPageTabBarHidden(this, false);
      this.setData({ user: updated, showHostSheet: false });
      wx.showToast({ title: '已绑定为主人身份', icon: 'none' });
    } finally {
      this.setData({ bindingHost: false });
    }
  },

  /** 退出当前微信登录态，返回微信快速登录页 */
  confirmLogout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后需重新点击微信快速登录进入，你的历史聚会与个人资料不会丢失。',
      confirmColor: getAccentColor(this.data.isNight, this.data.palette),
      success: (res) => {
        if (!res.confirm) return;
        getApp().logout();
      },
    });
  },
});
