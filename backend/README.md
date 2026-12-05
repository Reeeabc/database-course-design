# 科研项目管理系统后端

FastAPI 服务使用 SQLAlchemy Core 和 Psycopg 3 连接 PostgreSQL。当前开发环境可复用 Windows 上已运行的 PostgreSQL 18 容器。不要在 shell 参数、源文件或版本库中保存连接密码。

## 初始化数据库

由数据库管理员创建 `research_projects` 数据库和 `research_app` 登录角色，然后在数据库管理员账号下执行：

1. `backend/sql/001_schema.sql` 建表、约束和函数。
2. `backend/sql/002_seed.sql` 添加虚构的演示部门、人员和项目。
3. `backend/sql/003_app_grants.sql` 为 `research_app` 授予应用所需权限。

例如，在 PostgreSQL 容器主机可达的 shell 中执行：

```sh
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/001_schema.sql
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/002_seed.sql
psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d research_projects -f backend/sql/003_app_grants.sql
```

`003_app_grants.sql` 假定登录角色 `research_app` 已经创建。该角色可读写部门、人员、项目和结题业务表，可读取审计历史，可查询账号和调用编号生成函数。账号维护使用数据库所有者连接，不向应用开放账号表写权限。项目编号由数据库函数按上海日期加四位日流水原子生成。

## 配置与启动

复制 `.env.example` 内容到进程环境。需要设置：

- `DATABASE_URL`：应用数据库连接，使用 SQLAlchemy Psycopg 格式 `postgresql+psycopg://user:password@host:5432/research_projects`。
- `SESSION_SECRET`：至少 32 字节的随机密钥。
- `SESSION_SECURE`：本机 HTTP 开发用 `false`，启用 HTTPS 后设为 `true`。
- `APP_ORIGIN`：允许的前端 Origin。开发默认允许 `http://localhost:5173` 和 `http://127.0.0.1:5173`。云端应设置为正式 HTTPS 域名。

安装依赖并从仓库根目录启动：

```sh
python -m pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

前端开发服务器应把 `/api` 代理到 `http://127.0.0.1:8000`。生产环境由同源反向代理将 `/api` 转发给 FastAPI。

## 管理员和只读账号

账号命令通过 `ACCOUNT_DATABASE_URL` 使用数据库所有者连接。密码从标准输入读取，不写入命令参数：

从 `backend/` 目录运行下列命令。未启用 `--password-stdin` 时，程序会隐藏密码输入。自动化环境可以从安全输入管道提供密码，避免把密码放进命令参数。通过进程环境变量提供 `ACCOUNT_DATABASE_URL`，该连接应使用数据库所有者账号。

```sh
python -m app.accounts upsert admin --role admin
python -m app.accounts upsert reader --role viewer
```

密码长度为 12 至 512 个字符，首尾空白也是密码的一部分。密码以带随机盐的 scrypt 哈希存储。

## API

- 登录会话：`POST /api/auth/login`、`GET /api/auth/me`、`POST /api/auth/logout`。
- 项目：`GET /api/projects`、`GET /api/projects/{project_no}`、`POST /api/projects`、`PATCH /api/projects/{project_no}`。
- 结题：`PUT /api/projects/{project_no}/closure`。
- 审计历史：`GET /api/projects/{project_no}/audit-history`。
- 总览：`GET /api/dashboard`。
- 部门和科研人员：`GET/POST/PATCH /api/departments`、`GET/POST/PATCH /api/researchers`。

除健康检查外，业务读取需要登录。写操作只允许管理员。浏览器写入请求需要匹配 `APP_ORIGIN`，会话 Cookie 使用 HttpOnly 和 SameSite=Lax。

## 后端验证

安装后端依赖后，从仓库根目录运行回归测试。测试覆盖登录密码空白和项目编辑的日期错误响应，无需连接数据库。

```sh
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
```

多表查询、权限和触发器的实测结果见[任务三运行验收记录](../docs/task3/verification.md)。
