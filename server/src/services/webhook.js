/**
 * Webhook 异步推送服务
 * 支持 Bark、飞书、企业微信与通用 JSON 格式，内置 5s 超时保护且不阻塞业务主流程。
 */
import { getSetting } from '../db/index.js';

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

/** 发送单条 Webhook 通知（带 5s AbortSignal 超时） */
export async function sendWebhookMessage(cfg, title, content, rawPayload = {}) {
  if (!cfg?.url) {
    throw new Error('Webhook 目标 URL 为空');
  }
  const { targetUrl, headers, body } = buildWebhookRequest(cfg, title, content, rawPayload);
  const resp = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new Error(`Webhook 返回状态码 ${resp.status}`);
  }
  return { status: resp.status };
}

/** 根据回执变更事件异步分发通知，异常仅记录日志不中断接口响应 */
export function dispatchOrderWebhook(db, eventType, payload) {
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

  sendWebhookMessage(cfg, title, parts.join('\n'), { eventType, ...payload }).catch((err) => {
    console.warn('[webhook] delivery failed:', err.message);
  });
}

/** 客人提交临时起意做客申请时异步推送通知给主人（不阻塞接口响应） */
export function dispatchDropInWebhook(db, payload) {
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

  sendWebhookMessage(cfg, title, parts.join('\n'), {
    eventType: 'drop_in_request',
    ...payload,
  }).catch((err) => {
    console.warn('[webhook] drop-in delivery failed:', err.message);
  });
}
