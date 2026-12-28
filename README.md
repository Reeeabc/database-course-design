# 科研项目管理系统

数据库原理与应用课程设计 · 任务 3 · 指导书第 72 张「科研项目基本情况表」

系统把一张科研项目表拆分为部门、科研人员、项目、结题记录等 8 张 PostgreSQL 表。科研人员可以登记项目、提交结题材料，管理员负责经费审计。每次审计状态变化都会留下历史记录，其他已登录终端能同步看到结果。

[本机开发](#本机开发) · [数据库设计与 3NF 推导](docs/task3/3nf-design.md) · [E-R 图](docs/task3/research-projects-erd.svg) · [接口与权限](backend/README.md#api) · [云服务器部署](#云服务器部署) · [运行验收](docs/task3/verification.md)

![科研总览展示项目经费、结题进度、部门统计与审计分布](docs/task3/evidence/02-overview.png)

截图来自隔离演示环境，使用虚构数据。另见[项目台账](docs/task3/evidence/03-ledger.png)、[审计历史](docs/task3/evidence/04-project-detail.png)、[手机端详情](docs/task3/evidence/09-mobile-detail.png)和[完整截图索引](docs/task3/verification.md#界面截图)。

## 从立项到结题

| 场景 | 操作与规则 |
| --- | --- |
| 注册与登录 | 科研人员选择部门注册，系统按部门和年份分配工号。当前生产站点需要邀请码。管理员由数据库所有者通过命令行创建。 |
| 立项与查询 | 科研人员新建本人负责的项目，项目可跨部门负责。项目编号由上海日期和 4 位日流水组成。台账支持组合筛选、仅看本人负责的项目和按筛选结果导出 CSV。 |
| 提交与审核 | 负责人提交后进入「待审计」，管理员可选「已通过」或「未通过」。未通过的项目需重新提交才能再次审核。管理员也可将已通过的项目复核为未通过。 |
| 统计与追溯 | 只有审计通过且填写了实际结束日期的项目才计入已结题。详情页显示历史状态和变更时间，总览按部门和审计状态汇总。 |
| 个人与组织管理 | 科研人员可修改本人电话和邮箱。管理员可维护部门、已有科研人员及全部项目。两种角色都可自行修改密码。 |

**课程演示建议**　在两个独立浏览器会话中分别登录科研人员和管理员。科研人员新建项目并提交结题申请，管理员从台账中筛选待审计项目并审核。回到科研人员窗口，核对详情中的审计历史和总览统计是否同步更新。

## 系统结构

| 层级 | 实现 |
| --- | --- |
| [前端](frontend/src/) | React 19、TypeScript 5、Vite 6、React Router 7、Tailwind CSS 4。TanStack Table 展示台账，ECharts 绘制统计图，原生 `EventSource` 订阅变更。 |
| [后端](backend/app/) | Python 3.12、FastAPI、Uvicorn、SQLAlchemy Core 和 Psycopg 3。使用签名会话 Cookie、同源校验、scrypt 密码哈希和[登录与注册保护](backend/README.md#登录与注册保护)。 |
| [数据库](backend/sql/001_schema.sql) | PostgreSQL 18。外键与触发器约束跨表日期、记录审计历史，计数表负责并发编号。常规 API 使用受限角色 `research_app`。 |
| [生产部署](deploy/README.md) | 宿主机 Nginx 提供静态页面和同源 `/api` 代理，Docker Compose 隔离运行 API 和数据库。GitHub Actions 测试、构建并发布应用。 |

部门、科研人员、项目或结题记录变更后，PostgreSQL 在事务提交时发送 `NOTIFY`。FastAPI 通过一条异步 `LISTEN` 连接接收消息，再通过 `GET /api/events` 向已登录浏览器推送变更主题。浏览器按需重新读取数据，回滚的事务不会触发刷新。

## 本机开发

以下命令在仓库根目录的 Bash 中运行，适用于 Linux 或 WSL。需要 Python 3.12、uv、Node.js 22、npm、OpenSSL、psql 和 PostgreSQL 18。示例使用 `127.0.0.1:5432`，也可连接 Windows Docker Desktop 中已映射到本机的 PostgreSQL。

**已配置好依赖、数据库和 `.env.local` 的开发机可直接[启动服务](#启动服务)。** 首次运行请依次完成以下步骤。

### 1. 安装依赖

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt
npm --prefix frontend ci
```

### 2. 初始化独立开发库

仅在确认没有同名角色和数据库的新环境中执行。已有数据库请先备份，按[版本升级说明](backend/README.md#已有数据库升级)核对所需迁移，切勿重放初始化脚本。

```bash
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -W -d postgres
```

在 psql 里逐步执行，遇到错误立即停止。用 `\password` 为应用角色设置独立的随机字母数字密码，下一步需要再次输入。不要把密码写进 SQL。

```sql
CREATE ROLE research_app LOGIN;
\password research_app
CREATE DATABASE research_projects;
\connect research_projects
\i backend/sql/001_schema.sql
\i backend/sql/002_seed.sql
\i backend/sql/003_app_grants.sql
\quit
```

[演示数据](backend/sql/002_seed.sql)包含 4 个部门、6 名科研人员、8 个项目和 2 条结题记录，**不包含登录账号**。如需空库，跳过 `002_seed.sql`，保留建表和授权步骤，再由管理员创建部门供注册时选择。

### 3. 创建本地配置

下面的命令隐藏输入应用密码，生成随机会话密钥，并以仅当前用户可读写的权限新建 `.env.local`。若文件已存在，命令会拒绝覆盖。根目录的 [`.env.example`](.env.example) 用于 Caddy 编排，其中的数据库主机名 `db` 仅在容器网络中可用。

```bash
(
  set -eC
  umask 077
  read -rsp 'research_app 密码: ' app_password
  printf '\n'
  [[ "$app_password" =~ ^[a-zA-Z0-9]+$ ]] || exit 1
  session_secret=$(openssl rand -hex 32)
  cat > .env.local <<ENV
DATABASE_URL=postgresql+psycopg://research_app:${app_password}@127.0.0.1:5432/research_projects
SESSION_SECRET=${session_secret}
SESSION_SECURE=false
APP_ORIGIN=http://127.0.0.1:5173
ENV
)
```

该配置仅供本机 HTTP 开发，默认开放科研人员注册。需要演示邀请码时，在 `.env.local` 中设置 `REGISTER_INVITE_CODE` 并重启 API。不要提交本地配置或在日志中输出其内容。

### 4. 首次登录

已导入演示数据时，可在启动服务后选择「科研人员注册」创建新档案。若要审核项目或维护部门，请先在 Bash 中创建管理员。下面依次提示输入 **PostgreSQL 所有者密码** 和 **新管理员登录密码**，后者需 12–512 个字符。

```bash
(
  read -rsp 'PostgreSQL postgres 密码: ' PGPASSWORD || exit 1
  printf '\n'
  export PGPASSWORD
  export ACCOUNT_DATABASE_URL=postgresql+psycopg://postgres@127.0.0.1:5432/research_projects
  PYTHONPATH=backend .venv/bin/python -m app.accounts upsert admin --role admin
)
```

`upsert` 会更新同名账号的密码、角色和绑定关系。已有管理员时无需重复运行。如需为演示人员绑定已有工号，见[账号管理](backend/README.md#管理员和科研人员账号)。

### 启动服务

终端一启动 API，终端二启动 Vite。两个终端都从仓库根目录开始。

```bash
# 终端一
set -a
source .env.local
set +a
.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

```bash
# 终端二
npm --prefix frontend run dev
```

打开 [本机系统](http://127.0.0.1:5173)。访问 [健康检查](http://127.0.0.1:5173/api/health) 应返回 `{"status":"ok"}`，可同时验证 Vite 代理、API 和数据库连接。若登录返回 `403`，先核对浏览器地址的协议、主机和端口是否与 `APP_ORIGIN` 一致。

## 测试与构建

```bash
PYTHONPATH=backend .venv/bin/python -m unittest discover -s backend/tests -v
.venv/bin/python -m unittest discover -s deploy/tests -v
(cd frontend && npx --no-install tsc --noEmit && npm run build)
```

单元测试无需连接生产库。前端构建产物写入 `frontend/dist/`。多表查询、触发器、并发注册、浏览器交互与上线检查见[运行验收记录](docs/task3/verification.md)。

## 云服务器部署

| 使用场景 | 入口 |
| --- | --- |
| 已有 Nginx 的服务器（当前生产环境） | 使用 [compose.nginx.yaml](compose.nginx.yaml) 和[独立站点部署指南](deploy/README.md)。复用 80/443，API 仅绑定 `127.0.0.1:18001`，PostgreSQL 使用独立卷且不发布端口。 |
| 可由 Caddy 独占 80/443 的新服务器 | 使用 [compose.yaml](compose.yaml) 和 [Caddy 部署步骤](deploy/caddy.md)。不要在同一主机上同时启动两套入口。 |

### GitHub Actions 自动部署

本仓库已启用 [Check and deploy](https://github.com/Reeeabc/database-course-design/actions/workflows/deploy.yml)。[工作流](.github/workflows/deploy.yml)只从受保护的 `main` 向 `production` 发布。

- **纯文档推送**　若全部改动属于 `**/*.md`、`docs/**` 或 `.handoffs/**`，跳过整个工作流。仍可从 Actions 手动运行。
- **代码或混合推送**　运行后端和部署测试、前端类型检查与构建，签名后通过受限 SSH 发布。服务器验签、离线构建应用镜像、备份数据库，待 API 健康和邀请码检查通过后切换前端。
- **需要人工处理的变更**　修改 `backend/requirements.txt` 或 `backend/Dockerfile` 时须先更新服务器基准镜像。数据库迁移、部署脚本、反向代理和证书不会随应用包自动更新。

核对线上版本时查看最近一次成功的 `deploy` 任务，纯文档提交可能使 `main` 领先于线上版本。其他仓库接入前需配置环境、仓库身份和凭据，详见[发布配置与排障](deploy/README.md#5-github-actions-日常更新)及[备份与恢复](deploy/README.md#4-备份恢复和版本回退)。
