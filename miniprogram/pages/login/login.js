/**
 * 微信一键快速登录页（登录流程第一步）
 * 用户先点击微信快速登录绑定当前微信号（唯一键 openid）：
 * - 已完成实名绑定的老用户直接进入聚会首页；
 * - 首次登录的新微信号自动跳转至真实姓名绑定页（pages/register/register）。
 */
const { syncNativeChrome } = require('../../utils/theme');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    uiCopy: {},
    hasPendingInvite: false,
    loggingIn: false,
  },

  onShow() {
    const app = getApp();
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    this.setData({
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy || {},
      hasPendingInvite: Boolean(app.globalData.pendingInvite && app.globalData.pendingInvite.gatheringId),
    });
  },

  /** 点击「微信一键快速登录」发起 wx.login 绑定微信号 */
  async onWxLogin() {
    if (this.data.loggingIn) return;
    const app = getApp();
    this.setData({ loggingIn: true });
    try {
      const user = await app.wxQuickLogin();
      if (!user || !user.isRegistered) {
        wx.redirectTo({ url: '/pages/register/register' });
        return;
      }
      wx.switchTab({ url: '/pages/home/home' });
    } catch (e) {
      // request / wxQuickLogin 已弹出错误提示
    } finally {
      this.setData({ loggingIn: false });
    }
  },
});
