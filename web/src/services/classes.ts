import { apiDownloadFile, apiRequest } from '@/lib/api';
import type {
  ArcheryClass,
  ClassMember,
  ClassRankingsResponse,
  PaginatedResponse,
  ResetPasswordResponse,
} from '@/types';

export async function listClasses(isActive = true): Promise<ArcheryClass[]> {
  const res = await apiRequest<PaginatedResponse<ArcheryClass> | ArcheryClass[]>('/classes/', {
    params: { is_active: isActive },
  });
  return Array.isArray(res) ? res : res.results || [];
}

export function getClassDetail(classId: number): Promise<ArcheryClass> {
  return apiRequest<ArcheryClass>(`/classes/${classId}/`);
}

export function createClass(payload: {
  name: string;
  semester?: string;
  description?: string;
}): Promise<ArcheryClass> {
  return apiRequest<ArcheryClass>('/classes/', {
    method: 'POST',
    body: payload,
  });
}

export function disbandClass(classId: number): Promise<{
  detail: string;
  deleted_tasks: number;
  deleted_sessions: number;
  removed_members: number;
}> {
  return apiRequest(`/classes/${classId}/`, {
    method: 'DELETE',
  });
}

export function listClassMembers(
  classId: number,
  search?: string
): Promise<{ count: number; results: ClassMember[] }> {
  return apiRequest(`/classes/${classId}/members/`, {
    params: search ? { search } : undefined,
  });
}

export function removeClassMember(classId: number, studentId: number): Promise<void> {
  return apiRequest<void>(`/classes/${classId}/members/${studentId}/`, {
    method: 'DELETE',
  });
}

export function resetStudentPassword(
  classId: number,
  studentId: number
): Promise<ResetPasswordResponse> {
  return apiRequest<ResetPasswordResponse>(
    `/classes/${classId}/members/${studentId}/reset-password/`,
    { method: 'POST' }
  );
}

export function downloadRosterTemplate(): Promise<{ filename: string; headers: Headers }> {
  return apiDownloadFile('/classes/import-template/', {
    method: 'GET',
    fallbackFilename: '射箭班级学生导入模板.xlsx',
  });
}

export async function importClassStudents(
  classId: number,
  input: { file?: File; text?: string }
): Promise<{
  filename: string;
  total: number;
  created: number;
  existing: number;
  skipped: number;
}> {
  let body: FormData | { text: string };
  if (input.file) {
    const fd = new FormData();
    fd.append('file', input.file);
    body = fd;
  } else {
    body = { text: input.text || '' };
  }

  const { filename, headers } = await apiDownloadFile(`/classes/${classId}/import-students/`, {
    method: 'POST',
    body,
    fallbackFilename: `class_${classId}_初始密码表.xlsx`,
  });

  return {
    filename,
    total: Number(headers.get('X-Import-Total') || 0),
    created: Number(headers.get('X-Import-Created') || 0),
    existing: Number(headers.get('X-Import-Existing') || 0),
    skipped: Number(headers.get('X-Import-Skipped') || 0),
  };
}

export function getClassRankings(
  classId: number,
  params?: { distance?: number; task_type?: 'practice' | 'exam' }
): Promise<ClassRankingsResponse> {
  return apiRequest<ClassRankingsResponse>(`/classes/${classId}/rankings/`, { params });
}
