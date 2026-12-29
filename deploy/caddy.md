# 使用 Caddy 部署到独立服务器

本方案使用 [compose.yaml](../compose.yaml) 和 [Caddyfile](../Caddyfile)，由 Caddy 独占 80/443。已有 Nginx 的主机请改用[独立站点指南](README.md)。本仓库的 GitHub Actions 接收脚本面向 Nginx 部署，以下方案独立维护。

## 配置和启动数据库

在新服务器安装 Docker Engine 和 Compose 插件，配置域名解析，放行 TCP 80 和 443。以下命令从仓库根目录运行，使用默认的数据库名 `research_projects` 和所有者 `postgres`。

1. 将 [`.env.example`](../.env.example) 复制为仅管理员可读写的 `.env`。已有配置请先核对，避免覆盖。
2. 为 `POSTGRES_PASSWORD`、`APP_DB_PASSWORD`、`SESSION_SECRET` 和 `REGISTER_INVITE_CODE` 分别生成独立随机值，例如分别使用 `openssl rand -hex 32`，不要输出到共享日志。保留模板中的 `DATABASE_URL`，Compose 会展开应用密码。首次安装时邀请码留空会开放注册。管理员在[账号管理](../backend/README.md#网页账号管理)中设置邀请码后，注册只接受网页设置的新码。
3. 将 `DOMAIN` 设为实际域名，将 `APP_ORIGIN` 设为浏览器使用的完整 HTTPS 源，保留 `SESSION_SECURE=true`。

```bash
docker compose --profile admin-tools config --quiet
docker compose up -d --wait db
```

已有数据库请先备份并验证恢复，按[已有数据库升级](../backend/README.md#已有数据库升级)补齐缺少的迁移。账号管理及删除功能依赖 `008_account_management.sql`、`009_account_active_toggle.sql` 与 `010_delete_grants.sql`，需在切换 API 版本前按顺序执行。

## 仅首次安装到空库时执行

确认数据库和持久卷为本项目新建。若已有数据或出现初始化错误，停止并核对现状，不要删除持久卷或重放脚本。

```bash
docker compose exec db psql -X -U postgres -d postgres
```

在 psql 中执行以下命令，按提示输入与 `APP_DB_PASSWORD` 一致的密码。

```sql
CREATE ROLE research_app LOGIN;
\password research_app
\quit
```

回到 Bash，依次执行建表、演示数据和授权脚本。若跳过 `002_seed.sql`，首次注册前需由管理员创建部门。

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/001_schema.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/002_seed.sql
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d research_projects < backend/sql/003_app_grants.sql
```

## 启动应用与验证

```bash
docker compose up -d --build api web
docker compose --profile admin-tools run --build --rm account-admin upsert admin --role admin
docker compose ps
```

仅在创建或重置管理员时运行第二条命令，按提示输入登录密码。一次性管理工具使用数据库所有者连接，常规 API 使用 `research_app`。其他账号操作见[账号管理](../backend/README.md#管理员和科研人员账号)。

使用浏览器访问正式域名，检查 HTTPS、`/api/health`、登录、刷新 `/projects` 和 `/api/events` 实时同步。公网仅发布 Caddy 的端口。PostgreSQL 数据保存在 `postgres_data` 卷，Caddy 证书和配置保存在 `caddy_data` 与 `caddy_config` 卷。定期用 `pg_dump` 备份，在独立库验证恢复。

若在隔离环境做本地冒烟检查，可将 `HTTP_PORT`、`HTTPS_PORT` 改为未占用的高位端口，并同步调整 `APP_ORIGIN`。不要对有数据的环境执行 `docker compose down -v`。
