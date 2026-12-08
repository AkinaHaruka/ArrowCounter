/**
 * 后端根域名统一配置
 * 部署到 Cloudflare Pages 时，直接配置环境变量 VITE_API_BASE_URL 即可，无需改动代码。
 */
const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://127.0.0.1:8000';

/** 后端根域名（末尾无斜杠） */
export const BASE_URL = rawBaseUrl.replace(/\/+$/, '');

/** REST API 前缀 */
export const API_PREFIX = '/api/v1';

/** 完整 API 地址 */
export const API_BASE_URL = `${BASE_URL}${API_PREFIX}`;

/** 代记模式轮询同步间隔（毫秒） */
export const PROXY_POLL_INTERVAL_MS = 4000;

/** 常用射箭规格预设 */
export const ARCHERY_PRESETS = {
  distances: [10, 18, 30, 50, 70],
  ends: [1, 2, 3, 4, 6, 10, 12],
  arrowsPerEnd: [3, 6],
};

/** 构造基于 HashRouter 的代记扫码直达链接（适配 Cloudflare Pages 静态部署） */
export function buildProxyWebUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/#/proxy?token=${encodeURIComponent(token)}`;
}
