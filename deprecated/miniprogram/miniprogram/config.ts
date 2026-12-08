/**
 * 全局环境与接口域名配置
 * 后续迁移服务器或更换域名时，只需修改下方 BASE_URL_MAP 即可生效。
 */

export type EnvType = 'dev' | 'prod';

/** 当前生效环境：本地开发使用 'dev'，发版前切换为 'prod' */
export const CURRENT_ENV: EnvType = 'dev';

/** 后端根域名配置表（注意末尾不要带斜杠 /） */
export const BASE_URL_MAP: Record<EnvType, string> = {
  dev: 'http://127.0.0.1:8000',
  prod: 'https://api.your-domain.example.com',
};

/** 当前后端根域名 */
export const BASE_URL: string = BASE_URL_MAP[CURRENT_ENV];

/** REST API 统一前缀 */
export const API_PREFIX = '/api/v1';

/** 完整 API 基础地址 */
export const API_BASE_URL = `${BASE_URL}${API_PREFIX}`;

/** 网络请求超时时间（毫秒） */
export const REQUEST_TIMEOUT = 15000;

/** 扫码代记期间射手端轮询同步间隔（毫秒） */
export const PROXY_POLL_INTERVAL_MS = 4000;

/** 本地开发微信登录 Mock 开关：在微信开发者工具中未填真实 AppID 时可设为 true */
export const DEV_MOCK_WECHAT_LOGIN = false;

/** 常用射箭参数预设 */
export const ARCHERY_PRESETS = {
  distances: [10, 18, 30, 50, 70],
  ends: [1, 2, 3, 4, 6, 10, 12],
  arrowsPerEnd: [3, 6],
};
