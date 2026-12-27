/**
 * 邀请签名凭证（inviteToken）与密码恒定时间校验服务
 * 通过 HMAC-SHA256 截断签名替代明文口令透传，避免分享卡片与小程序码泄漏口令。
 */
import crypto from 'node:crypto';

/** 生成场次专属截断 HMAC 签名凭证；无口令场次返回空串 */
export function generateInviteToken(jwtSecret, gatheringId, inviteCode) {
  if (!inviteCode) return '';
  return crypto
    .createHmac('sha256', jwtSecret)
    .update(`${gatheringId}:${inviteCode}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * 恒定时间比对客户端传入的 inviteToken 是否有效
 * @param {object} [options]
 * @param {boolean} [options.allowScenePrefix=false] 是否兼容小程序码 scene 16 位截断签名
 */
export function verifyInviteToken(jwtSecret, gatheringId, inviteCode, token, options = {}) {
  if (!inviteCode) return true;
  if (!token || typeof token !== 'string') return false;
  const fullExpected = generateInviteToken(jwtSecret, gatheringId, inviteCode);
  const expected =
    options.allowScenePrefix && token.length === 16 ? fullExpected.slice(0, 16) : fullExpected;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** 先取 SHA-256 等长摘要再使用 timingSafeEqual 比对，兼顾防时序攻击与任意长度密码 */
export function timingSafePasswordEquals(input, expected) {
  if (typeof input !== 'string' || typeof expected !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(input).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
