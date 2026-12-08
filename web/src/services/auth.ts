import { apiRequest, clearTokens, saveTokens } from '@/lib/api';
import { encryptAuthPayload } from '@/lib/crypto';
import type { LoginResponse, UserProfile } from '@/types';

export async function loginWithPassword(username: string, password: string): Promise<LoginResponse> {
  const encrypted_payload = await encryptAuthPayload({ username, password });
  const res = await apiRequest<LoginResponse>('/auth/login/', {
    method: 'POST',
    auth: false,
    body: { username, encrypted_payload },
  });
  saveTokens(res.access, res.refresh);
  return res;
}

export async function changePassword(payload: {
  old_password: string;
  new_password: string;
  confirm_password: string;
}): Promise<{ detail: string; must_change_password: boolean; user: UserProfile }> {
  const encrypted_payload = await encryptAuthPayload(payload);
  const res = await apiRequest<{
    access?: string;
    refresh?: string;
    detail: string;
    must_change_password: boolean;
    user: UserProfile;
  }>('/auth/change-password/', {
    method: 'POST',
    body: { encrypted_payload },
  });
  // Server revokes all old tokens on password change and returns a fresh pair.
  if (res.access) saveTokens(res.access, res.refresh);
  return res;
}

export function fetchCurrentUser(silent = false): Promise<UserProfile> {
  return apiRequest<UserProfile>('/users/me/', { silent });
}

export function updateCurrentUser(payload: {
  real_name?: string;
  nickname?: string;
}): Promise<UserProfile> {
  return apiRequest<UserProfile>('/users/me/', {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteUserAccount(): Promise<void> {
  await apiRequest<void>('/users/me/', { method: 'DELETE' });
  clearTokens();
}
