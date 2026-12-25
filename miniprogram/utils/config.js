/**
 * 小程序服务端域名配置与资源路径拼接工具
 * 上线前将 API_BASE_URL 替换为飞牛 NAS 的 HTTPS 域名（含非 443 端口，不带尾部斜杠）。
 */
const API_BASE_URL = 'http://127.0.0.1:7002';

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
