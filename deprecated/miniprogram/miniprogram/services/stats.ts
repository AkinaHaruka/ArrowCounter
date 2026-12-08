import { UserStatsResponse } from '../types/scoring';
import { request } from '../utils/request';

export function getMyStats(params?: {
  distance?: number;
  days?: number;
}): Promise<UserStatsResponse> {
  return request<UserStatsResponse>({
    url: '/stats/me/',
    method: 'GET',
    params,
  });
}
