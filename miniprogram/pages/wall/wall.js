/**
 * 今晚的餐桌（同场全员菜单墙）
 * 展示全员赴约人数与菜品数、菜品热度细横条、嘉宾心愿卡片流（本人置顶）及待定/缺席折叠区；
 * 支持原生下拉刷新与前台 20s 轮询（onHide/onUnload 自动清理）。
 */
const { request } = require('../../utils/request');
const { syncNativeChrome } = require('../../utils/theme');
const { formatClock } = require('../../utils/date');
const { formatDishItemsSummary, syncPageTabBar } = require('../../utils/format');

Page({
  data: {
    isNight: false,
    palette: 'fuji',
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    scrolled: false,
    loading: true,
    loadError: false,
    noGatheringReason: '',
    hasContent: false,
    hasMyOrder: false,
    isLocked: false,
    gathering: null,
    uiCopy: {},
    controls: {},
    summary: {
      goingPeopleTotal: 0,
      dishCount: 0,
      maybeCount: 0,
      declinedCount: 0,
      syncedClock: '',
    },
    dishBars: [],
    goingCards: [],
    inactiveCards: [],
    inactiveExpanded: false,
  },

  _pollTimer: null,
  _isFetching: false,
  _lastDigest: '',

  onShow() {
    const app = getApp();
    syncNativeChrome(app.globalData.isNight, app.globalData.palette);
    this.setData({
      isNight: app.globalData.isNight,
      palette: app.globalData.palette,
      themeClass: app.globalData.themeClass,
      pageBgColor: app.globalData.pageBgColor,
      uiCopy: app.globalData.uiCopy,
      controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
    });
    syncPageTabBar(this, 1);
    this.loadWall(false);
    this.startPolling();
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
  },

  onPageScroll(e) {
    const scrolled = e.scrollTop > 20;
    if (scrolled !== this.data.scrolled) {
      this.setData({ scrolled });
    }
  },

  onPullDownRefresh() {
    this.loadWall(false).finally(() => wx.stopPullDownRefresh());
  },

  startPolling() {
    this.stopPolling();
    this._pollTimer = setInterval(() => {
      this.loadWall(true);
    }, 20000);
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  /** 弱网加载失败时手动重试 */
  onRetryLoad() {
    this.setData({ loading: true, loadError: false });
    this._lastDigest = '';
    this.loadWall(false);
  },

  /** 重置为无开放聚会 / 未解锁空态，避免残留上一场数据 */
  applyNoGatheringState(reason) {
    const app = getApp();
    this._lastDigest = '';
    this.setData({
      loading: false,
      loadError: false,
      noGatheringReason: reason || 'empty',
      gathering: null,
      hasContent: false,
      hasMyOrder: false,
      isLocked: false,
      summary: {
        goingPeopleTotal: 0,
        dishCount: 0,
        maybeCount: 0,
        declinedCount: 0,
        syncedClock: '',
      },
      dishBars: [],
      goingCards: [],
      inactiveCards: [],
      uiCopy: app.globalData.uiCopy,
      controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
    });
  },

  async loadWall(silent) {
    if (this._isFetching) return;
    this._isFetching = true;

    const app = getApp();
    try {
      const user = await app.ensureLogin();
      if (!user) {
        this.stopPolling();
        wx.reLaunch({ url: '/pages/login/login' });
        return;
      }
      if (!user.isRegistered) {
        wx.redirectTo({ url: '/pages/register/register' });
        return;
      }

      let gid = app.globalData.activeGatheringId;
      let noGatheringReason = 'empty';
      if (!gid || !app._remoteConfigSynced) {
        const home = await request({
          url: gid ? `/api/mini/home?gatheringId=${gid}` : '/api/mini/home',
          silent,
        });
        if (home) {
          app.syncRemoteConfig({
            uiCopy: home.uiCopy,
            moduleConfig: home.moduleConfig,
            dictionaries: home.dictionaries,
          });
          syncPageTabBar(this, 1);
          const isOpenHomeGathering =
            home.gathering &&
            !home.requiresInviteCode &&
            (home.gathering.status === 'active' || home.gathering.status === 'locked');
          if (isOpenHomeGathering) {
            gid = home.gathering.id;
            app.globalData.activeGatheringId = gid;
            app.globalData.activeGathering = home.gathering;
          } else {
            gid = null;
            app.globalData.activeGatheringId = null;
            app.globalData.activeGathering = null;
            if (home.requiresInviteCode && home.gathering) {
              noGatheringReason = 'private';
            }
          }
        }
      }

      if (!gid) {
        this.applyNoGatheringState(noGatheringReason);
        return;
      }

      const data = await request({ url: `/api/mini/gatherings/${gid}/wall`, silent, useEtag: true });
      if (
        !data.gathering ||
        (data.gathering.status !== 'active' && data.gathering.status !== 'locked')
      ) {
        app.globalData.activeGatheringId = null;
        app.globalData.activeGathering = null;
        this.applyNoGatheringState('empty');
        return;
      }

      const syncedClock = formatClock(data.summary.syncedAt);
      // 去掉变动的时间戳后比对内容指纹，数据无变更时仅局部刷新时钟，避免整页重绘
      const digest = JSON.stringify({
        gathering: data.gathering,
        dishBars: data.dishBars,
        goingCards: data.goingCards,
        maybeCards: data.maybeCards,
        declinedCards: data.declinedCards,
      });
      if (silent && digest === this._lastDigest && !this.data.loading) {
        if (syncedClock && syncedClock !== this.data.summary.syncedClock) {
          this.setData({ 'summary.syncedClock': syncedClock });
        }
        return;
      }
      this._lastDigest = digest;

      const formatCard = (c) =>
        Object.assign({}, c, {
          dishText: formatDishItemsSummary(c.items),
          activityText: (c.activityTitles || []).join('、'),
          allDietary: (c.dietaryTags || []).concat(c.dietaryNote ? [c.dietaryNote] : []),
        });

      const goingCards = (data.goingCards || []).map(formatCard);
      const maybeCards = (data.maybeCards || []).map(formatCard);
      const declinedCards = (data.declinedCards || []).map(formatCard);
      const inactiveCards = maybeCards.concat(declinedCards);
      const dishBars = data.dishBars || [];

      const hasContent = goingCards.length > 0 || inactiveCards.length > 0 || dishBars.length > 0;
      const hasMyOrder =
        goingCards.some((c) => c.isMe) || inactiveCards.some((c) => c.isMe);
      const isLocked = Boolean(data.gathering && data.gathering.status === 'locked');

      this.setData({
        loading: false,
        loadError: false,
        noGatheringReason: '',
        hasContent,
        hasMyOrder,
        isLocked,
        gathering: data.gathering,
        uiCopy: app.globalData.uiCopy,
        controls: (app.globalData.moduleConfig && app.globalData.moduleConfig.controls) || {},
        summary: {
          goingPeopleTotal: data.summary.goingPeopleTotal || 0,
          dishCount: data.summary.dishCount || 0,
          maybeCount: data.summary.maybeCount || 0,
          declinedCount: data.summary.declinedCount || 0,
          syncedClock,
        },
        dishBars,
        goingCards,
        inactiveCards,
      });
    } catch (e) {
      console.error('[wall] loadWall failed:', e);
      if (e && (e.statusCode === 404 || e.statusCode === 403 || e.code === 4040 || e.code === 4031)) {
        app.globalData.activeGatheringId = null;
        app.globalData.activeGathering = null;
        this.applyNoGatheringState(
          e.statusCode === 403 || e.code === 4031 ? 'private' : 'empty'
        );
        return;
      }
      this.setData({
        loading: false,
        loadError: !silent && !this.data.gathering,
      });
    } finally {
      this._isFetching = false;
    }
  },

  toggleInactive() {
    this.setData({ inactiveExpanded: !this.data.inactiveExpanded });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  goEditMyOrder() {
    const g = this.data.gathering;
    if (!g || (g.status !== 'active' && g.status !== 'locked')) {
      wx.showToast({ title: '当前没有进行中的聚会，暂时无法点餐', icon: 'none' });
      return;
    }
    if (this.data.isLocked && !this.data.hasMyOrder) {
      wx.navigateTo({ url: `/pages/activity/activity?gatheringId=${g.id}` });
      return;
    }
    wx.navigateTo({ url: `/pages/menu/menu?gatheringId=${g.id}` });
  },
});
