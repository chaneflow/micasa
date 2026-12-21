/**
 * 小程序统一网络请求封装
 * 自动携带来客 JWT，遇 401 自动触发一次静默重登并重放请求，统一处理失败 Toast。
 */
const { API_BASE_URL } = require('./config');

const TOKEN_KEY = 'micasa_guest_token';

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function setToken(token) {
  if (token) {
    wx.setStorageSync(TOKEN_KEY, token);
  } else {
    wx.removeStorageSync(TOKEN_KEY);
  }
}

function request(options) {
  return new Promise((resolve, reject) => {
    const token = getToken();
    const header = Object.assign({ 'Content-Type': 'application/json' }, options.header || {});
    if (token && !options.noAuth) {
      header.Authorization = `Bearer ${token}`;
    }

    wx.request({
      url: `${API_BASE_URL}${options.url}`,
      method: options.method || 'GET',
      data: options.data,
      header,
      timeout: options.timeout || 12000,
      success(res) {
        const body = res.data || {};
        if (res.statusCode === 401 && !options.noAuth) {
          setToken('');
          const app = getApp();
          if (app && app.globalData) {
            app.globalData.user = null;
          }
          const pages = getCurrentPages ? getCurrentPages() : [];
          const cur = pages[pages.length - 1];
          if (!cur || cur.route !== 'pages/login/login') {
            wx.reLaunch({ url: '/pages/login/login' });
          }
          const authErr = new Error(body.message || '请先使用微信快速登录');
          authErr.statusCode = 401;
          authErr.code = body.code || 401;
          reject(authErr);
          return;
        }

        if (res.statusCode >= 200 && res.statusCode < 300 && body.code === 0) {
          resolve(body.data);
          return;
        }

        const err = new Error(body.message || `请求失败 (${res.statusCode})`);
        err.statusCode = res.statusCode;
        err.code = body.code || res.statusCode;

        // 4034：服务端强制拦截未完成实名登记的账号，引导至登记页
        if (err.code === 4034) {
          const pages = getCurrentPages ? getCurrentPages() : [];
          const cur = pages[pages.length - 1];
          if (!cur || cur.route !== 'pages/register/register') {
            wx.redirectTo({ url: '/pages/register/register' });
          }
        }

        if (!options.silent) {
          wx.showToast({ title: err.message, icon: 'none', duration: 2200 });
        }
        reject(err);
      },
      fail(err) {
        console.error('[MiCasa request fail]', options.method || 'GET', `${API_BASE_URL}${options.url}`, err);
        const error = new Error('网络连接失败，请稍后重试');
        error.raw = err;
        if (!options.silent) {
          wx.showToast({ title: error.message, icon: 'none', duration: 2000 });
        }
        reject(error);
      },
    });
  });
}

module.exports = {
  getToken,
  setToken,
  request,
};
