import { apiRequest, clearTokens, saveTokens } from '@/lib/api';
import type { LoginResponse, UserProfile } from '@/types';

export async function loginWithPassword(username: string, password: string): Promise<LoginResponse> {
  const res = await apiRequest<LoginResponse>('/auth/login/', {
    method: 'POST',
    auth: false,
    body: { username, password },
  });
  saveTokens(res.access, res.refresh);
  return res;
}

export async function changePassword(payload: {
  old_password: string;
  new_password: string;
  confirm_password: string;
}): Promise<{ detail: string; must_change_password: boolean; user: UserProfile }> {
  return apiRequest('/auth/change-password/', {
    method: 'POST',
    body: payload,
  });
}

export function fetchCurrentUser(silent = false): Promise<UserProfile> {
  return apiRequest<UserProfile>('/users/me/', { silent });
}

export function updateCurrentUser(payload: {
  real_name?: string;
  nickname?: string;
  avatar_url?: string;
}): Promise<UserProfile> {
  return apiRequest<UserProfile>('/users/me/', {
    method: 'PATCH',
    body: payload,
  });
}

export function uploadUserAvatar(file: File): Promise<UserProfile> {
  const fd = new FormData();
  fd.append('file', file);
  return apiRequest<UserProfile>('/users/me/avatar/', {
    method: 'POST',
    body: fd,
  });
}

export async function deleteUserAccount(): Promise<void> {
  await apiRequest<void>('/users/me/', { method: 'DELETE' });
  clearTokens();
}
