import { apiRequest } from '@/lib/api';
import type {
  EndRecord,
  PaginatedResponse,
  ProxyQRInfo,
  ScoringMode,
  ScoringSessionBrief,
  ScoringSessionDetail,
  SessionStatus,
  UserStatsResponse,
} from '@/types';

export function createSession(payload: {
  task_id?: number;
  scoring_mode?: ScoringMode;
  distance?: number;
  total_ends?: number;
  arrows_per_end?: number;
  allow_x_ring?: boolean;
  reuse_active?: boolean;
}): Promise<ScoringSessionDetail> {
  return apiRequest<ScoringSessionDetail>('/sessions/', {
    method: 'POST',
    body: payload,
  });
}

export function listSessions(params?: {
  scope?: 'archer' | 'scorer';
  task_id?: number;
  class_id?: number;
  status?: SessionStatus;
  page?: number;
  page_size?: number;
}): Promise<PaginatedResponse<ScoringSessionBrief>> {
  return apiRequest<PaginatedResponse<ScoringSessionBrief>>('/sessions/', { params });
}

export function getSessionDetail(sessionId: number, silent = false): Promise<ScoringSessionDetail> {
  return apiRequest<ScoringSessionDetail>(`/sessions/${sessionId}/`, { silent });
}

export function refreshProxyQR(sessionId: number): Promise<ProxyQRInfo> {
  return apiRequest<ProxyQRInfo>(`/sessions/${sessionId}/proxy-qr/`, { method: 'POST' });
}

export function bindScorerByToken(token: string, silent = false): Promise<ScoringSessionDetail> {
  return apiRequest<ScoringSessionDetail>('/sessions/bind-scorer/', {
    method: 'POST',
    body: { token },
    silent,
  });
}

export function saveSessionScores(
  sessionId: number,
  endsData: EndRecord[],
  silent = true
): Promise<ScoringSessionDetail> {
  const payload = endsData.map((end) => ({
    end_no: end.end_no,
    arrows: end.arrows
      .filter((a) => a.label !== '')
      .map((a) => ({ arrow_no: a.arrow_no, label: a.label })),
  }));
  return apiRequest<ScoringSessionDetail>(`/sessions/${sessionId}/scores/`, {
    method: 'PATCH',
    body: { ends_data: payload },
    silent,
  });
}

export function completeSession(
  sessionId: number,
  endsData?: EndRecord[]
): Promise<ScoringSessionDetail> {
  const body = endsData
    ? {
        ends_data: endsData.map((end) => ({
          end_no: end.end_no,
          arrows: end.arrows
            .filter((a) => a.label !== '')
            .map((a) => ({ arrow_no: a.arrow_no, label: a.label })),
        })),
      }
    : {};
  return apiRequest<ScoringSessionDetail>(`/sessions/${sessionId}/complete/`, {
    method: 'POST',
    body,
  });
}

export function voidSession(sessionId: number, reason = ''): Promise<ScoringSessionDetail> {
  return apiRequest<ScoringSessionDetail>(`/sessions/${sessionId}/void/`, {
    method: 'POST',
    body: { reason },
  });
}

export function switchSessionMode(
  sessionId: number,
  scoring_mode: ScoringMode
): Promise<ScoringSessionDetail> {
  return apiRequest<ScoringSessionDetail>(`/sessions/${sessionId}/switch-mode/`, {
    method: 'POST',
    body: { scoring_mode },
  });
}

export function deleteSession(sessionId: number): Promise<void> {
  return apiRequest<void>(`/sessions/${sessionId}/`, { method: 'DELETE' });
}

export function getMyStats(params?: { distance?: number; days?: number }): Promise<UserStatsResponse> {
  return apiRequest<UserStatsResponse>('/stats/me/', { params, silent: true });
}
