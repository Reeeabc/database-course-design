# 在已有 Nginx 的主机上部署

本方案复用 80/443，按独立子域名分流。仅新增一个 Nginx 站点，既有站点、宿主机 8000 后端和 5432 数据库保持原样。全程使用根目录的 `compose.nginx.yaml`，不要与默认的 Caddy 编排合并。无需新增公网入站规则。

| 组件 | 边界 |
| --- | --- |
| 前端 | 宿主机 Nginx 读取 `/var/www/research-projects/dist`，支持 SPA 刷新 |
| API | 仅发布 `127.0.0.1:18001:8000`，单 worker，非 root、只读根文件系统，384 MiB、0.75 CPU |
| PostgreSQL 18 | 仅通过项目网络访问 `db:5432`，独立卷，512 MiB、0.75 CPU，128 MB 共享缓冲区、50 个连接 |
| 管理命令 | 一次性 `admin-tools` 使用数据库所有者连接。常规 API 只拿到 `research_app` 连接 |
| 日志与备份 | Docker 每容器 3 份 10 MiB 日志。每日自定义格式逻辑备份，保留 7 天 |

## 1. 准备独立目录

服务器需要 Docker Engine、Compose v2 或更高版本、Nginx、Certbot、OpenSSL、Bash 和 flock。2 核 2 GB 主机建议预留 1–2 GiB Swap，在开发机或 CI 构建前端。先核对现有网站的状态、证书、空闲内存、磁盘与路由，确认项目名 `research-projects`、目录、端口 18001 和 `172.30.83.0/24` 未被其他业务使用。

在开发机仓库根目录打包已提交的部署文件与构建产物。确认工作区与提交一致，并在独立 Bash 会话运行。以下压缩包不包含本地环境配置、Git 历史或数据库备份。

```bash
set -e
(cd frontend && npm ci && npx --no-install tsc --noEmit && npm run build)
release=$(mktemp -d)/research-release.tar
git archive --format=tar HEAD compose.nginx.yaml .dockerignore backend deploy > "$release"
tar -rf "$release" frontend/dist
printf '%s\n' "$release"
```

通过已核实主机密钥的 SSH 传输到服务器的受控目录。以下命令在服务器的 Bash 管理会话中执行，示例假设包已保存为 `/root/research-release.tar`。首次安装前核对文件归属，部署脚本和编排文件仅允许管理员写入。避免继承开发机导出的同名变量，Compose 的进程环境优先于配置文件。

```bash
set -euo pipefail
install -d -m 0750 /opt/research-projects
cd /opt/research-projects
tar --no-same-owner -xf /root/research-release.tar
domain=research.example.com   # 换为实际子域名，不含协议、端口或路径
deploy/init-env.sh "$domain"
dc=(docker compose --env-file .env.nginx -f compose.nginx.yaml)
"${dc[@]}" --profile admin-tools config --quiet
```

`init-env.sh` 拒绝覆盖已有的 `.env.nginx`，文件权限 0600。它分别生成数据库管理密码、应用密码、会话密钥和注册邀请码。不要把文件内容、展开后的 Compose 配置或容器环境打印到日志。使用密码管理器单独保管该文件并安全分发邀请码。公网编排强制启用安全 Cookie 和邀请码，按 `RESEARCH_DOMAIN` 生成 HTTPS 同源地址。注册默认上限为 200 个科研人员账号，见[认证规则](../backend/README.md#登录与注册保护)。

若路由冲突，首次启动前将 `RESEARCH_NET_PREFIX` 改成未占用的私有网段前三段。编排相应设置网关并仅信任该地址与回环来源的代理头。站点模板假设浏览器直连 Nginx，Nginx 覆盖客户端提供的转发头。接入 CDN 时应先单独核实受信来源。

## 2. 首次启动

```bash
"${dc[@]}" build api
"${dc[@]}" up -d --wait db
deploy/init-db.sh --demo
"${dc[@]}" --profile admin-tools run --rm account-admin upsert admin --role admin
"${dc[@]}" up -d --no-build --wait api
curl -fsS http://127.0.0.1:18001/api/health
curl -fsS http://127.0.0.1:18001/api/auth/registration-config
install -d -m 0755 /var/www/research-projects/{acme,dist}
cp -R frontend/dist/. /var/www/research-projects/dist/
chmod -R a+rX /var/www/research-projects/dist
```

- 仅在确认是全新空库时执行一次 `init-db.sh`。它检查既有关系和应用角色，通过标准输入设置应用密码，并按顺序执行 001、002、003。选择 `--empty` 替代 `--demo` 可跳过所有虚构数据，此时需管理员先创建部门才能注册。已有关系或应用角色会中止初始化。中途失败时先检查部分完成的步骤，禁止删卷重试。
- 管理员密码在交互提示中输入。上线前确认健康检查返回 `ok`、注册配置为 `invite_required=true`。若使用预构建镜像，先将带版本标识的镜像载入本机，在 `.env.nginx` 设置 `RESEARCH_API_IMAGE`，跳过构建。
- 新会话中需先进入 `/opt/research-projects`，重新定义上面的 `dc` 数组和 `domain` 变量。不要再次生成密钥或初始化数据库。

## 3. 独立站点与证书

确保子域名 DNS 已生效，现有 80/443 可达。先只启用 HTTP 验证路径，取证成功后才引用证书。以下命令适用于 Ubuntu 的 `sites-enabled` 布局，先确认没有同名站点或同名证书。若 HTTP 不可达，可改用 DNS 验证，无需开放后端端口。

```bash
site=/etc/nginx/sites-available/research-projects
enabled=/etc/nginx/sites-enabled/research-projects
test ! -e "$site" && test ! -L "$site" || exit 1
test ! -e "$enabled" && test ! -L "$enabled" || exit 1
sed "s/research\\.example\\.com/$domain/g" deploy/nginx.conf.example > nginx.full
sed '/^# HTTPS/,$d' nginx.full > "$site"
ln -s "$site" "$enabled"
nginx -t
systemctl reload nginx
certbot certonly --webroot -w /var/www/research-projects/acme \
  --cert-name "$domain" -d "$domain" --deploy-hook 'nginx -t && systemctl reload nginx'
install -m 0644 nginx.full "$site"
nginx -t
systemctl reload nginx
curl -fsS "https://$domain/api/health"
curl -fsS "https://$domain/api/auth/registration-config"
```

保留 ACME 目录，检查 Certbot 续期定时器及续期后的平滑重载。任何配置检查失败都应停止发布，移除本次新增的站点软链接或恢复其上一版本，再检查 Nginx。不要修改默认站点或重启其他服务。

**验收**：确认原网站仍能正常访问。新站验证首页、直接刷新 `/projects`、管理员登录、错误邀请码被拒、科研人员注册、退出和双端同步。浏览器网络面板应看到 `/api/events` 立即返回连接事件，在空闲时约每 25 秒收到心跳。检查 API 日志中的客户端地址是否与 Nginx 一致。Nginx 对登录、注册分别按 IP 限制至每分钟 30 和 10 次，允许短时突发，超限返回 429。观察 `docker stats --no-stream` 与系统内存余量。

## 4. 备份、恢复和版本回退

在首次上线后运行一次备份并验证恢复，再安装每天服务器时间 03:15 运行的 cron 任务。确认 cron 服务已运行，脚本和目录归 root 所有。默认项目名和目录与上文一致。

```bash
deploy/backup.sh
install -m 0644 deploy/research-backup.cron /etc/cron.d/research-projects
```

脚本调用本项目 PostgreSQL 18 容器里的工具，避免误连宿主机。它使用互斥锁、0600 临时文件，校验目录和完整数据流后才发布备份，并仅轮转同目录中本项目满 7 天的归档。失败不会触发清理。文件名采用 UTC，默认目录为 `/var/backups/research-projects`。安排加密异机副本并监控任务失败和磁盘余量。同盘备份不能应对整盘丢失。

选择一份已验证归档，在空间充足时恢复至独立的新库。生产库保持不变。跨实例恢复前需单独创建应用角色，数据库备份不含角色密码。

```bash
archive=/var/backups/research-projects/替换为实际文件名.dump
test -s "$archive" || exit 1
checkdb=research_restore_$(date +%s)
"${dc[@]}" exec -T db createdb -U postgres "$checkdb" || exit 1
"${dc[@]}" exec -T db pg_restore -U postgres --exit-on-error -d "$checkdb" < "$archive"
"${dc[@]}" exec -T db psql -U postgres -d "$checkdb" -c \
  "SELECT count(*) FROM projects; SELECT count(*) FROM audit_history; SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%notify_change';"
```

更新前先备份，保留旧版静态目录、API 镜像标签和站点配置。仅更新本项目文件，切勿覆盖 `.env.nginx`。构建或载入新镜像后执行 `"${dc[@]}" up -d --no-deps --no-build --wait api`，验证后切换静态目录。若失败，恢复旧目录，将 `RESEARCH_API_IMAGE` 指回保留的旧镜像并重新创建 API。数据库变更须另行备份、评估回滚并手动迁移。本次安全加固无需数据库迁移。禁止自动重放初始化 SQL、移除持久卷或覆盖宿主机数据库。
