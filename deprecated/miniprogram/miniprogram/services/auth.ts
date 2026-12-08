import { API_BASE_URL, REQUEST_TIMEOUT } from '../config';
import { UserProfile } from '../types/user';
import {
  clearAuthStorage,
  ensureLoggedIn,
  getAccessToken,
  loginWithWeChat,
  saveCachedUser,
} from '../utils/auth';
import { request } from '../utils/request';

export async function fetchCurrentUser(): Promise<UserProfile> {
  const user = await request<UserProfile>({
    url: '/users/me/',
    method: 'GET',
  });
  saveCachedUser(user);
  return user;
}

export async function updateCurrentUser(payload: {
  real_name?: string;
  student_no?: string;
  nickname?: string;
  avatar_url?: string;
}): Promise<UserProfile> {
  const user = await request<UserProfile>({
    url: '/users/me/',
    method: 'PATCH',
    data: payload,
  });
  saveCachedUser(user);
  return user;
}

function performAvatarUpload(filePath: string, token: string): Promise<{ statusCode: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${API_BASE_URL}/users/me/avatar/`,
      filePath,
      name: 'file',
      timeout: REQUEST_TIMEOUT,
      header: {
        Authorization: `Bearer ${token}`,
      },
      success: (res) => {
        let parsed: unknown = res.data;
        try {
          parsed = JSON.parse(res.data);
        } catch {
          // keep raw string
        }
        resolve({ statusCode: res.statusCode, data: parsed });
      },
      fail: (err) => {
        reject(new Error(err.errMsg || '头像上传网络失败'));
      },
    });
  });
}

/**
 * 上传微信头像或本地相册头像到后端，返回更新后的完整 UserProfile
 */
export async function uploadUserAvatar(filePath: string): Promise<UserProfile> {
  await ensureLoggedIn();
  let token = getAccessToken();
  let res = await performAvatarUpload(filePath, token);

  if (res.statusCode === 401) {
    const loginRes = await loginWithWeChat();
    token = loginRes.access;
    res = await performAvatarUpload(filePath, token);
  }

  if (res.statusCode >= 200 && res.statusCode < 300) {
    const user = res.data as UserProfile;
    saveCachedUser(user);
    return user;
  }

  const body = (res.data || {}) as Record<string, unknown>;
  const detail = typeof body.detail === 'string' && body.detail ? body.detail : `上传失败 (${res.statusCode})`;
  wx.showToast({ title: detail, icon: 'none' });
  throw new Error(detail);
}

/**
 * 永久注销当前账户（后端自动级联删除关联射箭记录；教师额外级联删除班级、任务与关联记录）
 */
export async function deleteAccount(): Promise<void> {
  await request<void>({
    url: '/users/me/',
    method: 'DELETE',
  });
  clearAuthStorage();
}
