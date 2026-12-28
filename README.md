# 科研项目管理系统

这是一个用于数据库原理与应用课程设计任务 3 的科研项目管理原型，选用指导书第 72 张“科研项目基本情况表”。项目包含 React 前端、FastAPI API、PostgreSQL 18 数据库脚本与触发器、多终端实时同步以及任务 3 报告素材。

## 技术栈

| 层级 | 主要技术与组件 |
| --- | --- |
| **前端** | React 19、TypeScript 5、Vite 6、React Router 7、Tailwind CSS 4；TanStack Table 8（分页台账表格）、ECharts 6（统计图表）、Radix Dialog（弹窗与详情抽屉）、Lucide 图标、Outfit 字体；原生 `EventSource` 订阅实时同步 |
| **后端** | Python 3.12、FastAPI、Uvicorn、Pydantic v2、Starlette `SessionMiddleware`（`itsdangerous` 签名会话 Cookie、`HttpOnly` / `SameSite=Lax`）；SQLAlchemy 2 Core + Psycopg 3（含单连接异步 `LISTEN`）；随机盐 `scrypt` 密码哈希 |
| **数据库** | PostgreSQL 18（8 张规范化表，满足 3NF / BCNF）；内置 `CHECK` / 外键 / 跨表日期与审计历史触发器、`SECURITY DEFINER` 最小权限函数、`LISTEN/NOTIFY` 事务提交事件广播 |
| **部署与运维** | Docker Compose、Node.js 22，支持宿主机 Nginx 独立站点或 Caddy 2，同源托管静态前端、API 与 SSE |

## 核心特性

- **双角色权限与最小权限安全边界**：区分科研人员（`researcher`）与系统管理员（`admin`）。科研人员通过未登录页自助注册，由 `SECURITY DEFINER` 函数 `register_researcher_account(...)` 按 `{部门代码}{YYYY}{001}` 并发安全生成终身唯一工号；管理员仅由数据库所有者通过 `app.accounts` CLI 维护。常规 API 始终以最小权限角色 `research_app` 运行（无 `app_users` 直接写权限、无 `researchers` 直接插入权限），写入请求均受 `APP_ORIGIN` 同源校验保护。
- **个人中心与账号自维护**：点击顶栏头像/用户信息区打开「个人中心 / 账号设置」弹窗。科研人员可查看只读档案并自助修改本人联系电话与电子邮箱（`PATCH /api/auth/profile`）；管理员与科研人员均可通过 `POST /api/auth/change-password` 修改密码（保留首尾空白，科研人员 8–512 位、管理员 12–512 位，经 `SECURITY DEFINER` 函数 `change_own_password(...)` 安全写入）。注册、管理员编辑人员与个人资料共享统一邮箱格式校验。
- **项目台账与四态经费审计**：项目编号按上海日期加 4 位流水原子生成（`next_project_no()`）；支持跨部门负责、按负责人（「仅看我的项目」）/ 部门 / 级别 / 结题状态与四态经费审计（含「全部」）组合筛选、命令面板全局检索及按筛选条件导出 CSV。经费审计采用四态状态机（`未申请 / 待审计 / 已通过 / 未通过`）并强制先待审再审核；状态变更由触发器同事务自动写入 `audit_history`，跨表起止日期由前置触发器校验。
- **多终端实时同步（PostgreSQL `LISTEN/NOTIFY` + SSE）**：在 `departments`、`researchers`、`projects`、`closures` 上建立语句级后置触发器，仅在事务 `COMMIT` 时通过 `pg_notify('research_changes', ...)` 发出通知（回滚事务不发通知）。FastAPI 以单条异步 `LISTEN` 连接经需登录的 `GET /api/events`（SSE）向在线客户端扇出推送；前端通过同路径无闪烁刷新同步列表、总览图表与已打开的项目详情抽屉，不打断正在编辑的表单。
- **可视化总览与响应式适配**：总览页展示经费总额、项目总数、已结题与待审计指标卡、部门经费/项目柱图与四态审计分布环图；适配桌面端（`1440×900`）与移动端（`390×844` 底部导航与全屏抽屉），日期选择器采用纯整数与 `Date.UTC` 消除时区偏移。

## 本机开发

数据库连接 Windows Docker Desktop 中的 PostgreSQL 18 容器，端口为 5432。当前 WSL mirrored 网络可通过 `127.0.0.1:5432` 访问。应用从进程环境变量读取数据库连接信息和会话密钥，本机根目录的 `.env.local`（已被 `.gitignore` 忽略）保存了本地开发和演示管理员配置。

在 WSL 中打开两个终端，均从仓库根目录启动。API 终端使用项目已有虚拟环境并加载本机配置：

```bash
source .venv/bin/activate
set -a
source .env.local
set +a
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

前端终端运行 Vite：

```bash
npm --prefix frontend run dev
```

打开 `http://127.0.0.1:5173`。Vite 将同源 `/api` 请求代理到 8000 端口。首次设置环境时，从仓库根目录运行：

```bash
uv venv .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt
npm --prefix frontend ci
```

本机演示账号保存在未入库的本地配置文件中（管理员见 `.env.local`，既有种子科研人员见 `.env.researchers.local`），也可以直接通过未登录页面的「科研人员注册」自助开通新账号（系统会按所选部门自动生成工号）。不要把真实密码复制到源码、报告或聊天记录。

首次在空数据库中安装时，用 `psql` 交互输入管理员密码，避免将密码放入命令参数：

```bash
psql -h 127.0.0.1 -p 5432 -U postgres -W -d postgres
```

在 psql 提示符中执行 `CREATE ROLE research_app LOGIN;`，再执行 `\password research_app` 输入应用密码，并创建数据库 `CREATE DATABASE research_projects;`。应用密码使用可直接放入 PostgreSQL URI 的字母和数字。退出后在仓库根目录按顺序执行：

```bash
psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/001_schema.sql
psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/002_seed.sql
psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/003_app_grants.sql
```

样例项目、部门和科研人员均为虚构数据。已有旧版数据库升级时，请先用 `pg_dump` 备份，再按需依次执行幂等增量迁移脚本：

- `backend/sql/004_user_system_and_audit_status.sql`：升级为“科研人员 / 管理员”双角色及四态经费审计状态。
- `backend/sql/005_account_self_service_and_leader_idx.sql`：补充 `projects(leader_id)` 索引并新增 `change_own_password(...)` 安全函数及授权。
- `backend/sql/006_realtime_notify_triggers.sql`：为 4 张核心业务表新增语句级 `NOTIFY` 触发器以支持多终端实时同步。

系统管理员账号不可通过页面注册，仅由数据库所有者运行 `app.accounts` 创建；如需为种子数据中已有科研人员（如工号 `R2021001`）开通或重置演示登录账号，也可通过 `--employee-no` 绑定：

```bash
set -a; source .env.local; set +a
read -rsp 'PostgreSQL admin password: ' DB_ADMIN_PASSWORD; printf '\n'
export ACCOUNT_DATABASE_URL="postgresql+psycopg://postgres:${DB_ADMIN_PASSWORD}@127.0.0.1:5432/research_projects"
cd backend
printf '%s\n' "$DEMO_ADMIN_PASSWORD" | python -m app.accounts upsert "$DEMO_ADMIN_USERNAME" --role admin --password-stdin
# 可选：为既有种子科研人员 R2021001 绑定科研人员演示账号
# python -m app.accounts upsert researcher_demo --role researcher --employee-no R2021001
unset ACCOUNT_DATABASE_URL DB_ADMIN_PASSWORD
```

只有执行完脚本并创建用户后，API 才能使用最小权限应用账号连接。不要在仓库、报告截图或命令历史中记录账号密码。日常回归检查可在仓库根目录运行：

```bash
PYTHONPATH=backend .venv/bin/python -m unittest discover -s backend/tests -v
(cd frontend && npx --no-install tsc --noEmit && npm run build)
```

## 页面数据接口

完整后端接口与权限说明见 [backend/README.md](backend/README.md)。前端主要数据流如下：

- 科研总览从 `GET /api/dashboard` 读取审计和项目级别统计，发起 `GET /api/projects?sort=pending_first&page_size=5` 显示待审优先、按录入时间倒序的项目。
- 项目台账使用 `GET /api/projects` 分页，可通过 `closure_status=closed|open`、`audit_status`、`department_id`、`level` 与 `leader_id` 组合筛选；导出沿用筛选条件，点击后获取全部匹配页。
- 项目详情与结题审计使用 `GET /api/projects/{project_no}`、`PUT /api/projects/{project_no}/closure` 与 `GET /api/projects/{project_no}/audit-history`。
- 科研人员页面使用 `GET /api/researchers?include_project_stats=true` 同时读取人员名录、主持项目数和经费合计；编辑表单与全局搜索使用默认名录接口。
- 个人中心与账号设置使用 `GET /api/auth/me`、`PATCH /api/auth/profile`（科研人员维护本人联系方式）与 `POST /api/auth/change-password`（通用改密）。
- 实时变更订阅使用 `GET /api/events`（SSE 长连接，需登录），接收 PostgreSQL `LISTEN/NOTIFY` 事务提交事件并触发前端无闪烁静默刷新。

## 云服务器部署

**已有 Nginx 的服务器**请使用[独立站点部署指南](deploy/README.md)和 `compose.nginx.yaml`。该方案复用 80/443，API 仅绑定 `127.0.0.1:18001`，PostgreSQL 18 使用独立卷且不发布端口。部署脚本支持随机密钥生成、空库初始化、定时备份与恢复校验。不要同时启动下方的 Caddy。

首次上线并验收后，可按 [GitHub Actions 日常更新指南](deploy/README.md#5-github-actions-日常更新) 配置受限发布。默认只运行检查和构建。

公网注册应设置 `REGISTER_INVITE_CODE`，科研人员账号上限由 `MAX_RESEARCHER_ACCOUNTS` 控制。登录失败退避、IP 限流与注册规则见[后端文档](backend/README.md#登录与注册保护)。

### 独占 80/443 的 Caddy 部署

使用 Docker Compose 运行 PostgreSQL 18、API 和 Caddy。部署到新服务器时：

1. 安装 Docker Engine 和 Compose 插件，配置域名 DNS 指向服务器，并允许服务器接受 80/443 端口的 HTTPS 流量。
2. 将仓库复制到服务器，并将 `.env.example` 复制为 `.env`。设置强随机的 PostgreSQL 管理员密码、应用账号密码和 32 字节以上的会话密钥。设置 `DOMAIN` 为域名，`APP_ORIGIN` 为用户访问的完整 HTTPS 源。`DATABASE_URL` 使用容器地址 `db:5432`，示例会从 `APP_DB_PASSWORD` 生成连接串。管理员和应用账号密码请使用 URL 安全字符，因为 Compose 会用连接 URI 向数据库进行初始化和账户操作。
3. 先启动数据库服务并等待健康检查：`docker compose up -d db`。
4. 打开 PostgreSQL 管理员会话 `docker compose exec db psql -U postgres -d postgres`。在 psql 中执行 `CREATE ROLE research_app LOGIN;`，再用 `\password research_app` 设置与 `APP_DB_PASSWORD` 完全相同的密码，并执行 `\q` 退出。新容器初始化时会创建 `POSTGRES_DB` 指定的数据库。
5. 将数据库脚本通过标准输入传给容器里的 psql：

   ```bash
   docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/001_schema.sql
   docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/002_seed.sql
   docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/003_app_grants.sql
   ```

6. 构建并启动应用：`docker compose up -d --build api web`。创建管理员：`docker compose --profile admin-tools run --rm account-admin upsert admin --role admin`，按提示输入密码。科研人员账号由未登录页面的「科研人员注册」自助开通，如需为已有工号绑定账号可运行 `docker compose --profile admin-tools run --rm account-admin upsert <username> --role researcher --employee-no <工号>`。`account-admin` 使用数据库所有者连接执行一次性账号管理，常规 API 只使用 `research_app`。
7. 通过 `https://<DOMAIN>` 打开系统，确认 `/api` 请求（含 `/api/events` SSE 实时推送）由 Caddy 转发到 API。

容器只对公网发布 Caddy 的 HTTP/HTTPS 端口。PostgreSQL 5432 与 API 8000 不映射到宿主机端口。PostgreSQL 数据持久化在 `postgres_data` 卷，Caddy 证书和状态分别保存在 `caddy_data` 与 `caddy_config` 卷。正式云端使用独立数据库凭据和强随机会话密钥，不复用开发机账号。

备份部署卷或数据库应通过 PostgreSQL 原生备份流程进行，并定期验证恢复。

本地 Compose 冒烟检查可在 `.env` 中把 `HTTP_PORT`、`HTTPS_PORT` 设为本机空闲的高位端口。仅在专用测试环境执行。不要对承载真实数据库数据的卷运行 `docker compose down -v`。

## 课程素材与运行验证

任务 3 的原表字段映射、3NF 推导、触发器说明和 E-R 图源文件保存在 `docs/task3/`。报告素材与实际运行验证记录分开维护，运行截图和验证结果统一放入 `docs/task3/verification.md`。截图需来自实际运行，并遮挡凭据、会话密钥和服务器敏感信息。
