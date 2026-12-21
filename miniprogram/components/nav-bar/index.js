/**
 * 自定义顶部导航栏组件
 * 依据 wx.getMenuButtonBoundingClientRect() 自动避让微信右上角胶囊，滚动超过阈值渐变底色。
 */
Component({
  options: {
    styleIsolation: 'apply-shared',
  },
  properties: {
    title: { type: String, value: '' },
    overline: { type: String, value: '' },
    showBack: { type: Boolean, value: false },
    scrolled: { type: Boolean, value: false },
  },

  data: {
    statusBarHeight: 20,
    navHeight: 44,
    totalHeight: 64,
    capsuleRightGap: 96,
  },

  lifetimes: {
    attached() {
      const app = getApp();
      if (app && app.globalData && app.globalData.navMetrics) {
        this.setData(app.globalData.navMetrics);
      }
    },
  },

  methods: {
    onBack() {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack();
      } else {
        wx.switchTab({ url: '/pages/home/home' });
      }
    },
  },
});
