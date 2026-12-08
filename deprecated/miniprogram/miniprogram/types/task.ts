import { UserBrief } from './user';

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
