import { ArcheryClass, ClassMember, ClassRankingsResponse } from '../types/class';
import { PaginatedResponse } from '../types/scoring';
import { UserProfile } from '../types/user';
import { saveCachedUser } from '../utils/auth';
import { request } from '../utils/request';

export async function listClasses(isActive?: boolean): Promise<ArcheryClass[]> {
  const res = await request<PaginatedResponse<ArcheryClass> | ArcheryClass[]>({
    url: '/classes/',
    method: 'GET',
    params: isActive !== undefined ? { is_active: isActive } : undefined,
  });
  return Array.isArray(res) ? res : res.results || [];
}

export function getClassDetail(classId: number): Promise<ArcheryClass> {
  return request<ArcheryClass>({
    url: `/classes/${classId}/`,
    method: 'GET',
  });
}

export function createClass(payload: {
  name: string;
  semester?: string;
  description?: string;
}): Promise<ArcheryClass> {
  return request<ArcheryClass>({
    url: '/classes/',
    method: 'POST',
    data: payload,
  });
}

export function updateClass(
  classId: number,
  payload: Partial<{
    name: string;
    semester: string;
    description: string;
    allow_join: boolean;
    is_active: boolean;
  }>
): Promise<ArcheryClass> {
  return request<ArcheryClass>({
    url: `/classes/${classId}/`,
    method: 'PATCH',
    data: payload,
  });
}

export function refreshClassInviteCode(classId: number): Promise<{ id: number; invite_code: string }> {
  return request<{ id: number; invite_code: string }>({
    url: `/classes/${classId}/refresh-code/`,
    method: 'POST',
  });
}

export async function joinClassByCode(payload: {
  invite_code: string;
  real_name: string;
  student_no: string;
}): Promise<{
  class_id: number;
  class_name: string;
  membership_status: string;
  user: UserProfile;
}> {
  const res = await request<{
    class_id: number;
    class_name: string;
    membership_status: string;
    user: UserProfile;
  }>({
    url: '/classes/join/',
    method: 'POST',
    data: payload,
  });
  if (res.user) {
    saveCachedUser(res.user);
  }
  return res;
}

export function listClassMembers(
  classId: number,
  search?: string
): Promise<{ count: number; results: ClassMember[] }> {
  return request<{ count: number; results: ClassMember[] }>({
    url: `/classes/${classId}/members/`,
    method: 'GET',
    params: search ? { search } : undefined,
  });
}

export function removeClassMember(classId: number, studentId: number): Promise<void> {
  return request<void>({
    url: `/classes/${classId}/members/${studentId}/`,
    method: 'DELETE',
  });
}

export function getClassRankings(
  classId: number,
  params?: { distance?: number; task_type?: 'practice' | 'exam' }
): Promise<ClassRankingsResponse> {
  return request<ClassRankingsResponse>({
    url: `/classes/${classId}/rankings/`,
    method: 'GET',
    params,
  });
}
