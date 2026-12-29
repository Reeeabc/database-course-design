# 科研项目管理系统后端

FastAPI 服务使用 SQLAlchemy Core 和 Psycopg 3 连接 PostgreSQL。当前开发环境可复用 Windows 上已运行的 PostgreSQL 18 容器。不要在 shell 参数、源文件或版本库中保存连接密码。

## 初始化数据库

由数据库管理员创建 `research_projects` 数据库和 `research_app` 登录角色，然后在数据库管理员账号下执行：

1. `backend/sql/001_schema.sql` 建表、约束、触发器与安全函数。
2. `backend/sql/002_seed.sql` 添加虚构的演示部门、人员和项目。
3. `backend/sql/003_app_grants.sql` 为 `research_app` 授予应用所需最小权限。

以下命令仅适用于初次安装的空库。跳过第二步可省略演示数据，之后需先创建管理员并添加部门。详见[本机开发](../README.md#本机开发)。

```sh
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/001_schema.sql
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/002_seed.sql
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/003_app_grants.sql
```

[授权脚本](sql/003_app_grants.sql)要求预先创建 `research_app` 角色。该角色可查询、新增、更新部门、项目和结题记录，可删除部门和科研项目（删除项目时由外键级联清理结题记录与审计历史，删除部门时受外键 `ON DELETE RESTRICT` 约束仅允许删除无关联记录的部门），对科研人员表只有查询和更新权限。审计历史、登录账号和注册配置三张表只允许直接查询。

项目编号由 `next_project_no()` 按上海日期和四位日流水生成。科研人员注册、本人改密、管理员重置科研人员密码、启停科研人员账号和修改注册邀请码均通过[受限数据库函数](../docs/task3/3nf-design.md#账号管理与最小权限)写入。新建管理员仍需使用数据库所有者连接。

## 已有数据库升级

新库的建表和演示数据脚本已包含以下变更。旧库先核对已应用的版本，用 `pg_dump` 备份并验证恢复，确认回滚方式后按顺序补齐缺失的迁移。自动部署不会执行这些脚本。

- `backend/sql/004_user_system_and_audit_status.sql`：升级为“科研人员 / 管理员”双角色及四态经费审计状态。
- `backend/sql/005_account_self_service_and_leader_idx.sql`：补充 `projects(leader_id)` 索引、新增 `change_own_password(BIGINT, VARCHAR)` 安全函数并授予 `research_app` 执行权。
- `backend/sql/006_realtime_notify_triggers.sql`：在 `departments / researchers / projects / closures` 补齐语句级 `AFTER INSERT/UPDATE/DELETE` 触发器，于事务提交时通过 `pg_notify('research_changes', ...)` 广播变更事件。
- [007_seed_employee_numbers.sql](sql/007_seed_employee_numbers.sql) 仅适用于导入过旧演示数据的库。按原部门代码、入职年份和部门当年三位流水修正 6 人的工号。旧工号、姓名、部门代码和入职日期须同时匹配，已修改的档案请单独核对。保留返回的人员 ID 和新旧工号以便回退。项目负责人、登录用户名和账号绑定保持不变。
- [008_account_management.sql](sql/008_account_management.sql) 在升级 API 前执行，新增账号重置版本、注册配置表及两个受限管理函数。既有账号版本初始为 0，初次迁移不会更换密码或邀请码。回退旧程序可保留新增结构，但旧版本会忽略重置版本并改用环境邀请码，回退前应先更新环境邀请码并轮换会话密钥。
- [009_account_active_toggle.sql](sql/009_account_active_toggle.sql) 在升级 API 前执行，新增受限函数 `set_researcher_account_active` 并授予 `research_app` 执行权，不新增表或字段，可重复执行。回退至上一版 API 时无需撤销该函数，旧版仍按 `is_active` 与 `reset_version` 校验登录和会话。
- [010_delete_grants.sql](sql/010_delete_grants.sql) 在升级 API 前执行，为 `research_app` 补充 `departments` 与 `projects` 表的 `DELETE` 权限，不改动表结构与外键约束，可重复执行；回退至上一版 API 时不影响既有功能。

## 配置与启动

API 读取进程环境变量。按[本机开发说明](../README.md#本机开发)创建并加载 `.env.local`。容器编排使用独立配置，本机直接启动 API 时请使用本机可达的数据库地址。

- `DATABASE_URL`：应用数据库连接，使用 SQLAlchemy Psycopg 格式 `postgresql+psycopg://user:password@host:5432/research_projects`。
- `SESSION_SECRET`：至少 32 字节的随机密钥。
- `SESSION_SECURE`：本机 HTTP 开发用 `false`，启用 HTTPS 后设为 `true`。
- `SESSION_MAX_AGE_SECONDS`：会话有效期（秒，可选，默认 `28800` 即 8 小时）。
- `APP_ORIGIN`：允许的前端 Origin。开发默认允许 `http://localhost:5173` 和 `http://127.0.0.1:5173`。云端应设置为正式 HTTPS 域名。
- `REGISTER_INVITE_CODE` 提供初始邀请码。未设置或空字符串时开放注册，非空时校验去掉首尾空白、最长 128 字符的共享邀请码。纯空白配置会阻止启动。公网应使用随机邀请码并单独分发。网页首次设置后只认数据库中的 scrypt 摘要，重启不恢复旧码。
- `MAX_RESEARCHER_ACCOUNTS` 为正整数，默认 200。统计全部科研人员账号（含停用和已由命令行绑定的账号），不统计管理员和未绑定的人员档案。仅限制自助注册，管理员的离线维护命令保留原权限。

### 登录与注册保护

前端在切换至注册页时读取 `GET /api/auth/registration-config`，只返回布尔字段 `invite_required`，不缓存。启用时 `POST /api/auth/register` 必须提交 `invite_code`，缺失或不匹配在密码计算前返回 `403`。注册事务与换码共用 PostgreSQL 事务级咨询锁。取得锁后再次核对通过验证的摘要，再计数并调用原注册函数，期间发生换码或名额已满均返回 `403`。

- 应用按客户端 IP 分别限制登录 30 次/分钟、注册 15 次/分钟。代理层也需限流，且必须覆盖客户端传来的转发头，仅信任已知代理地址。
- 同一用户名同时只允许一次验证。连续失败 5 次后锁定 30 秒，此后再次失败依次等待 60、120、240、300 秒。成功或 15 分钟无新失败后重置。限流与锁定均返回 `429`，应用附带 `Retry-After` 秒数。未知用户名也执行密码校验。
- 频控和锁定使用单进程内存，各表最多保存 8192 个键，达到上限会淘汰旧记录。重启后清空，部署使用单 worker。扩容到多实例前需共享计数状态。密码生成、验证及改密共用两个 scrypt 计算名额。
- 认证请求格式错误时保留字段定位和错误提示，不回传原始输入。禁止在 URL、日志、截图或前端环境变量中保存邀请码、密码或会话密钥。

### 启动开发服务

在仓库根目录安装依赖并配置好本机环境后，运行以下命令。

```bash
set -a
source .env.local
set +a
.venv/bin/python -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

前端开发服务器应把 `/api` 代理到 `http://127.0.0.1:8000`。生产环境由同源反向代理将 `/api` 转发给 FastAPI。

## 管理员和科研人员账号

系统管理员账号由数据库所有者通过 `app.accounts` 命令行发放。科研人员自助注册会新建档案并分配新工号（密码长度 8 至 512 位）。演示数据只创建人员档案，给已有工号开通登录权限需使用命令行绑定 `--employee-no`。

在数据库管理会话中可用以下查询核对绑定。用户名为空表示尚未开通账号。已登录的科研人员也可以点击右上角头像，在个人中心查看登录用户名。

```sql
SELECT r.name, r.employee_no, u.username, u.is_active
FROM researchers AS r
LEFT JOIN app_users AS u ON u.researcher_id = r.id
ORDER BY r.employee_no;
```

激活虚拟环境后从 `backend/` 目录运行下列命令（`ACCOUNT_DATABASE_URL` 需为数据库所有者连接；未启用 `--password-stdin` 时隐藏输入密码，不写入命令参数）：

```sh
python -m app.accounts upsert admin --role admin
python -m app.accounts upsert linzhiyuan --role researcher --employee-no XXGL2021001
```

**先核对用户名和工号。** `upsert` 对同名账号会重设密码、更新角色和人员绑定，并重新启用账号。仅在专用管理会话中设置数据库所有者连接，示例见[首次登录](../README.md#4-首次登录)。

命令行设置的密码长度为 12 至 512 个字符，首尾空白也是密码的一部分。所有密码均以带随机盐的 `scrypt` 哈希存储。

## 网页账号管理

管理员在桌面端点击「账号管理」，手机端点击底部「账号」，进入 `/accounts`。列表仅展示已开通登录账号的科研人员，可按姓名、用户名、工号或部门搜索，也可筛选「已启用」「已停用」。演示库等尚未绑定账号的档案仍需使用[账号工具](#管理员和科研人员账号)绑定已有工号。重置密码、启用或停用科研人员账号和修改邀请码均需输入管理员当前密码，每个管理员每分钟最多确认 15 次。应用角色对 `app_users` 和 `registration_settings` 均无直接写权限。管理函数分别核对管理员身份和操作目标。

- `GET /api/auth/admin/accounts` 返回已开通登录账号的科研人员及启用状态、是否需要邀请码和网页最后换码时间，不返回任何密码或邀请码摘要。
- `POST /api/auth/admin/accounts/{account_id}/reset-password` 接收 `researcher_id`、`current_password` 和 `new_password`。只允许重置绑定匹配且已启用的科研人员账号，长度为 8–512 个字符。重置后增加 `reset_version`，旧会话下次请求时失效。
- `PATCH /api/auth/admin/accounts/{account_id}/status` 接收 `researcher_id`、`is_active`（严格布尔值）和 `current_password`。仅允许启停绑定匹配的科研人员账号，不改变原用户名、密码哈希、人员绑定及项目数据；状态切换时递增 `reset_version`，停用后立即拒绝登录和旧会话访问，重新启用后旧会话也不会恢复。
- `PUT /api/auth/admin/registration-invite` 接收 `current_password` 和 `invite_code`，去掉首尾空白后为 8–128 个字符。不能通过空值关闭验证。新码即时生效，保存后不可回查。

## API

- [网页账号管理](#网页账号管理)包括账号列表、重置科研人员密码、启停科研人员账号和修改注册邀请码。四个接口均要求管理员权限，未登录返回 `401`，科研人员访问返回 `403`。
- 健康与注册配置包括 `GET /api/health`（执行数据库查询后返回 `{"status":"ok"}`）和 `GET /api/auth/registration-config`（只返回 `invite_required`）。
- 登录、自助注册与个人中心：`GET /api/auth/departments`（公开最小部门列表）、`POST /api/auth/register`、`POST /api/auth/login`、`GET /api/auth/me`、`POST /api/auth/change-password`（管理员 12–512 位、科研人员 8–512 位，保留首尾空格）、`PATCH /api/auth/profile`（仅科研人员自维护本人 `phone` 与 `email`）、`POST /api/auth/logout`。
- 项目：`GET /api/projects`、`GET /api/projects/{project_no}`、`POST /api/projects`、`PATCH /api/projects/{project_no}`、`DELETE /api/projects/{project_no}`（仅管理员，级联清理结题记录与审计历史）。
- 结题与审计：`PUT /api/projects/{project_no}/closure`。
- 审计历史：`GET /api/projects/{project_no}/audit-history`。
- 总览：`GET /api/dashboard`（返回四态 `audit_counts` 及按审计通过且有实际结束日期统计的 `closed_count`）。
- 部门与科研人员：`GET/POST /api/departments`、`PATCH/DELETE /api/departments/{department_id}`（删除仅管理员且仅限无关联科研项目、科研人员及工号流水记录的部门，存在关联记录返回 `409`）、`GET /api/researchers`、`PATCH /api/researchers/{researcher_id}`（`POST /api/researchers` 统一禁用并返回 `403`，编辑人员时工号保持不变）。
- 实时变更推送：`GET /api/events`（需登录，基于 PostgreSQL `LISTEN/NOTIFY` 的 SSE `text/event-stream`，进程内复用单条数据库监听连接并自动重连、发送心跳与限制最大订阅数）。

### 页面查询

- 总览用 `GET /api/projects?sort=pending_first&page_size=5` 展示待审优先的项目。台账支持 `closure_status=closed|open`、`audit_status`、`department_id`、`level` 和 `leader_id` 组合筛选，CSV 导出沿用筛选条件并读取全部匹配页。
- 人员页用 `GET /api/researchers?include_project_stats=true` 同时获取名录、主持项目数和经费合计。编辑表单与全局搜索使用默认名录。

### 权限与安全边界

- 除健康检查、公开部门列表、注册配置与注册/登录接口外，所有业务读取及实时订阅（`GET /api/events`）均要求登录。
- `researcher`（科研人员）可查看项目、部门及科研人员档案，通过 `PATCH /api/auth/profile` 更新本人联系方式及通过 `POST /api/auth/change-password` 修改本人密码；可新建本人负责的项目、在未申请或未通过状态编辑本人项目基本信息，并提交/重提结题申请（仅可选 `none / pending`，不可修改 `grade / evaluation`）；不能编辑部门或其他科研人员信息。
- `admin`（系统管理员）可通过 `POST /api/auth/change-password` 修改本人密码（12–512 位），不可调用 `PATCH /api/auth/profile`（返回 `403`）；可管理科研人员账号和注册邀请码，维护部门、既有科研人员与全部项目，删除科研项目及无关联记录的部门，并按“必须先经待审计”规则执行 `pending -> pass / fail` 与 `pass -> fail` 审核。
- 注册（`POST /api/auth/register`）、管理员编辑人员（`PATCH /api/researchers/{id}`）与科研人员更新个人档案（`PATCH /api/auth/profile`）共享统一的邮箱格式校验规则。
- 浏览器写入请求均受 `APP_ORIGIN` 同源校验保护，会话 Cookie 使用 `HttpOnly` 和 `SameSite=Lax`。

## 后端验证

安装后端依赖后，从仓库根目录运行回归测试（覆盖认证限流和退避、邀请码、注册名额、密码并发上限、注册校验、共享邮箱校验、修改密码角色长度与首尾空格保留、个人档案更新权限边界、管理员账号列表查询/重置密码/启停账号与网页换码、实时推送解析/扇出与连接上限、系统内禁建人员、双角色项目与结题权限隔离、管理员严格审计流转及数据库约束映射，无需连接数据库）：

```sh
PYTHONPATH=backend .venv/bin/python -m unittest discover -s backend/tests -v
```

多表查询、权限和触发器的实测结果见[任务三运行验收记录](../docs/task3/verification.md)。
