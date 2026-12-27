/**
 * Webhook 异步推送服务
 * 支持 Bark、飞书、企业微信与通用 JSON 格式，内置 5s 超时保护且不阻塞业务主流程。
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import { getSetting } from '../db/index.js';
import { HttpError } from '../middleware/errorHandler.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'host.docker.internal',
  'gateway.docker.internal',
]);

/** 判断 IPv4 地址是否属于回环、链路本地、私网或保留地址段 */
function isBlockedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/** 判断 IPv4 / IPv6 地址是否属于禁止默认访问的私网或本机地址 */
export function isPrivateOrLoopbackIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
  if (!net.isIPv6(ip)) return true;

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) return isBlockedIpv4(tail);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isBlockedIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    return true;
  }
  if (/^fe[89ab]/.test(ip)) return true;
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('ff')) return true;
  return false;
}

/** 校验 Webhook 目标地址安全性，默认拦截回环与内网 IP 防 SSRF */
export async function assertSafeWebhookUrl(targetUrl, { allowPrivate = false } = {}) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new HttpError(400, 4007, 'Webhook 地址格式无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 4007, 'Webhook 地址须使用 http:// 或 https:// 协议');
  }
  if (allowPrivate) return;

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new HttpError(400, 4007, '出于安全限制，默认禁止向本机或内网地址发送 Webhook');
  }

  if (net.isIP(host)) {
    if (isPrivateOrLoopbackIp(host)) {
      throw new HttpError(400, 4007, '出于安全限制，默认禁止向本机或内网地址发送 Webhook');
    }
    return;
  }

  let records;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new HttpError(502, 5005, '无法解析 Webhook 目标域名');
  }
  if (!records || records.length === 0 || records.some((r) => isPrivateOrLoopbackIp(r.address))) {
    throw new HttpError(400, 4007, '出于安全限制，默认禁止向本机或内网地址发送 Webhook');
  }
}

/** 按渠道预设组装 Webhook 请求体与请求头 */
function buildWebhookRequest(cfg, title, content, rawPayload) {
  const { channel, url, secret } = cfg;

  if (channel === 'bark') {
    const cleanUrl = url.replace(/\/+$/, '');
    return {
      targetUrl: cleanUrl,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, body: content, group: 'MiCasa' }),
    };
  }

  if (channel === 'feishu') {
    return {
      targetUrl: url,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msg_type: 'text',
        content: { text: `${title}\n${content}` },
      }),
    };
  }

  if (channel === 'wecom') {
    return {
      targetUrl: url,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'text',
        text: { content: `${title}\n${content}` },
      }),
    };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (secret) {
    headers['X-MiCasa-Secret'] = secret;
  }
  return {
    targetUrl: url,
    headers,
    body: JSON.stringify({ title, content, ...rawPayload }),
  };
}

/** 发送单条 Webhook 通知（带 SSRF 校验、禁重定向与 5s AbortSignal 超时） */
export async function sendWebhookMessage(cfg, title, content, rawPayload = {}, options = {}) {
  if (!cfg?.url) {
    throw new Error('Webhook 目标 URL 为空');
  }
  const { targetUrl, headers, body } = buildWebhookRequest(cfg, title, content, rawPayload);
  await assertSafeWebhookUrl(targetUrl, { allowPrivate: Boolean(options.allowPrivate) });
  const resp = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new Error(`Webhook 返回状态码 ${resp.status}`);
  }
  return { status: resp.status };
}

/** 根据回执变更事件异步分发通知，异常仅记录日志不中断接口响应 */
export function dispatchOrderWebhook(db, eventType, payload, config = null) {
  let cfg;
  try {
    cfg = getSetting(db, 'webhook_config');
  } catch {
    return;
  }
  if (!cfg.enabled || !cfg.url) return;

  if (eventType === 'order_create' && !cfg.onOrderCreate) return;
  if (eventType === 'order_update' && !cfg.onOrderUpdate) return;
  if (eventType === 'order_cancel' && !cfg.onOrderCancel) return;

  const eventLabels = {
    order_create: '新赴约回执',
    order_update: '回执已更新',
    order_cancel: '取消了本次赴约',
  };
  const rsvpLabels = {
    going: '欣然赴约',
    maybe: '还在确认',
    declined: '这次来不了',
  };

  const title = `Mi Casa · ${payload.gatheringTitle} · ${eventLabels[eventType] || eventType}`;
  const parts = [
    `来客：${payload.guestName}`,
    `状态：${rsvpLabels[payload.rsvpStatus] || payload.rsvpStatus}`,
  ];
  if (payload.rsvpStatus !== 'declined' && eventType !== 'order_cancel') {
    parts.push(`人数：${payload.partySize} 人${payload.eta ? ` / ${payload.eta}` : ''}`);
    if (payload.dishSummary) {
      parts.push(`点菜：${payload.dishSummary}`);
    }
    if (payload.dietarySummary) {
      parts.push(`忌口：${payload.dietarySummary}`);
    }
  } else if (payload.remark) {
    parts.push(`留言：${payload.remark}`);
  }

  sendWebhookMessage(
    cfg,
    title,
    parts.join('\n'),
    { eventType, ...payload },
    { allowPrivate: Boolean(config?.allowPrivateWebhook) }
  ).catch((err) => {
    console.warn('[webhook] delivery failed:', err.message);
  });
}

/** 客人提交临时起意做客申请时异步推送通知给主人（不阻塞接口响应） */
export function dispatchDropInWebhook(db, payload, config = null) {
  let cfg;
  try {
    cfg = getSetting(db, 'webhook_config');
  } catch {
    return;
  }
  if (!cfg.enabled || !cfg.url || !cfg.onDropInRequest) return;

  const title = `Mi Casa · 临时起意做客申请`;
  const parts = [
    `来客：${payload.guestName}`,
    `期望时间：${payload.desiredDate}${payload.desiredTime ? ` ${payload.desiredTime}` : ''}`,
    `同行人数：${payload.partySize} 人`,
  ];
  if (payload.message) {
    parts.push(`留言：${payload.message}`);
  }
  parts.push('请在管理后台或小程序主人面板审批通过或婉拒');

  sendWebhookMessage(
    cfg,
    title,
    parts.join('\n'),
    {
      eventType: 'drop_in_request',
      ...payload,
    },
    { allowPrivate: Boolean(config?.allowPrivateWebhook) }
  ).catch((err) => {
    console.warn('[webhook] drop-in delivery failed:', err.message);
  });
}
