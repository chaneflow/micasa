/**
 * 管理后台统一 HTTP 请求客户端
 * 自动注入管理员 JWT，处理 401 登录过期跳转，并通过 Naive UI createDiscreteApi 弹窗提示错误。
 */
import { createDiscreteApi } from 'naive-ui';
import router from '../router';

// 非 Vue 组件上下文禁止调用 useMessage()，须改用独立 API
const { message } = createDiscreteApi(['message']);

const TOKEN_KEY = 'micasa_admin_token';

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAdminToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(url, options = {}) {
  const token = getAdminToken();
  const headers = { ...(options.headers || {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const resp = await fetch(url, {
    ...options,
    headers,
    body: isFormData
      ? options.body
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  if (resp.status === 401) {
    setAdminToken('');
    if (router.currentRoute.value.path !== '/login') {
      router.replace('/login');
    }
    const errBody = await resp.json().catch(() => ({}));
    const msg = errBody.message || '管理员登录已过期，请重新登录';
    if (!options.silent) message.error(msg);
    throw new Error(msg);
  }

  if (options.responseType === 'blob') {
    if (!resp.ok) {
      const errBody = await resp.json().catch(() => ({}));
      const msg = errBody.message || `请求失败 (${resp.status})`;
      if (!options.silent) message.error(msg);
      throw new Error(msg);
    }
    return resp.blob();
  }

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.code !== 0) {
    const msg = json.message || `请求失败 (${resp.status})`;
    if (!options.silent) message.error(msg);
    throw new Error(msg);
  }

  return json.data;
}
