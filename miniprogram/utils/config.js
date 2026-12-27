/**
 * 小程序服务端域名配置与资源路径拼接工具
 * 上线前将 API_BASE_URL 替换为飞牛 NAS 的 HTTPS 域名（含非 443 端口，不带尾部斜杠）。
 */
const API_BASE_URL = 'http://127.0.0.1:7002';

// 体验版与正式版防呆校验：防止误将本地开发地址或明文 HTTP 地址带入线上发布包
try {
  if (typeof wx !== 'undefined' && typeof wx.getAccountInfoSync === 'function') {
    const info = wx.getAccountInfoSync();
    const envVersion = info && info.miniProgram && info.miniProgram.envVersion;
    if ((envVersion === 'trial' || envVersion === 'release') && !/^https:\/\//i.test(API_BASE_URL)) {
      console.error(
        `[MiCasa Config Error] 当前环境为 ${envVersion}，但 API_BASE_URL (${API_BASE_URL}) 不是正式 HTTPS 域名，请更新 miniprogram/utils/config.js 后再上传发布。`
      );
    }
  }
} catch (e) {}

/** 将服务端返回的相对路径（/uploads/...）拼接为完整可访问 URL */
function resolveAssetUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

module.exports = {
  API_BASE_URL,
  resolveAssetUrl,
};
