export type UserRole = 'student' | 'teacher';

export interface UserBrief {
  id: number;
  role: UserRole;
  real_name: string;
  student_no: string | null;
  nickname: string;
  display_name: string;
  social_name: string;
}

export interface UserProfile extends UserBrief {
  username: string;
  must_change_password: boolean;
  profile_completed: boolean;
  joined_class_count: number;
  managed_class_count: number;
  created_at: string;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  must_change_password: boolean;
  user: UserProfile;
}

export interface ArcheryClass {
  id: number;
  name: string;
  semester: string;
  description: string;
  is_active: boolean;
  teacher: UserBrief;
  member_count: number;
  task_count: number;
  is_owner: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClassMember {
  id: number;
  student_id: number;
  real_name: string;
  display_name: string;
  student_no: string | null;
  must_change_password: boolean;
  status: 'active' | 'removed';
  joined_at: string;
  completed_tasks_count: number;
}

export interface ResetPasswordResponse {
  student_id: number;
  student_no: string;
  real_name: string;
  new_password: string;
  must_change_password: boolean;
}

export interface ClassRankingEntry {
  rank: number;
  student_id: number;
  real_name: string;
  display_name: string;
  student_no: string;
  sessions_count: number;
  total_arrows: number;
  avg_arrow_score: string;
  best_total_score: number;
  avg_variance: string;
  ten_plus_x_count: number;
  x_count: number;
}

export interface ClassRankingsResponse {
  class_id: number;
  class_name: string;
  total_students: number;
  ranked_count: number;
  rankings: ClassRankingEntry[];
  my_rank: ClassRankingEntry | null;
}

export type TaskType = 'practice' | 'exam';
export type TaskStatus = 'draft' | 'published' | 'closed';
export type ScoringRuleMode = 'none' | 'threshold_table' | 'linear';

export interface ScoreThresholdItem {
  min_ring: number;
  grade: number;
  label: string;
}

export interface ScoringRule {
  mode: ScoringRuleMode;
  ring_values?: Record<string, number>;
  full_grade?: number;
  pass_grade?: number;
  target_full_ring?: number;
  thresholds?: ScoreThresholdItem[];
}

export interface TaskBestSession {
  id: number;
  total_score: number;
  avg_score: string;
  score_variance: string;
  converted_grade: string | null;
  grade_label: string;
  completed_at: string;
}

export interface ArcheryTask {
  id: number;
  class_id: number;
  class_name: string;
  title: string;
  description: string;
  task_type: TaskType;
  task_type_display: string;
  is_exam: boolean;
  distance: number;
  total_ends: number;
  arrows_per_end: number;
  total_arrows_expected: number;
  allow_x_ring: boolean;
  require_proxy_scorer: boolean;
  max_attempts: number;
  scoring_rule: ScoringRule;
  start_time: string | null;
  end_time: string | null;
  status: TaskStatus;
  status_display: string;
  completed_student_count: number;
  my_best_session: TaskBestSession | null;
  created_at: string;
  updated_at: string;
}

export interface TaskSessionBrief {
  id: number;
  status: string;
  scoring_mode: string;
  total_score: number;
  avg_score: string;
  score_variance: string;
  converted_grade: string | null;
  grade_label: string;
  scorer_name: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface ArcheryTaskDetail extends ArcheryTask {
  created_by: UserBrief;
  is_owner: boolean;
  my_attempts_count: number;
  active_session_id: number | null;
  my_sessions: TaskSessionBrief[];
}

export interface TaskRankingEntry {
  rank: number;
  session_id: number;
  student_id: number;
  real_name: string;
  display_name: string;
  student_no: string;
  total_score: number;
  avg_score: string;
  score_variance: string;
  score_std_dev: string;
  ten_plus_x_count: number;
  x_count: number;
  miss_count: number;
  converted_grade: string | null;
  grade_label: string;
  scoring_mode: string;
  scorer_name: string;
  scorer_student_no: string;
  completed_at: string;
}

export interface TaskRankingsResponse {
  task_id: number;
  task_title: string;
  task_type: TaskType;
  summary: {
    total_students: number;
    completed_count: number;
    uncompleted_count: number;
    avg_total_score: string;
    highest_total_score: number;
    pass_rate: string | null;
  };
  rankings: TaskRankingEntry[];
  my_rank: TaskRankingEntry | null;
  uncompleted_students: Array<{
    student_id: number;
    real_name: string;
    student_no: string;
  }>;
}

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
  require_proxy_scorer: boolean;
  scorer_bound_at: string | null;
  void_reason: string;
  can_edit: boolean;
  can_void: boolean;
  can_switch_to_proxy: boolean;
  can_switch_to_self: boolean;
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
