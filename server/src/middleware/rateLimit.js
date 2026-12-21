/**
 * 内存滑动窗口速率限制中间件
 * 支持按用户身份或 IP 维度限流，并支持仅针对失败请求计次（countOnlyFailed）与成功后清零（resetOnSuccess），
 * 避免多人共享同一客厅 Wi-Fi 或切换网络时误伤正常亲友访问。
 */
import { HttpError } from './errorHandler.js';

/**
 * 创建限流中间件实例
 * @param {object} options
 *   - windowMs: 滑动窗口时长（毫秒）
 *   - max: 窗口内允许上限
 *   - keyFn: 限流维度键提取函数（优先使用用户 ID / openid，无登录态时回落 req.ip）
 *   - countOnlyFailed: 为 true 时仅响应失败（statusCode >= 400 且非 429）才计次，成功请求不计次
 *   - resetOnSuccess: 为 true 且开启 countOnlyFailed 时，响应成功后清空该键的历史失败记录
 *   - message: 触发 429 时的提示文案
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 10,
  keyFn = (req) => req.ip || 'unknown',
  countOnlyFailed = false,
  resetOnSuccess = false,
  message = '操作过于频繁，请稍后再试',
} = {}) {
  const hits = new Map();

  function pruneIfLarge(now) {
    if (hits.size <= 2000) return;
    for (const [k, v] of hits.entries()) {
      if (!v.some((ts) => now - ts < windowMs)) {
        hits.delete(k);
      }
    }
  }

  const limiter = (req, res, next) => {
    const now = Date.now();
    const key = keyFn(req);
    const list = hits.get(key) || [];
    const valid = list.filter((ts) => now - ts < windowMs);

    if (valid.length >= max) {
      hits.set(key, valid);
      return next(new HttpError(429, 4290, message));
    }

    if (countOnlyFailed) {
      if (valid.length !== list.length) {
        if (valid.length > 0) hits.set(key, valid);
        else hits.delete(key);
      }
      res.on('finish', () => {
        const doneAt = Date.now();
        if (res.statusCode >= 400 && res.statusCode !== 429) {
          const cur = (hits.get(key) || []).filter((ts) => doneAt - ts < windowMs);
          cur.push(doneAt);
          hits.set(key, cur);
          pruneIfLarge(doneAt);
        } else if (resetOnSuccess && res.statusCode < 400) {
          hits.delete(key);
        }
      });
      return next();
    }

    valid.push(now);
    hits.set(key, valid);
    pruneIfLarge(now);
    next();
  };

  limiter.reset = () => hits.clear();
  return limiter;
}
