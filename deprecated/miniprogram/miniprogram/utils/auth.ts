import { API_BASE_URL, DEV_MOCK_WECHAT_LOGIN, REQUEST_TIMEOUT } from '../config';
import { LoginResponse, UserProfile } from '../types/user';

const STORAGE_KEYS = {
  ACCESS_TOKEN: 'dhuarrow_access_token',
  REFRESH_TOKEN: 'dhuarrow_refresh_token',
  USER_PROFILE: 'dhuarrow_user_profile',
  DEV_MOCK_ID: 'dhuarrow_dev_mock_id',
};

export function getAccessToken(): string {
  return wx.getStorageSync(STORAGE_KEYS.ACCESS_TOKEN) || '';
}

export function getRefreshToken(): string {
  return wx.getStorageSync(STORAGE_KEYS.REFRESH_TOKEN) || '';
}

export function saveTokens(access: string, refresh?: string): void {
  wx.setStorageSync(STORAGE_KEYS.ACCESS_TOKEN, access);
  if (refresh) {
    wx.setStorageSync(STORAGE_KEYS.REFRESH_TOKEN, refresh);
  }
}

export function getCachedUser(): UserProfile | null {
  const user = wx.getStorageSync(STORAGE_KEYS.USER_PROFILE);
  return user && typeof user === 'object' ? (user as UserProfile) : null;
}

export function saveCachedUser(user: UserProfile): void {
  wx.setStorageSync(STORAGE_KEYS.USER_PROFILE, user);
}

export function clearAuthStorage(): void {
  wx.removeStorageSync(STORAGE_KEYS.ACCESS_TOKEN);
  wx.removeStorageSync(STORAGE_KEYS.REFRESH_TOKEN);
  wx.removeStorageSync(STORAGE_KEYS.USER_PROFILE);
}

function getWxLoginCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (DEV_MOCK_WECHAT_LOGIN) {
      let mockId = wx.getStorageSync(STORAGE_KEYS.DEV_MOCK_ID) as string;
      if (!mockId) {
        mockId = `mock_dev_${Date.now().toString(36)}`;
        wx.setStorageSync(STORAGE_KEYS.DEV_MOCK_ID, mockId);
      }
      resolve(mockId);
      return;
    }

    wx.login({
      success: (res) => {
        if (res.code) {
          resolve(res.code);
        } else {
          reject(new Error(res.errMsg || 'wx.login 未返回有效 code'));
        }
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '微信登录调用失败'));
      },
    });
  });
}

let loginPromise: Promise<LoginResponse> | null = null;

/**
 * 执行微信静默/授权登录并持久化 JWT Token 与用户资料
 */
export function loginWithWeChat(extra?: { nickname?: string; avatar_url?: string }): Promise<LoginResponse> {
  if (loginPromise) {
    return loginPromise;
  }

  loginPromise = (async () => {
    const code = await getWxLoginCode();
    const result = await new Promise<LoginResponse>((resolve, reject) => {
      wx.request({
        url: `${API_BASE_URL}/auth/wechat-login/`,
        method: 'POST',
        timeout: REQUEST_TIMEOUT,
        header: { 'Content-Type': 'application/json' },
        data: {
          code,
          nickname: extra?.nickname || '',
          avatar_url: extra?.avatar_url || '',
        },
        success: (res) => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(res.data as LoginResponse);
          } else {
            const detail =
              (res.data as Record<string, string>)?.detail || `登录失败 (${res.statusCode})`;
            reject(new Error(detail));
          }
        },
        fail: (err) => {
          reject(new Error(err.errMsg || '网络异常，无法连接服务器'));
        },
      });
    });

    saveTokens(result.access, result.refresh);
    saveCachedUser(result.user);
    return result;
  })().finally(() => {
    loginPromise = null;
  });

  return loginPromise;
}

/**
 * 确保当前会话已有可用 Token，未登录时自动触发静默登录
 */
export async function ensureLoggedIn(): Promise<UserProfile> {
  const token = getAccessToken();
  const cachedUser = getCachedUser();
  if (token && cachedUser) {
    return cachedUser;
  }
  const res = await loginWithWeChat();
  return res.user;
}
