import { toast } from 'sonner';
import { API_BASE_URL } from '@/config';
import { parseFilenameFromDisposition, triggerBrowserDownload } from '@/lib/archery';

const STORAGE_KEYS = {
  ACCESS: 'dhuarrow_web_access',
  REFRESH: 'dhuarrow_web_refresh',
};

export function getAccessToken(): string {
  return localStorage.getItem(STORAGE_KEYS.ACCESS) || '';
}

export function getRefreshToken(): string {
  return localStorage.getItem(STORAGE_KEYS.REFRESH) || '';
}

export function saveTokens(access: string, refresh?: string): void {
  localStorage.setItem(STORAGE_KEYS.ACCESS, access);
  if (refresh) {
    localStorage.setItem(STORAGE_KEYS.REFRESH, refresh);
  }
}

export function clearTokens(): void {
  localStorage.removeItem(STORAGE_KEYS.ACCESS);
  localStorage.removeItem(STORAGE_KEYS.REFRESH);
}

export class ApiError extends Error {
  status: number;
  code: string;
  errors?: Record<string, unknown>;

  constructor(message: string, status = 0, code = 'api_error', errors?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

type UnauthorizedListener = () => void;
let onUnauthorizedCallback: UnauthorizedListener | null = null;
export function registerUnauthorizedHandler(cb: UnauthorizedListener) {
  onUnauthorizedCallback = cb;
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>
): string {
  const full = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  if (!params) return full;
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `${full}${full.includes('?') ? '&' : '?'}${qs}` : full;
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refresh = getRefreshToken();
    if (!refresh) return null;
    try {
      const resp = await fetch(`${API_BASE_URL}/auth/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { access?: string; refresh?: string };
      if (!data.access) return null;
      saveTokens(data.access, data.refresh);
      return data.access;
    } catch {
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

async function fetchWithAutoRefresh(
  url: string,
  init: RequestInit,
  requireAuth: boolean
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (requireAuth) {
    const token = getAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let resp = await fetch(url, { ...init, headers });

  if (resp.status === 401 && requireAuth) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${newAccess}`);
      resp = await fetch(url, { ...init, headers: retryHeaders });
    } else {
      clearTokens();
      onUnauthorizedCallback?.();
    }
  }
  return resp;
}

async function parseErrorResponse(resp: Response): Promise<ApiError> {
  let detail = `请求失败 (${resp.status})`;
  let code = 'api_error';
  let errors: Record<string, unknown> | undefined;
  try {
    const body = (await resp.json()) as Record<string, unknown>;
    if (typeof body.detail === 'string' && body.detail) detail = body.detail;
    if (typeof body.code === 'string') code = body.code;
    if (body.errors && typeof body.errors === 'object') {
      errors = body.errors as Record<string, unknown>;
    }
  } catch {
    // non-JSON response
  }
  return new ApiError(detail, resp.status, code, errors);
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
  silent?: boolean;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const requireAuth = options.auth !== false;
  const headers: Record<string, string> = {};
  let bodyPayload: BodyInit | undefined;

  if (options.body instanceof FormData) {
    bodyPayload = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyPayload = JSON.stringify(options.body);
  }

  let resp: Response;
  try {
    resp = await fetchWithAutoRefresh(
      buildUrl(path, options.params),
      {
        method: options.method || 'GET',
        headers,
        body: bodyPayload,
      },
      requireAuth
    );
  } catch {
    const err = new ApiError('无法连接到服务器，请检查网络设置', 0, 'network_error');
    if (!options.silent) toast.error(err.message);
    throw err;
  }

  if (!resp.ok) {
    const err = await parseErrorResponse(resp);
    if (!options.silent) toast.error(err.message);
    throw err;
  }

  if (resp.status === 204) {
    return undefined as T;
  }
  return (await resp.json()) as T;
}

export async function apiDownloadFile(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    fallbackFilename: string;
    silent?: boolean;
  }
): Promise<{ filename: string; headers: Headers }> {
  const headers: Record<string, string> = {};
  let bodyPayload: BodyInit | undefined;

  if (options.body instanceof FormData) {
    bodyPayload = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyPayload = JSON.stringify(options.body);
  }

  let resp: Response;
  try {
    resp = await fetchWithAutoRefresh(
      buildUrl(path),
      {
        method: options.method || 'GET',
        headers,
        body: bodyPayload,
      },
      true
    );
  } catch {
    const err = new ApiError('下载失败，请检查网络连接', 0, 'network_error');
    if (!options.silent) toast.error(err.message);
    throw err;
  }

  if (!resp.ok) {
    const err = await parseErrorResponse(resp);
    if (!options.silent) toast.error(err.message);
    throw err;
  }

  const blob = await resp.blob();
  const filename = parseFilenameFromDisposition(
    resp.headers.get('Content-Disposition'),
    options.fallbackFilename
  );
  triggerBrowserDownload(blob, filename);
  return { filename, headers: resp.headers };
}
