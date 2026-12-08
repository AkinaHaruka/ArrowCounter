import { API_BASE_URL, REQUEST_TIMEOUT } from '../config';
import {
  clearAuthStorage,
  getAccessToken,
  getRefreshToken,
  loginWithWeChat,
  saveTokens,
} from './auth';

export interface RequestOptions {
  url: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  data?: Record<string, unknown> | unknown;
  params?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
  showErrorToast?: boolean;
}

export interface ApiError extends Error {
  statusCode?: number;
  code?: string;
  errors?: Record<string, unknown>;
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>
): string {
  const fullPath = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  if (!params) {
    return fullPath;
  }
  const pairs: string[] = [];
  Object.keys(params).forEach((key) => {
    const val = params[key];
    if (val !== undefined && val !== null && val !== '') {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
    }
  });
  if (pairs.length === 0) {
    return fullPath;
  }
  return `${fullPath}${fullPath.includes('?') ? '&' : '?'}${pairs.join('&')}`;
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const refresh = getRefreshToken();
    if (!refresh) {
      return null;
    }
    try {
      const access = await new Promise<string>((resolve, reject) => {
        wx.request({
          url: `${API_BASE_URL}/auth/token/refresh/`,
          method: 'POST',
          timeout: REQUEST_TIMEOUT,
          header: { 'Content-Type': 'application/json' },
          data: { refresh },
          success: (res) => {
            if (res.statusCode === 200 && (res.data as Record<string, string>)?.access) {
              resolve((res.data as Record<string, string>).access);
            } else {
              reject(new Error('refresh_failed'));
            }
          },
          fail: () => reject(new Error('network_error')),
        });
      });
      saveTokens(access);
      return access;
    } catch {
      return null;
    }
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

async function performRawRequest<T>(
  options: RequestOptions,
  token: string
): Promise<{ statusCode: number; data: T }> {
  const header: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.auth !== false && token) {
    header.Authorization = `Bearer ${token}`;
  }

  // WeChat Mini Program wx.request does not support HTTP PATCH on iOS;
  // map semantic PATCH to PUT (backend views support partial-update semantics on PUT).
  let wxMethod: WechatMiniprogram.RequestOption['method'] = 'GET';
  if (options.method === 'PATCH') {
    wxMethod = 'PUT';
    header['X-HTTP-Method-Override'] = 'PATCH';
  } else if (options.method) {
    wxMethod = options.method;
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url: buildUrl(options.url, options.params),
      method: wxMethod,
      data: options.data as WechatMiniprogram.IAnyObject,
      header,
      timeout: REQUEST_TIMEOUT,
      success: (res) => {
        resolve({ statusCode: res.statusCode, data: res.data as T });
      },
      fail: (err) => {
        const error: ApiError = new Error(err.errMsg || '网络连接失败，请检查网络设置');
        error.code = 'network_error';
        reject(error);
      },
    });
  });
}

export async function request<T>(options: RequestOptions): Promise<T> {
  const requireAuth = options.auth !== false;
  let token = requireAuth ? getAccessToken() : '';

  if (requireAuth && !token) {
    const loginRes = await loginWithWeChat();
    token = loginRes.access;
  }

  let response = await performRawRequest<T>(options, token);

  // Automatic stateless JWT refresh + silent re-login on 401
  if (response.statusCode === 401 && requireAuth) {
    let newToken = await tryRefreshAccessToken();
    if (!newToken) {
      try {
        clearAuthStorage();
        const relogin = await loginWithWeChat();
        newToken = relogin.access;
      } catch {
        newToken = null;
      }
    }
    if (newToken) {
      response = await performRawRequest<T>(options, newToken);
    }
  }

  if (response.statusCode >= 200 && response.statusCode < 300) {
    return response.data;
  }

  const body = (response.data || {}) as Record<string, unknown>;
  const detail =
    typeof body.detail === 'string' && body.detail
      ? body.detail
      : `请求失败 (${response.statusCode})`;

  const err: ApiError = new Error(detail);
  err.statusCode = response.statusCode;
  err.code = typeof body.code === 'string' ? body.code : 'api_error';
  if (body.errors && typeof body.errors === 'object') {
    err.errors = body.errors as Record<string, unknown>;
  }

  if (options.showErrorToast !== false) {
    wx.showToast({
      title: detail.length > 26 ? `${detail.slice(0, 26)}...` : detail,
      icon: 'none',
      duration: 2400,
    });
  }

  throw err;
}
