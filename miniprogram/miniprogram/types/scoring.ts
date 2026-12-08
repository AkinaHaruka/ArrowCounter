import { ScoringRule } from './task';
import { UserBrief } from './user';

/** 环数显示标签（严格区分显示标签 label 与实际分值 score） */
export type RingLabel =
  | 'X'
  | '10'
  | '9'
  | '8'
  | '7'
  | '6'
  | '5'
  | '4'
  | '3'
  | '2'
  | '1'
  | 'M';

export interface ArrowRecord {
  arrow_no: number;
  label: RingLabel | '';
  score: number;
  is_x: boolean;
  is_miss: boolean;
}

export interface EndRecord {
  end_no: number;
  end_total: number;
  arrows: ArrowRecord[];
}

export type ScoringMode = 'self' | 'proxy';
export type SessionStatus = 'waiting_scorer' | 'in_progress' | 'completed' | 'voided';

export interface ProxyQRInfo {
  token: string;
  qr_payload: string;
  expires_at: string;
  expires_in: number;
  status: string;
}

export interface ScoringSessionBrief {
  id: number;
  task_id: number | null;
  task_title: string;
  class_name: string;
  is_exam: boolean;
  scoring_mode: ScoringMode;
  scoring_mode_display: string;
  status: SessionStatus;
  status_display: string;
  distance: number;
  total_ends: number;
  arrows_per_end: number;
  expected_arrows: number;
  allow_x_ring: boolean;
  total_arrows: number;
  total_score: number;
  avg_score: string;
  score_variance: string;
  score_std_dev: string;
  ten_plus_x_count: number;
  x_count: number;
  miss_count: number;
  converted_grade: string | null;
  grade_label: string;
  archer_id: number;
  archer_name: string;
  archer_student_no: string | null;
  scorer_id: number | null;
  scorer_name: string;
  scorer_student_no: string;
  can_delete: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface ScoringSessionDetail extends ScoringSessionBrief {
  archer: UserBrief;
  scorer: UserBrief | null;
  ends_data: EndRecord[];
  task_scoring_rule: ScoringRule | null;
  scorer_bound_at: string | null;
  void_reason: string;
  can_edit: boolean;
  can_void: boolean;
  active_proxy_qr: ProxyQRInfo | null;
  proxy_qr?: ProxyQRInfo;
  reused?: boolean;
  updated_at: string;
}

export interface UserStatsResponse {
  total_sessions: number;
  total_arrows: number;
  best_session_score: number;
  overall_avg_score: string;
  avg_variance: string;
  total_ten_plus_x: number;
  total_x: number;
  proxy_helped_count: number;
  recent_trend: Array<{
    session_id: number;
    date: string;
    distance: number;
    total_score: number;
    avg_score: string;
    score_variance: string;
    is_exam: boolean;
  }>;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}
