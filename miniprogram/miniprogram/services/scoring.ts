import {
  EndRecord,
  PaginatedResponse,
  ProxyQRInfo,
  ScoringMode,
  ScoringSessionBrief,
  ScoringSessionDetail,
  SessionStatus,
} from '../types/scoring';
import { request } from '../utils/request';

export function createSession(payload: {
  task_id?: number;
  scoring_mode?: ScoringMode;
  distance?: number;
  total_ends?: number;
  arrows_per_end?: number;
  allow_x_ring?: boolean;
  reuse_active?: boolean;
}): Promise<ScoringSessionDetail> {
  return request<ScoringSessionDetail>({
    url: '/sessions/',
    method: 'POST',
    data: payload,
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
  return request<PaginatedResponse<ScoringSessionBrief>>({
    url: '/sessions/',
    method: 'GET',
    params,
  });
}

export function getSessionDetail(
  sessionId: number,
  showErrorToast = true
): Promise<ScoringSessionDetail> {
  return request<ScoringSessionDetail>({
    url: `/sessions/${sessionId}/`,
    method: 'GET',
    showErrorToast,
  });
}

export function refreshProxyQR(sessionId: number): Promise<ProxyQRInfo> {
  return request<ProxyQRInfo>({
    url: `/sessions/${sessionId}/proxy-qr/`,
    method: 'POST',
  });
}

export function bindScorerByToken(token: string): Promise<ScoringSessionDetail> {
  return request<ScoringSessionDetail>({
    url: '/sessions/bind-scorer/',
    method: 'POST',
    data: { token },
  });
}

export function saveSessionScores(
  sessionId: number,
  endsData: EndRecord[],
  showErrorToast = false
): Promise<ScoringSessionDetail> {
  const payload = endsData.map((end) => ({
    end_no: end.end_no,
    arrows: end.arrows
      .filter((a) => a.label !== '')
      .map((a) => ({ arrow_no: a.arrow_no, label: a.label })),
  }));
  return request<ScoringSessionDetail>({
    url: `/sessions/${sessionId}/scores/`,
    method: 'PATCH',
    data: { ends_data: payload },
    showErrorToast,
  });
}

export function completeSession(
  sessionId: number,
  endsData?: EndRecord[]
): Promise<ScoringSessionDetail> {
  const data = endsData
    ? {
        ends_data: endsData.map((end) => ({
          end_no: end.end_no,
          arrows: end.arrows
            .filter((a) => a.label !== '')
            .map((a) => ({ arrow_no: a.arrow_no, label: a.label })),
        })),
      }
    : {};
  return request<ScoringSessionDetail>({
    url: `/sessions/${sessionId}/complete/`,
    method: 'POST',
    data,
  });
}

export function voidSession(sessionId: number, reason = ''): Promise<ScoringSessionDetail> {
  return request<ScoringSessionDetail>({
    url: `/sessions/${sessionId}/void/`,
    method: 'POST',
    data: { reason },
  });
}

export function deleteSession(sessionId: number): Promise<void> {
  return request<void>({
    url: `/sessions/${sessionId}/`,
    method: 'DELETE',
  });
}
