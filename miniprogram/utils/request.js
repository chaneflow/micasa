/**
 * 小程序统一网络请求封装
 * 自动携带来客 JWT 与可选弱 ETag 条件请求头（304 复用内存缓存），
 * 遇 401 清空失效凭证并跳回微信快速登录页，遇 4034 引导完成首次实名登记。
 */
const { API_BASE_URL } = require('./config');

const TOKEN_KEY = 'micasa_guest_token';

// 进程内弱 ETag 缓存（仅对显式启用 useEtag 的 GET 轮询接口生效，配合服务端 304 节省家宽上行）
let etagCache = {};

function clearEtagCache() {
  etagCache = {};
}

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function setToken(token) {
  clearEtagCache();
  if (token) {
    wx.setStorageSync(TOKEN_KEY, token);
  } else {
    wx.removeStorageSync(TOKEN_KEY);
  }
}

function request(options) {
  return new Promise((resolve, reject) => {
    const token = getToken();
    const method = (options.method || 'GET').toUpperCase();
    const useEtag = Boolean(options.useEtag && method === 'GET' && !options.skipEtag);
    const cacheKey = options.url;
    const cached = useEtag ? etagCache[cacheKey] : null;

    const header = Object.assign({ 'Content-Type': 'application/json' }, options.header || {});
    if (token && !options.noAuth) {
      header.Authorization = `Bearer ${token}`;
    }
    if (cached && cached.etag) {
      header['If-None-Match'] = cached.etag;
    }

    wx.request({
      url: `${API_BASE_URL}${options.url}`,
      method,
      data: options.data,
      header,
      timeout: options.timeout || 12000,
      success(res) {
        if (res.statusCode === 304 && cached) {
          resolve(cached.data);
          return;
        }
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
          if (useEtag) {
            const respHeaders = res.header || {};
            const etag = respHeaders.ETag || respHeaders.etag || '';
            if (etag) {
              etagCache[cacheKey] = { etag, data: body.data };
            }
          }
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
  clearEtagCache,
  request,
};
