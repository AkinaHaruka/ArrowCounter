# DHUArrow 射箭计分系统（Mobile-First H5 SPA + Django）

面向高校射箭课程与日常射箭训练的移动端 Web 应用，采用 **React + Vite + TypeScript + Tailwind CSS + shadcn/ui（纯静态部署于 Cloudflare Pages）** 与 **Django 5 + DRF + SimpleJWT + PostgreSQL** 前后端分离架构。

> 原微信小程序原型已归档至 `deprecated/miniprogram/` 目录并停止维护（见 [deprecated/miniprogram/DEPRECATED.md](deprecated/miniprogram/DEPRECATED.md)）。

---

## 核心特性

1. **账号体系与首次登录强制改密**
   - 学生以 **学号 (`student_no`)** 为登录账号，教师由管理员在 Django Admin 后台创建并授予权限，服务端基于 SimpleJWT 完全无状态鉴权。
   - 新建学生或教师重置密码后自动标记 `must_change_password = true`，前端全局路由守卫强制锁定至改密页，修改完成后自动跳回原目标页（含扫码代记直达链路）。
2. **花名册批量导入与初始密码导出**
   - 取消邀请码入班，教师在班级内可下载标准 `.xlsx` 模板，通过上传 `.xlsx` / `.csv`（自适应 UTF-8 与 GBK 编码）或粘贴文本批量导入学生名单。
   - 新学生自动生成 8 位无歧义随机初始密码（剔除 `0/O/o/1/I/l`，不明文存库），已有学号不覆盖原密码仅恢复入班，导入后直接导出 `.xlsx` 初始密码分发表；教师亦可随时为忘密码学生一键重置密码。
3. **世界箭联（WA）靶面记分与 Web 扫码代记**
   - Mobile-First 单手大按钮靶面配色键盘（`X/10/9` 琥珀金、`8/7` 珊瑚红、`6/5` 天蓝、`4/3` 炭黑、`2/1` 纯白描边、`M` 浅灰），严格区分显示标签 `label` 与实际分值 `score`。
   - 代记二维码直接编码完整 Hash 路由网页链接（`${origin}/#/proxy?token=xxx`），记分员用微信“扫一扫”或系统相机扫码即可直达绑定，5 分钟时效 + 并发锁 + 考试防作弊（API + 数据库 `CheckConstraint` 校验 `记分员 ≠ 射手`），并提供手动口令兜底。
4. **统计结算、排名与 Excel 导出**
   - 服务端权威结算总环数、箭均环数、总体方差（$\sigma^2$）、标准差（$\sigma$）、`10+X` 数、`X` 环数、脱靶数与动态换算成绩（不换算 / 分段对照表 / 线性折算）。
   - 支持自由训练删除（任务/考试记录仅教师管理，删任务级联删除关联成绩）、双层红字确认注销账户（教师注销级联清理班级/任务/成绩）及双工作表 `.xlsx` 成绩单导出。

---

## 一、 后端启动与 Vercel 部署（仓库根目录）

### 1. 本地开发（启动 PostgreSQL 并初始化）

```powershell
Copy-Item .env.example .env
# 按需修改 .env 中的数据库密码与 CORS_ALLOWED_ORIGINS
docker compose up -d
```

### 2. 创建虚拟环境、迁移与启动

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 0.0.0.0:8000
```

- Django Admin 后台：`http://127.0.0.1:8000/admin/`（超级管理员可在此直接新建教师账号，自动绑定受限教师权限组）
- Swagger API 文档：`http://127.0.0.1:8000/api/docs/`

### 3. 部署到 Vercel + Neon Postgres

仓库根目录已提供 `vercel.json`（指向 `config/wsgi.py`）与 `.vercelignore`（自动忽略 `web/` 和 `deprecated/`），在 Vercel 导入本仓库并保持 **Root Directory 为空（根目录）**：

1. 在 Vercel 项目页面进入 **Storage → Create Database → Neon**，一键关联后 Vercel 会自动注入 `DATABASE_URL`（Pooled 连接池，API 运行时使用）与 `DATABASE_URL_UNPOOLED`（直连，迁移时自动优先使用）。
2. 补充以下环境变量：

| 环境变量 | 说明 |
| :--- | :--- |
| `DJANGO_SETTINGS_MODULE` | `config.settings.prod` |
| `DJANGO_SECRET_KEY` | 生产环境强随机密钥（不可使用默认值） |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | Neon 集成自动注入（也兼容 `POSTGRES_URL` / `PGHOST` 等变量） |
| `CORS_ALLOWED_ORIGINS` | 前端域名，如 `https://your-app.pages.dev`（逗号分隔） |
| `INIT_SECRET_TOKEN` | 可选，一键初始化接口密钥（配置后可调用 `/api/v1/system/init/`，初始化完成后建议删除） |
| `DJANGO_ALLOWED_HOSTS` | 可选，自定义域名（`.vercel.app` 已自动放行） |

3. **一键初始化 Neon 表结构与超级管理员**（无需本地连库，直接调用接口）：

```powershell
curl.exe -X POST "https://<你的域名>.vercel.app/api/v1/system/init/" `
  -H "Content-Type: application/json" `
  -H "X-Init-Token: <你的 INIT_SECRET_TOKEN>" `
  -d '{"admin_username":"admin","admin_password":"YourStrongPassword@2026","admin_real_name":"系统管理员"}'
```

> 接口会自动优先使用 Neon 的 `DATABASE_URL_UNPOOLED` 执行全部迁移、创建教师权限组并幂等创建超级管理员（已存在则不覆盖密码）。初始化完成后，在 Vercel 环境变量中删除 `INIT_SECRET_TOKEN` 即可自动关闭该接口（返回 404）。

4. 部署后访问 `https://<你的域名>.vercel.app/health/?db=1`，返回 `{"status": "ok", "database": "ok"}` 即表示 Vercel 与 Neon 数据库联通。

### 4. 运行后端自动化测试

```powershell
$env:DJANGO_SETTINGS_MODULE='config.settings.test'
.\.venv\Scripts\python.exe manage.py test -v 2
```

---

## 二、 Web 前端启动与 Cloudflare Pages 部署（`web/`）

### 1. 本地开发

```powershell
cd web
Copy-Item .env.example .env
npm install
npm run dev
```

访问 `http://localhost:5173`（可在浏览器 DevTools 切换手机视图，或同局域网手机直接访问）。后端根域名集中配置在 `web/src/config.ts`（优先读取环境变量 `VITE_API_BASE_URL`）。

### 2. 部署到 Cloudflare Pages

在 Cloudflare Pages 关联本 GitHub 仓库后，按以下参数配置即可：

| 配置项 | 值 |
| :--- | :--- |
| **Root directory** | `web` |
| **Build command** | `npm run build` |
| **Build output directory** | `dist` |
| **Environment Variable (`VITE_API_BASE_URL`)** | 你的 HTTPS 后端域名（如 `https://api.example.com`，末尾无斜杠） |

> 前端已内置 **HashRouter**（`/#/proxy?token=xxx`），无需额外配置 `_redirects`，手机微信/系统相机扫描代记二维码直达任意子路径均不会出现 404；同时请将你的 Cloudflare Pages 域名加入后端 `.env` 的 `CORS_ALLOWED_ORIGINS`。
