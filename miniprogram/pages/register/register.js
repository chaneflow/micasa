/**
 * 首次来客实名登记页（「怎么称呼你」）
 * 拦截未登记新客完成真实姓名与可选常用忌口录入；支持强邀请制门禁校验（自动携带卡片 inviteToken 或手输口令），
 * 登记成功后自动换发正式 JWT 并回跳目标聚会首页。
 */
const { request, setToken, getToken } = require('../../utils/request');
const { syncNativeChrome } = require('../../utils/theme');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    uiCopy: {},
    dietaryOptions: [],
    wxTag: '',
    realName: '',
    selectedTags: [],
    selectedTagMap: {},
    dietaryNote: '',
    requireInviteGate: false,
    hasPendingInviteToken: false,
    inviteCode: '',
    focused: false,
    submitting: false,
  },

  onShow() {
    // 未完成第一步微信快速登录时，禁止直接进入实名绑定页
    if (!getToken()) {
      wx.reLaunch({ url: '/pages/login/login' });
      return;
    }
    const app = getApp();
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    const controls = (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {};
    const pending = app.globalData.pendingInvite;
    const hasPendingInviteToken = Boolean(pending && pending.gatheringId && pending.inviteToken);
    const wxTag = (app.globalData.user && app.globalData.user.wxTag) || '';

    this.setData({
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy,
      dietaryOptions: (app.globalData.dictionaries && app.globalData.dictionaries.dietaryTags) || [],
      wxTag,
      requireInviteGate: Boolean(controls.requireInviteForNewUser),
      hasPendingInviteToken,
    });
  },

  /** 返回微信快速登录页重新授权 */
  onBackToLogin() {
    getApp().logout();
  },

  onNameInput(e) {
    if (e && e.detail && typeof e.detail.value === 'string') {
      this.setData({ realName: e.detail.value });
    }
  },

  onNameFocus() {
    this.setData({ focused: true });
  },

  onNameBlur(e) {
    const patch = { focused: false };
    if (e && e.detail && typeof e.detail.value === 'string') {
      patch.realName = e.detail.value;
    }
    this.setData(patch);
  },

  onNoteInput(e) {
    this.setData({ dietaryNote: e.detail.value });
  },

  onInviteCodeInput(e) {
    this.setData({ inviteCode: e.detail.value });
  },

  toggleTag(e) {
    const tag = e.currentTarget.dataset.tag;
    const map = Object.assign({}, this.data.selectedTagMap);
    if (map[tag]) {
      delete map[tag];
    } else {
      map[tag] = true;
    }
    this.setData({
      selectedTagMap: map,
      selectedTags: Object.keys(map),
    });
  },

  async onSubmit(e) {
    const rawFormName =
      e && e.detail && e.detail.value && typeof e.detail.value.realName === 'string'
        ? e.detail.value.realName
        : this.data.realName;
    const realName = (rawFormName || '').trim();
    if (realName !== this.data.realName) {
      this.setData({ realName });
    }
    if (realName.length < 2 || realName.length > 20) {
      wx.showToast({ title: '请输入 2 至 20 字的真实姓名或称呼', icon: 'none' });
      return;
    }

    const app = getApp();
    const pending = app.globalData.pendingInvite;
    const manualCode = (this.data.inviteCode || '').trim();

    if (this.data.requireInviteGate && !this.data.hasPendingInviteToken && !manualCode) {
      wx.showToast({ title: '请先输入主人告知的聚会口令', icon: 'none' });
      return;
    }

    const payload = {
      realName,
      dietaryTags: this.data.selectedTags,
      dietaryNote: (this.data.dietaryNote || '').trim(),
    };
    if (pending && pending.gatheringId) {
      payload.gatheringId = pending.gatheringId;
    }
    if (pending && pending.inviteToken) {
      payload.inviteToken = pending.inviteToken;
    }
    if (manualCode) {
      payload.inviteCode = manualCode;
    }

    this.setData({ submitting: true });
    try {
      const res = await request({
        url: '/api/mini/profile',
        method: 'PUT',
        data: payload,
      });
      // 延迟建档成功后换发正式来客 JWT
      if (res && res.token) {
        setToken(res.token);
      }
      app.globalData.user = res;
      wx.switchTab({ url: '/pages/home/home' });
    } catch (e) {
      // request 已弹窗提示错误
    } finally {
      this.setData({ submitting: false });
    }
  },
});
