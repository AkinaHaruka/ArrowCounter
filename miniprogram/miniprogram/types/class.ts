import { UserBrief } from './user';

export interface ArcheryClass {
  id: number;
  name: string;
  semester: string;
  invite_code: string;
  description: string;
  allow_join: boolean;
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
  status: 'active' | 'removed';
  joined_at: string;
  completed_tasks_count: number;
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
