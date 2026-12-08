import { PaginatedResponse } from '../types/scoring';
import {
  ArcheryTask,
  ArcheryTaskDetail,
  ScoringRule,
  TaskRankingsResponse,
  TaskStatus,
  TaskType,
} from '../types/task';
import { request } from '../utils/request';

export async function listTasks(params?: {
  class_id?: number;
  task_type?: TaskType;
  status?: TaskStatus;
}): Promise<ArcheryTask[]> {
  const res = await request<PaginatedResponse<ArcheryTask> | ArcheryTask[]>({
    url: '/tasks/',
    method: 'GET',
    params,
  });
  return Array.isArray(res) ? res : res.results || [];
}

export function getTaskDetail(taskId: number): Promise<ArcheryTaskDetail> {
  return request<ArcheryTaskDetail>({
    url: `/tasks/${taskId}/`,
    method: 'GET',
  });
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
  return request<ArcheryTaskDetail>({
    url: '/tasks/',
    method: 'POST',
    data: payload,
  });
}

export function updateTask(
  taskId: number,
  payload: Partial<{
    title: string;
    description: string;
    status: TaskStatus;
    allow_x_ring: boolean;
    max_attempts: number;
    scoring_rule: ScoringRule;
  }>
): Promise<ArcheryTaskDetail> {
  return request<ArcheryTaskDetail>({
    url: `/tasks/${taskId}/`,
    method: 'PATCH',
    data: payload,
  });
}

export function getTaskRankings(
  taskId: number,
  sort: 'total_score' | 'converted_grade' = 'total_score'
): Promise<TaskRankingsResponse> {
  return request<TaskRankingsResponse>({
    url: `/tasks/${taskId}/rankings/`,
    method: 'GET',
    params: { sort },
  });
}

export function deleteTask(taskId: number): Promise<void> {
  return request<void>({
    url: `/tasks/${taskId}/`,
    method: 'DELETE',
  });
}
