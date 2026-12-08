import type { RingLabel } from '@/types';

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

/** 世界箭联（WA）标准靶面色系 Tailwind 类名 */
export function getRingClasses(label: string): string {
  switch (label) {
    case 'X':
    case '10':
    case '9':
      return 'bg-amber-400 text-slate-900 border-amber-500';
    case '8':
    case '7':
      return 'bg-rose-500 text-white border-rose-600';
    case '6':
    case '5':
      return 'bg-sky-500 text-white border-sky-600';
    case '4':
    case '3':
      return 'bg-slate-800 text-white border-slate-900';
    case '2':
    case '1':
      return 'bg-white text-slate-900 border-slate-300';
    case 'M':
      return 'bg-slate-400 text-white border-slate-500';
    default:
      return 'bg-slate-100 text-slate-400 border-dashed border-slate-300';
  }
}

export function getRingScore(label: string, customMap?: Record<string, number>): number {
  if (customMap && typeof customMap[label] === 'number') {
    return customMap[label];
  }
  return DEFAULT_RING_SCORE_MAP[label as RingLabel] ?? 0;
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

/** 检测是否处于微信内置浏览器中（用于给出系统浏览器下载 Excel 提示） */
export function isWeChatBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /MicroMessenger/i.test(navigator.userAgent);
}

/** 从 Content-Disposition 中提取 UTF-8 文件名 */
export function parseFilenameFromDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return fallback;
    }
  }
  const plainMatch = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

/** 触发浏览器 Blob 文件下载 */
export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
