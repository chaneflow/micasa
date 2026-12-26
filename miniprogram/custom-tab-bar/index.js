/**
 * 3 项悬浮毛玻璃自定义底部导航栏（首页 / 今晚的餐桌 / 我的）
 * 文案动态读取 uiCopy，配色随胶片色系与夜宴模式实时同步。
 */
Component({
  data: {
    selected: 0,
    isNight: false,
    palette: 'fuji',
    hidden: false,
    list: [
      { pagePath: '/pages/home/home', key: 'home', text: '首页' },
      { pagePath: '/pages/wall/wall', key: 'wall', text: '今晚的餐桌' },
      { pagePath: '/pages/profile/profile', key: 'profile', text: '我的' },
    ],
  },

  methods: {
    syncState(selectedIndex) {
      const app = getApp();
      const copy = (app && app.globalData && app.globalData.uiCopy) || {};
      const isNight = Boolean(app && app.globalData && app.globalData.isNight);
      const palette = (app && app.globalData && app.globalData.palette) || 'fuji';
      const nextList = [
        { pagePath: '/pages/home/home', key: 'home', text: copy.tabHome || '首页' },
        { pagePath: '/pages/wall/wall', key: 'wall', text: copy.tabWall || '今晚的餐桌' },
        { pagePath: '/pages/profile/profile', key: 'profile', text: copy.tabProfile || '我的' },
      ];
      const patch = { isNight, palette, list: nextList };
      if (typeof selectedIndex === 'number') {
        patch.selected = selectedIndex;
      }
      this.setData(patch);
    },

    /** 抽屉打开时临时隐藏 TabBar，避免原生最高层级遮挡抽屉底部提交按钮 */
    setHidden(hidden) {
      const next = Boolean(hidden);
      if (this.data.hidden !== next) {
        this.setData({ hidden: next });
      }
    },

    switchTab(e) {
      const idx = Number(e.currentTarget.dataset.index);
      const item = this.data.list[idx];
      if (!item) return;
      this.setData({ selected: idx });
      wx.switchTab({ url: item.pagePath });
    },
  },
});
