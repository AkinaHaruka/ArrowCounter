import { RingLabel } from '../types/scoring';

export interface RingStyle {
  bg: string;
  color: string;
  border: string;
}

/** 默认环数标签 -> 分值映射（前端即时预览用，最终落库由后端权威校验计算） */
export const DEFAULT_RING_SCORE_MAP: Record<RingLabel, number> = {
  X: 10,
  '10': 10,
  '9': 9,
  '8': 8,
  '7': 7,
  '6': 6,
  '5': 5,
  '4': 4,
  '3': 3,
  '2': 2,
  '1': 1,
  M: 0,
};

/** 国际箭联靶面色系样式映射（黄/红/蓝/黑/白/灰） */
export function getRingStyle(label: string): RingStyle {
  switch (label) {
    case 'X':
    case '10':
    case '9':
      return { bg: '#F7C927', color: '#1F2937', border: '#E0B112' };
    case '8':
    case '7':
      return { bg: '#E34D59', color: '#FFFFFF', border: '#C93542' };
    case '6':
    case '5':
      return { bg: '#2B7DE9', color: '#FFFFFF', border: '#1B66C9' };
    case '4':
    case '3':
      return { bg: '#2C313A', color: '#FFFFFF', border: '#1B1E24' };
    case '2':
    case '1':
      return { bg: '#FFFFFF', color: '#1F2937', border: '#CBD5E1' };
    case 'M':
      return { bg: '#94A3B8', color: '#FFFFFF', border: '#64748B' };
    default:
      return { bg: '#F1F5F9', color: '#94A3B8', border: '#E2E8F0' };
  }
}

export function getRingBadgeClass(label: string): string {
  switch (label) {
    case 'X':
    case '10':
    case '9':
      return 'ring-gold';
    case '8':
    case '7':
      return 'ring-red';
    case '6':
    case '5':
      return 'ring-blue';
    case '4':
    case '3':
      return 'ring-black';
    case '2':
    case '1':
      return 'ring-white';
    case 'M':
      return 'ring-miss';
    default:
      return 'ring-empty';
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const min = String(Math.floor(s / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `${min}:${sec}`;
}

export function getRingScore(label: string, customMap?: Record<string, number>): number {
  if (customMap && typeof customMap[label] === 'number') {
    return customMap[label];
  }
  return DEFAULT_RING_SCORE_MAP[label as RingLabel] ?? 0;
}
