/**
 * 微信小程序鉴权与带参小程序码生成服务
 * 支持本地 DEV_MOCK_WX 联调桩，生产环境强制调用微信官方开放接口。
 */
import crypto from 'node:crypto';
import sharp from 'sharp';

/** 进程内微信 access_token 缓存 */
let cachedAccessToken = null;
let cachedAccessTokenExpireAt = 0;

/** 仅用于本地无 AppSecret 联调时生成可预览占位小程序码 PNG */
async function generateDevPlaceholderWxaCode(gatheringId) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="430" height="430" viewBox="0 0 430 430">
    <rect width="430" height="430" rx="24" fill="#FDFBF7"/>
    <circle cx="215" cy="215" r="184" fill="none" stroke="#3B3431" stroke-width="10" stroke-dasharray="18 12"/>
    <circle cx="215" cy="215" r="144" fill="none" stroke="#A8644B" stroke-width="6" stroke-dasharray="10 10"/>
    <circle cx="215" cy="215" r="76" fill="#F3E9E2"/>
    <text x="215" y="206" text-anchor="middle" font-family="Georgia, serif" font-size="24" fill="#8F5440">MI CASA</text>
    <text x="215" y="236" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#75695F">DEV #${gatheringId}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** 通过 wx.login 临时 code 换取微信 openid */
export async function code2Session(config, code, mockOpenid) {
  if (config.devMockWx && config.nodeEnv !== 'production') {
    const cleanMock = mockOpenid && mockOpenid.trim()
      ? mockOpenid.trim()
      : `mock_${crypto.createHash('sha256').update(code).digest('hex').slice(0, 16)}`;
    return { openid: cleanMock };
  }

  if (!config.wxAppId || !config.wxAppSecret) {
    const err = new Error('服务端未配置 WX_APPID 或 WX_APPSECRET');
    err.status = 500;
    err.code = 5001;
    throw err;
  }

  const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
  url.searchParams.set('appid', config.wxAppId);
  url.searchParams.set('secret', config.wxAppSecret);
  url.searchParams.set('js_code', code);
  url.searchParams.set('grant_type', 'authorization_code');

  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) {
    const err = new Error('微信登录服务暂时不可用');
    err.status = 502;
    err.code = 5002;
    throw err;
  }

  const data = await resp.json();
  if (data.errcode || !data.openid) {
    const err = new Error(`微信登录失败: ${data.errmsg || '无效的登录凭证'}`);
    err.status = 401;
    err.code = 4011;
    throw err;
  }

  return { openid: data.openid };
}

async function getWechatAccessToken(config) {
  const now = Date.now();
  if (cachedAccessToken && now < cachedAccessTokenExpireAt - 120_000) {
    return cachedAccessToken;
  }

  if (!config.wxAppId || !config.wxAppSecret) {
    const err = new Error('未配置微信小程序凭证（WX_APPID / WX_APPSECRET），无法生成小程序码');
    err.status = 400;
    err.code = 4002;
    throw err;
  }

  const url = new URL('https://api.weixin.qq.com/cgi-bin/token');
  url.searchParams.set('grant_type', 'client_credential');
  url.searchParams.set('appid', config.wxAppId);
  url.searchParams.set('secret', config.wxAppSecret);

  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const data = await resp.json();
  if (!data.access_token) {
    const err = new Error(`获取微信 access_token 失败: ${data.errmsg || '未知错误'}`);
    err.status = 502;
    err.code = 5003;
    throw err;
  }

  cachedAccessToken = data.access_token;
  cachedAccessTokenExpireAt = now + (data.expires_in || 7200) * 1000;
  return cachedAccessToken;
}

/** 调用 wxacode.getUnlimited 生成本场带 inviteToken 签名的小程序码 PNG */
export async function generateWxaCode(config, { gatheringId, inviteToken }) {
  if (config.devMockWx && config.nodeEnv !== 'production' && (!config.wxAppId || !config.wxAppSecret)) {
    return generateDevPlaceholderWxaCode(gatheringId);
  }
  const accessToken = await getWechatAccessToken(config);
  const scene = inviteToken
    ? `g=${gatheringId}&t=${inviteToken.slice(0, 16)}`
    : `g=${gatheringId}`;

  const resp = await fetch(
    `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${encodeURIComponent(accessToken)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scene,
        page: 'pages/home/home',
        check_path: false,
        width: 430,
        auto_color: false,
        line_color: { r: 59, g: 52, b: 49 },
        is_hyaline: false,
      }),
      signal: AbortSignal.timeout(10000),
    }
  );

  const contentType = resp.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const errJson = await resp.json();
    const err = new Error(`生成小程序码失败: ${errJson.errmsg || '微信接口返回异常'}`);
    err.status = 502;
    err.code = 5004;
    throw err;
  }

  const arrBuf = await resp.arrayBuffer();
  return Buffer.from(arrBuf);
}

/**
 * 异步发送临时起意审批结果一次性订阅消息（未配置 WX_DROPIN_TMPL_ID 时静默跳过）
 * 字段键名按微信通用审核结果模板约定（thing1/time2/phrase3/thing4），发送失败仅记录告警不阻断主流程。
 */
export async function sendDropInSubscribeMessage(
  config,
  { openid, status, gatheringTitle, desiredDate, desiredTime, hostReply }
) {
  if (!config.wxDropInTmplId || !openid || String(openid).startsWith('manual_')) return;
  if (config.devMockWx && config.nodeEnv !== 'production' && (!config.wxAppId || !config.wxAppSecret)) {
    return;
  }
  const accessToken = await getWechatAccessToken(config);
  const resultText = status === 'accepted' ? '已同意' : '已婉拒';
  const titleText = (gatheringTitle || '临时做客申请').slice(0, 20);
  const dateText = `${desiredDate || ''}${desiredTime ? ` ${desiredTime}` : ''}`.trim().slice(0, 20);
  const noteText = (hostReply || (status === 'accepted' ? '期待你的到来' : '下次再约')).slice(0, 20);

  const resp = await fetch(
    `https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(accessToken)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        touser: openid,
        template_id: config.wxDropInTmplId,
        page: 'pages/home/home',
        data: {
          thing1: { value: titleText },
          time2: { value: dateText || '待定' },
          phrase3: { value: resultText },
          thing4: { value: noteText },
        },
      }),
      signal: AbortSignal.timeout(8000),
    }
  );
  const data = await resp.json().catch(() => ({}));
  if (data.errcode && data.errcode !== 0) {
    console.warn('[wx subscribe] send failed:', data.errcode, data.errmsg);
  }
}
