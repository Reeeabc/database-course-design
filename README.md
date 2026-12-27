# 科研项目管理系统

这是一个用于数据库原理与应用课程设计任务 3 的科研项目管理原型，选用指导书第 72 张“科研项目基本情况表”。项目包含 React 前端、FastAPI API、PostgreSQL 数据库脚本、经费审计状态触发器和任务 3 报告素材。

## 本机开发

数据库连接 Windows Docker Desktop 中的 PostgreSQL 18 容器，端口为 5432。当前 WSL mirrored 网络可通过 `127.0.0.1:5432` 访问。应用从进程环境变量读取数据库连接信息和会话密钥，仓库里的 `.env.local` 保存了本机开发和演示登录配置。

在 WSL 中打开两个终端。API 终端使用项目已有虚拟环境并加载本机配置：

    cd ~/codex-projects/database-course-design
    source .venv/bin/activate
    set -a
    source .env.local
    set +a
    python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

前端终端运行 Vite：

    cd ~/codex-projects/database-course-design/frontend
    npm run dev

打开 `http://127.0.0.1:5173`。Vite 将同源 `/api` 请求代理到 8000 端口。首次设置环境时，从项目根目录运行 `uv venv .venv` 和 `uv pip install --python .venv/bin/python -r backend/requirements.txt`，再在 `frontend` 目录运行 `npm ci`。

本机演示账号和密码从 `.env.local` 中的管理员与科研人员配置读取，也可以直接通过未登录页面的「科研人员注册」自助开通新账号（系统会按所选部门自动生成工号）。不要把真实密码复制到源码、报告或聊天记录。

首次在空数据库中安装时，用 `psql` 交互输入管理员密码，避免将密码放入命令参数：

    psql -h 127.0.0.1 -p 5432 -U postgres -W -d postgres

在 psql 提示符中执行 `CREATE ROLE research_app LOGIN;`，再执行 `\password research_app` 输入应用密码，并创建数据库 `CREATE DATABASE research_projects;`。应用密码使用可直接放入 PostgreSQL URI 的字母和数字。退出后在项目根目录按顺序执行：

    psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/001_schema.sql
    psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/002_seed.sql
    psql -h 127.0.0.1 -p 5432 -U postgres -W -d research_projects < backend/sql/003_app_grants.sql

样例项目、部门和科研人员均为虚构数据。已有旧版数据库升级到“科研人员 / 管理员”双角色及四态审计状态时，先用 `pg_dump` 备份，再执行增量迁移脚本 `backend/sql/004_user_system_and_audit_status.sql`。

系统管理员账号不可通过页面注册，仅由数据库所有者运行 `app.accounts` 创建；如需为种子数据中已有科研人员（如工号 `R2021001`）开通或重置演示登录账号，也可通过 `--employee-no` 绑定：

    set -a; source .env.local; set +a
    read -rsp 'PostgreSQL admin password: ' DB_ADMIN_PASSWORD; printf '\n'
    export ACCOUNT_DATABASE_URL="postgresql+psycopg://postgres:${DB_ADMIN_PASSWORD}@127.0.0.1:5432/research_projects"
    cd backend
    printf '%s\n' "$DEMO_ADMIN_PASSWORD" | python -m app.accounts upsert "$DEMO_ADMIN_USERNAME" --role admin --password-stdin
    # 可选：为既有种子科研人员 R2021001 绑定科研人员演示账号
    # python -m app.accounts upsert researcher_demo --role researcher --employee-no R2021001
    unset ACCOUNT_DATABASE_URL DB_ADMIN_PASSWORD

只有执行完脚本并创建用户后，API 才能使用最小权限应用账号连接。不要在仓库、报告截图或命令历史中记录账号密码。具体参数以各 SQL 脚本和 API 的帮助输出为准。

## 页面数据接口

- 科研总览从 `GET /api/dashboard` 读取审计和项目级别统计，发起 `GET /api/projects?sort=pending_first&page_size=5` 显示待审优先、按录入时间倒序的项目。
- 项目台账使用 `GET /api/projects` 分页，可通过 `closure_status=closed|open` 和 `leader_id` 筛选。导出沿用筛选条件，点击后获取全部匹配页。
- 科研人员页面使用 `GET /api/researchers?include_project_stats=true` 同时读取人员名录、主持项目数和经费合计。编辑表单和全局搜索可使用默认的名录接口。

## 云服务器部署

使用 Docker Compose 运行 PostgreSQL 18、API 和 Caddy。部署到新服务器时：

1. 安装 Docker Engine 和 Compose 插件，配置域名 DNS 指向服务器，并允许服务器接受 80/443 端口的 HTTPS 流量。
2. 将仓库复制到服务器，并将 `.env.example` 复制为 `.env`。设置强随机的 PostgreSQL 管理员密码、应用账号密码和 32 字节以上的会话密钥。设置 `DOMAIN` 为域名，`APP_ORIGIN` 为用户访问的完整 HTTPS 源。`DATABASE_URL` 使用容器地址 `db:5432`，示例会从 `APP_DB_PASSWORD` 生成连接串。管理员和应用账号密码请使用 URL 安全字符，因为 Compose 会用连接 URI 向数据库进行初始化和账户操作。
3. 先启动数据库服务并等待健康检查：`docker compose up -d db`。
4. 打开 PostgreSQL 管理员会话 `docker compose exec db psql -U postgres -d postgres`。在 psql 中执行 `CREATE ROLE research_app LOGIN;`，再用 `\password research_app` 设置与 `APP_DB_PASSWORD` 完全相同的密码，并执行 `\q` 退出。新容器初始化时会创建 `POSTGRES_DB` 指定的数据库。
5. 将数据库脚本通过标准输入传给容器里的 psql：

       docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/001_schema.sql
       docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/002_seed.sql
       docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/003_app_grants.sql

6. 构建并启动应用：`docker compose up -d --build api web`。创建管理员：`docker compose run --rm account-admin upsert admin --role admin`，按提示输入密码。科研人员账号由未登录页面的「科研人员注册」自助开通，如需为已有工号绑定账号可运行 `docker compose run --rm account-admin upsert <username> --role researcher --employee-no <工号>`。`account-admin` 使用数据库所有者连接执行一次性账号管理，常规 API 只使用 `research_app`。
7. 通过 `https://<DOMAIN>` 打开系统，确认 `/api` 请求由 Caddy 转发到 API。

容器只对公网发布 Caddy 的 HTTP/HTTPS 端口。PostgreSQL 5432 与 API 8000 不映射到宿主机端口。PostgreSQL 数据持久化在 `postgres_data` 卷，Caddy 证书和状态分别保存在 `caddy_data` 与 `caddy_config` 卷。正式云端使用独立数据库凭据和强随机会话密钥，不复用开发机账号。

服务器已有统一网关或反向代理时，可调整 `compose.yaml` 的 Web 端口映射和 Caddy 域名配置以适配现有入口。备份部署卷或数据库应通过 PostgreSQL 原生备份流程进行，并定期验证恢复。

本地 Compose 冒烟检查可在 `.env` 中把 `HTTP_PORT`、`HTTPS_PORT` 设为本机空闲的高位端口。仅在专用测试环境执行。不要对承载真实数据库数据的卷运行 `docker compose down -v`。

## 课程素材与运行验证

任务 3 的原表字段映射、3NF 推导、触发器说明和 E-R 图源文件保存在 `docs/task3/`。报告素材与实际运行验证记录分开维护，运行截图和验证结果统一放入 `docs/task3/verification.md`。截图需来自实际运行，并遮挡凭据、会话密钥和服务器敏感信息。
