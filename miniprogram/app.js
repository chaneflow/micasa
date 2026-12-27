/**
 * 微信小程序全局应用入口
 * 负责启动邀请参数（pendingInvite）捕获、显式微信快速登录与冷启动会话恢复、
 * Instrument Serif 字体加载、6 套胶片色系 × 日/夜宴主题管理与全站动态配置同步。
 */
const { API_BASE_URL } = require('./utils/config');
const { request, setToken, getToken } = require('./utils/request');
const { mergeCopy, mergeModules, mergeDictionaries, DEFAULT_UI_COPY, DEFAULT_MODULE_CONFIG, DEFAULT_DICTIONARIES } = require('./utils/defaults');
const {
  getStoredThemeMode,
  setStoredThemeMode,
  getStoredPalette,
  setStoredPalette,
  normalizePalette,
  resolveIsNight,
  getPageBgColor,
  getAccentColor,
  buildThemeClass,
  syncNativeChrome,
} = require('./utils/theme');

const DEV_MOCK_OPENID_KEY = 'micasa_dev_mock_openid';

/**
 * 为本地 DEV_MOCK_WX 联调生成并持久化单设备稳定模拟标识；
 * 生产环境（DEV_MOCK_WX=false）服务端会自动忽略此字段，仅使用微信官方 jscode2session 返回的真实 openid。
 */
function getOrCreateDevMockOpenid() {
  let id = wx.getStorageSync(DEV_MOCK_OPENID_KEY) || '';
  if (!id) {
    id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    wx.setStorageSync(DEV_MOCK_OPENID_KEY, id);
  }
  return id;
}

/** 解析分享卡片路径参数或小程序码 scene（格式 g=<id>&t=<token>） */
function parseInviteOptions(options) {
  const query = (options && options.query) || {};
  let gatheringId = query.gatheringId ? Number(query.gatheringId) : null;
  let inviteToken = query.inviteToken ? String(query.inviteToken) : '';

  if (query.scene) {
    try {
      const decoded = decodeURIComponent(query.scene);
      decoded.split('&').forEach((pair) => {
        const parts = pair.split('=');
        if (parts[0] === 'g' && parts[1]) gatheringId = Number(parts[1]);
        if (parts[0] === 't' && parts[1]) inviteToken = parts[1];
      });
    } catch (e) {}
  }

  if (gatheringId && Number.isInteger(gatheringId) && gatheringId > 0) {
    return { gatheringId, inviteToken };
  }
  return null;
}

App({
  globalData: {
    user: null,
    uiCopy: DEFAULT_UI_COPY,
    moduleConfig: DEFAULT_MODULE_CONFIG,
    dictionaries: DEFAULT_DICTIONARIES,
    pendingInvite: null,
    activeGatheringId: null,
    activeGathering: null,
    draftOrder: null,
    themeMode: 'light',
    palette: 'fuji',
    isNight: false,
    themeClass: 'palette-fuji',
    pageBgColor: '#F9F7F2',
    navMetrics: {
      statusBarHeight: 20,
      navHeight: 44,
      totalHeight: 64,
      capsuleRightGap: 96,
    },
  },

  _loginPromise: null,
  _remoteConfigSynced: false,

  onLaunch(options) {
    this.initNavMetrics();
    this.captureInvite(options);
    this.initTheme(getStoredThemeMode() || 'light', getStoredPalette());
    this.loadEditorialFont();

    if (wx.onThemeChange) {
      wx.onThemeChange((res) => {
        if (this.globalData.themeMode === 'system') {
          const isNight = res && res.theme === 'dark';
          this.globalData.isNight = isNight;
          this.globalData.themeClass = buildThemeClass(isNight, this.globalData.palette);
          this.globalData.pageBgColor = getPageBgColor(isNight, this.globalData.palette);
          syncNativeChrome(isNight, this.globalData.palette);
          this.broadcastTheme(isNight, 'system', this.globalData.palette);
        }
      });
    }
  },

  broadcastTheme(isNight, themeMode, palette) {
    const p = normalizePalette(palette || this.globalData.palette);
    const themeClass = buildThemeClass(isNight, p);
    const pageBgColor = getPageBgColor(isNight, p);
    const accentColor = getAccentColor(isNight, p);
    const pages = getCurrentPages ? getCurrentPages() : [];
    pages.forEach((pg) => {
      if (pg && typeof pg.setData === 'function') {
        const patch = { isNight, palette: p, themeClass, pageBgColor };
        if (pg.data && Object.prototype.hasOwnProperty.call(pg.data, 'themeMode')) {
          patch.themeMode = themeMode;
        }
        if (pg.data && Object.prototype.hasOwnProperty.call(pg.data, 'accentColor')) {
          patch.accentColor = accentColor;
        }
        pg.setData(patch);
      }
      if (pg && typeof pg.getTabBar === 'function' && pg.getTabBar()) {
        pg.getTabBar().syncState();
      }
    });
  },

  onShow(options) {
    this.captureInvite(options);
  },

  initNavMetrics() {
    try {
      const winInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const menuBtn = wx.getMenuButtonBoundingClientRect();
      const statusBarHeight = winInfo.statusBarHeight || 20;
      const navHeight = (menuBtn.top - statusBarHeight) * 2 + menuBtn.height;
      this.globalData.navMetrics = {
        statusBarHeight,
        navHeight: navHeight > 32 ? navHeight : 44,
        totalHeight: statusBarHeight + (navHeight > 32 ? navHeight : 44),
        capsuleRightGap: winInfo.windowWidth - menuBtn.left + 12,
      };
    } catch (e) {}
  },

  captureInvite(options) {
    const inv = parseInviteOptions(options);
    if (inv) {
      this.globalData.pendingInvite = inv;
      this.globalData.activeGatheringId = inv.gatheringId;
    }
  },

  loadEditorialFont() {
    wx.loadFontFace({
      global: true,
      family: 'MiSerif',
      source: `url("${API_BASE_URL}/fonts/instrument-serif.woff2")`,
      fail() {
        // 回落 Georgia, serif
      },
    });
  },

  initTheme(mode, palette) {
    this.globalData.themeMode = mode || 'light';
    this.globalData.palette = normalizePalette(palette || getStoredPalette());
    const isNight = resolveIsNight(this.globalData.themeMode);
    this.globalData.isNight = isNight;
    this.globalData.themeClass = buildThemeClass(isNight, this.globalData.palette);
    this.globalData.pageBgColor = getPageBgColor(isNight, this.globalData.palette);
    syncNativeChrome(isNight, this.globalData.palette);
  },

  applyTheme(mode, persist) {
    this.globalData.themeMode = mode;
    if (persist) {
      setStoredThemeMode(mode);
    }
    const isNight = resolveIsNight(mode);
    this.globalData.isNight = isNight;
    this.globalData.themeClass = buildThemeClass(isNight, this.globalData.palette);
    this.globalData.pageBgColor = getPageBgColor(isNight, this.globalData.palette);
    syncNativeChrome(isNight, this.globalData.palette);
    this.broadcastTheme(isNight, mode, this.globalData.palette);
    return isNight;
  },

  applyPalette(palette, persist) {
    const p = normalizePalette(palette);
    this.globalData.palette = p;
    if (persist) {
      setStoredPalette(p);
    }
    const isNight = this.globalData.isNight;
    this.globalData.themeClass = buildThemeClass(isNight, p);
    this.globalData.pageBgColor = getPageBgColor(isNight, p);
    syncNativeChrome(isNight, p);
    this.broadcastTheme(isNight, this.globalData.themeMode, p);
    return p;
  },

  syncRemoteConfig({ uiCopy, moduleConfig, dictionaries }) {
    this._remoteConfigSynced = true;
    if (uiCopy) this.globalData.uiCopy = mergeCopy(uiCopy);
    if (moduleConfig) {
      this.globalData.moduleConfig = mergeModules(moduleConfig);
      if (!getStoredThemeMode() && this.globalData.moduleConfig.defaultTheme) {
        this.applyTheme(this.globalData.moduleConfig.defaultTheme, false);
      }
    }
    if (dictionaries) this.globalData.dictionaries = mergeDictionaries(dictionaries);
  },

  /** 显式微信一键快速登录（由 pages/login/login 触发，绑定当前微信唯一 openid） */
  wxQuickLogin() {
    if (this._loginPromise) {
      return this._loginPromise;
    }

    this._loginPromise = new Promise((resolve, reject) => {
      wx.login({
        success: (loginRes) => {
          if (!loginRes.code) {
            this._loginPromise = null;
            wx.showToast({ title: '获取微信登录凭证失败', icon: 'none' });
            return reject(new Error('获取微信登录凭证失败'));
          }
          request({
            url: '/api/mini/auth/wx-login',
            method: 'POST',
            noAuth: true,
            data: {
              code: loginRes.code,
              mockOpenid: getOrCreateDevMockOpenid(),
            },
          })
            .then((data) => {
              setToken(data.token);
              this.globalData.user = data.user;
              this.syncRemoteConfig({
                uiCopy: data.uiCopy,
                moduleConfig: data.moduleConfig,
                dictionaries: data.dictionaries,
              });
              this._loginPromise = null;
              resolve(data.user);
            })
            .catch((err) => {
              this._loginPromise = null;
              reject(err);
            });
        },
        fail: (err) => {
          this._loginPromise = null;
          console.error('[MiCasa wx.login fail]', err);
          wx.showToast({ title: '微信登录拉起失败，请重试', icon: 'none' });
          reject(err);
        },
      });
    });

    return this._loginPromise;
  },

  /**
   * 校验当前会话状态：
   * - 无本地 token 时返回 null（由业务页引导至微信快速登录页，不跳过显式登录）
   * - 已有 token 且内存已有 user 时直接复用
   * - 冷启动已有 token 时校验 /api/mini/profile 恢复老用户身份
   */
  async ensureLogin() {
    const token = getToken();
    if (!token) {
      return null;
    }
    if (this.globalData.user) {
      return this.globalData.user;
    }
    const profile = await request({ url: '/api/mini/profile', silent: true });
    this.globalData.user = profile;
    return profile;
  },

  /** 退出当前登录态并返回微信快速登录页 */
  logout() {
    setToken('');
    this.globalData.user = null;
    this.globalData.activeGathering = null;
    wx.reLaunch({ url: '/pages/login/login' });
  },
});
