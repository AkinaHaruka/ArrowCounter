# DHUArrow 射箭计分微信小程序（前后端分离）

面向高校射箭课程与日常射箭训练的微信小程序系统，采用 **微信小程序原生 TypeScript + TDesign** 与 **Django 5 + DRF + SimpleJWT + PostgreSQL** 前后端分离架构。

---

## 核心特性

1. **账号与权限系统**
   - 接入 `wx.login` 静默/授权登录，服务端基于 SimpleJWT 实现完全无状态鉴权，支持 `401` 自动无感刷新 Token。
   - 学生通过「邀请码 + 姓名 + 学号」加入班级；教师角色不开放小程序注册，仅在 Django Admin 后台通过内置 Action 一键授予（并联动开通受限后台管理权限，仅查看/管理本人班级与成绩）。
2. **射箭记分与扫码代记**
   - 自定义距离、组数、每组箭数与 X 环开关；靶面标准配色环数键盘（金/红/蓝/黑/白/灰），数据结构严格区分显示标签（`label`: `X`, `10`..`1`, `M`）与实际分值（`score`）。
   - 支持**自记**与**扫码代记**（5 分钟时效临时二维码，Canvas 2D 离线渲染，并发锁防重复绑定，射手端每 4 秒轮询实时观赛）。
3. **统计结算与排名**
   - 服务端权威算分与结算，持久化总环数、箭均环数、总体方差（$\sigma^2$）、标准差（$\sigma$）、`10+X` 数、`X` 环数、脱靶数与任务换算分。
   - 排名严格遵循世界箭联同分决胜规则：`总环数 → 10+X数 → X环数 → 方差（越小越稳）`。
4. **统一任务/考试模型与 Excel 导出**
   - 课堂任务与考试任务统一建模，PostgreSQL `JSONField` 存储每箭明细（`ends_data`）和动态换算规则（`scoring_rule`：不换算 / 分段对照表 / 线性满分折算）。
   - **三层防作弊**：API 校验 + 扫码绑定校验 + PostgreSQL 表级 `CheckConstraint` 强制考试模式必须为他人代记且 `记分员 ≠ 射手`。
   - **小程序生态 Excel 导出**：后端通过 `openpyxl` 在内存中无状态生成双工作表 `.xlsx`（`成绩汇总` + `每箭明细`）并提供短期无状态签名链接，小程序通过 `wx.downloadFile` + `wx.openDocument({ showMenu: true })` 直接预览和转发。

---

## 一、 后端快速启动（Django + PostgreSQL）

### 1. 启动 PostgreSQL（推荐使用 Docker）

```bash
cd backend
cp .env.example .env
# 按需修改 .env 中的数据库密码、WECHAT_APP_ID、WECHAT_APP_SECRET
docker compose up -d
```

### 2. 安装依赖与数据库迁移

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 0.0.0.0:8000
```

- 管理后台：`http://127.0.0.1:8000/admin/`
- Swagger API 文档：`http://127.0.0.1:8000/api/docs/`
- 授予教师权限：登录 Django Admin →「用户管理」→ 勾选目标用户 → 顶部操作栏选择「授予教师权限（同时开通受限后台管理权限）」→ 执行。

### 3. 运行自动化测试

```bash
cd backend
# Windows PowerShell（无需外部 PostgreSQL 即可运行全量单测）：
$env:DJANGO_SETTINGS_MODULE='config.settings.test'
.\.venv\Scripts\python.exe manage.py test -v 2
```

---

## 二、 微信小程序端启动（TypeScript + TDesign）

### 1. 安装依赖

```bash
cd miniprogram
npm install
```

### 2. 微信开发者工具导入与构建 npm

1. 使用微信开发者工具打开 `DHUArrow/miniprogram` 目录，在 `project.config.json` 中填入你的真实小程序 `appid`（本地联调也可先用测试号）。
2. 在微信开发者工具顶部菜单执行：**工具 → 构建 npm**（会将 `tdesign-miniprogram` 构建到 `miniprogram/miniprogram_npm/`）。
3. 联调本地 HTTP 服务时，在开发者工具右上角「详情 → 本地设置」勾选「不校验合法域名、web-view、TLS 版本以及 HTTPS 证书」。

### 3. 切换后端域名

所有后端域名统一配置在 `miniprogram/miniprogram/config.ts`：

```ts
export const CURRENT_ENV: EnvType = 'dev'; // 发版时改为 'prod'

export const BASE_URL_MAP: Record<EnvType, string> = {
  dev: 'http://127.0.0.1:8000',
  prod: 'https://api.your-domain.example.com',
};
```

> 生产上线前，请记得在微信公众平台后台将 `prod` 域名加入 **request 合法域名** 与 **downloadFile 合法域名**（用于教师端导出 Excel 成绩单）。

### 4. TypeScript 类型检查

```bash
cd miniprogram
npm run typecheck
```
