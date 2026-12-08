export type UserRole = 'student' | 'teacher';

export interface UserBrief {
  id: number;
  role: UserRole;
  real_name: string;
  student_no: string | null;
  nickname: string;
  display_name: string;
  social_name: string;
  avatar_url: string;
}

export interface UserProfile extends UserBrief {
  username: string;
  profile_completed: boolean;
  joined_class_count: number;
  managed_class_count: number;
  created_at: string;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  is_new_user: boolean;
  user: UserProfile;
}
