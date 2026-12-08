import { apiDownloadFile, apiRequest } from '@/lib/api';
import type {
  ArcheryTask,
  ArcheryTaskDetail,
  PaginatedResponse,
  ScoringRule,
  TaskRankingsResponse,
  TaskStatus,
  TaskType,
} from '@/types';

export async function listTasks(params?: {
  class_id?: number;
  task_type?: TaskType;
  status?: TaskStatus;
}): Promise<ArcheryTask[]> {
  const res = await apiRequest<PaginatedResponse<ArcheryTask> | ArcheryTask[]>('/tasks/', {
    params,
  });
  return Array.isArray(res) ? res : res.results || [];
}

export function getTaskDetail(taskId: number): Promise<ArcheryTaskDetail> {
  return apiRequest<ArcheryTaskDetail>(`/tasks/${taskId}/`);
}

export function createTask(payload: {
  class_id: number;
  title: string;
  description?: string;
  task_type: TaskType;
  distance: number;
  total_ends: number;
  arrows_per_end: number;
  allow_x_ring?: boolean;
  require_proxy_scorer?: boolean;
  max_attempts?: number;
  scoring_rule?: ScoringRule;
  status?: TaskStatus;
}): Promise<ArcheryTaskDetail> {
  return apiRequest<ArcheryTaskDetail>('/tasks/', {
    method: 'POST',
    body: payload,
  });
}

export function updateTask(
  taskId: number,
  payload: Partial<{
    title: string;
    description: string;
    status: TaskStatus;
  }>
): Promise<ArcheryTaskDetail> {
  return apiRequest<ArcheryTaskDetail>(`/tasks/${taskId}/`, {
    method: 'PATCH',
    body: payload,
  });
}

export function deleteTask(taskId: number): Promise<void> {
  return apiRequest<void>(`/tasks/${taskId}/`, { method: 'DELETE' });
}

export function getTaskRankings(
  taskId: number,
  sort: 'total_score' | 'converted_grade' = 'total_score'
): Promise<TaskRankingsResponse> {
  return apiRequest<TaskRankingsResponse>(`/tasks/${taskId}/rankings/`, {
    params: { sort },
  });
}

export function exportTaskGradebook(taskId: number): Promise<{ filename: string; headers: Headers }> {
  return apiDownloadFile(`/tasks/${taskId}/export/`, {
    method: 'GET',
    fallbackFilename: `task_${taskId}_成绩单.xlsx`,
  });
}
