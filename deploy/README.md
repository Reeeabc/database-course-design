# 在已有 Nginx 的主机上部署

本仓库生产环境使用本方案。首次搭建从第 1 节开始，已上线的站点直接查看[备份与回退](#4-备份恢复和版本回退)和[日常更新](#5-github-actions-日常更新)。独占端口的新服务器也可选择 [Caddy](caddy.md)。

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

### 修改登录密码和注册邀请码

管理员登录后点击右上角头像，在「账号设置」填写当前密码和两次新密码，点击「更新密码」。新密码为 12 至 512 个字符。系统只保存密码哈希，无法查看原密码。忘记密码时可在服务器管理会话中使用第 2 节的 `account-admin` 命令重置，先核对用户名、角色和[人员绑定](../backend/README.md#管理员和科研人员账号)。

管理员登录后进入「账号管理」，在已启用人员所在行可点击「重置密码」或「停用」，在已停用人员所在行可点击「启用」，输入管理员当前密码后确认。重置密码后该科研人员需要重新登录，请将新密码单独交给本人；停用账号会立即拒绝登录并使旧会话失效，保留原账号、密码、人员绑定及项目数据，重新启用后旧会话不会恢复。

在「账号管理」中点击「修改邀请码」，输入管理员当前密码并两次输入新码。新码去除首尾空白后须为 8 至 128 个字符。建议使用密码管理器生成并保存随机码。保存后立即生效，无需重建容器。网页不显示当前码，遗失后可再次更换。服务器 `.env.nginx` 里的 `REGISTER_INVITE_CODE` 仅提供初始值，首次网页设置后以数据库为准。公网编排仍要求保留非空初始配置。

升级旧库时先按第 4 节备份并验证恢复，再由数据库所有者在新 API 启动前按顺序执行缺失的增量迁移（如 [008 迁移](../backend/sql/008_account_management.sql)、[009 迁移](../backend/sql/009_account_active_toggle.sql)、[010 迁移](../backend/sql/010_delete_grants.sql)）。自动发布不执行 SQL。回退旧版前注意[会话和邀请码兼容性](../backend/README.md#已有数据库升级)。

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

更新前先备份，保留旧版静态目录、API 镜像标签和站点配置。仅更新本项目文件，切勿覆盖 `.env.nginx`。构建或载入新镜像后执行 `"${dc[@]}" up -d --no-deps --no-build --wait api`，验证后切换静态目录。手动部署失败时恢复旧目录，将 `RESEARCH_API_IMAGE` 指回保留的旧镜像并重新创建 API。**已接入 Actions 时，`RESEARCH_LIVE_API_IMAGE` 优先**，请按第 5 节核对 `:live` 和 `:previous`，仅改 `RESEARCH_API_IMAGE` 不会切换线上 API。数据库变更须另行备份、评估回滚并手动迁移。禁止自动重放初始化 SQL、移除持久卷或覆盖宿主机数据库。

## 5. GitHub Actions 日常更新

推送到 `main` 时，如果所有改动都在 `docs/`、`.handoffs/` 或是任意目录下的 `.md` 文件，[工作流](../.github/workflows/deploy.yml)会跳过整次构建和部署。只要同时改了其他文件就照常运行。仍可在 Actions 中选择 `main` 手动发布。

构建期间若 `main` 有新提交，发布前会比对差异。仅有文档变化时原构建可继续。发现其他变化或比对结果达到 300 个文件时会停止，以免遗漏被截断的差异。若因此没有新版本上线，核对最新提交后可手动运行。

未启用发布时也会测试 API 镜像和发布脚本，检查前端类型并打包。构建任务不接触部署密钥。归档在 GitHub 保留两天，公开仓库的产物按公开内容对待。

### 核对线上版本

在 [Actions 运行记录](https://github.com/Reeeabc/database-course-design/actions/workflows/deploy.yml) 中查找最近一次 **deploy 任务成功** 的运行，记录运行号和尝试次数。在服务器管理会话中执行以下只读检查。

```bash
cd /opt/research-projects
dc=(docker compose --env-file .env.nginx -f compose.nginx.yaml)
readlink /var/www/research-projects/dist
docker inspect --format '{{.Image}}' "$("${dc[@]}" ps -q api)"
docker image inspect --format '{{.Id}}' research-projects-api:live
curl -fsS http://127.0.0.1:18001/api/health
curl -fsS http://127.0.0.1:18001/api/auth/registration-config
```

例如，第 5 次运行首次尝试对应 `releases/5-1` 和 `research-projects-api:ci-5-1`。正常发布后，运行中容器的镜像 ID 应与 `:live` 及对应 `:ci-*` 标签一致，两个接口分别返回 `status=ok`、`invite_required=true`。纯文档提交不会产生新版本。

### GitHub 设置

1. 在 Settings → Environments 新建 `production`。Deployment branches and tags 选择 Selected branches and tags，添加 **Branch** 类型的 `main`，不要添加同名标签。见 [GitHub 环境保护规则](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)。
2. 在 Settings → Rules → Rulesets 为默认分支启用 Active 分支规则，至少禁止强推和删除。限制可向 `main` 写入的人员，重点审查工作流变更。有协作者时建议要求 PR 审核。环境分支限制和分支保护是两项独立设置。
3. 在 Settings → Environments → `production` 中配置以下五个 Environment secrets。仓库的 Actions Variables 只保留发布开关。普通变量会在运行日志的步骤环境中明文显示，切勿在那里保存连接参数或密钥。

| 配置 | 位置 | 内容 |
| --- | --- | --- |
| `DEPLOY_HOST`、`DEPLOY_PORT`、`DEPLOY_USER` | Environment secrets | 已核验的 SSH 主机、端口和用户名，分别保存 |
| `DEPLOY_SSH_KEY` | Environment secret | 本项目专用的无口令 Ed25519 私钥全文，保留换行。运维密钥留在本机 |
| `DEPLOY_KNOWN_HOSTS` | Environment secret | 已从可信渠道核对的 OpenSSH 主机记录，例如 `host ssh-ed25519 公钥`。非 22 端口使用 `[host]:port` |
| `DEPLOY_ENABLED` | Repository variable | **最后才设置**。缺省或 `false` 时仅构建，`true` 时允许发布到已保护的 `main` |

### 服务器一次性接入

先完成上文的首次上线、站点验收和备份恢复验证。以下适用于 **Linux amd64**，需 Python 3.10+ 和支持下述离线验证参数的 GitHub CLI。可以将通过校验的 Linux 版 `gh` 单独安装在 `/opt/research-projects/bin/gh`。服务器不需要 GitHub 访问令牌。确认已安装当前版本的 `compose.nginx.yaml`、`deploy/backup.sh`、[deploy/receive.py](receive.py) 和 [deploy/update.Dockerfile](update.Dockerfile)，并确保这些文件、生产配置、站点目录及父目录仅能由 root 修改。接收脚本不会自动更新这些文件。

在可信管理机运行 `gh attestation trusted-root > trusted_root.jsonl`，经运维通道将文件交给服务器管理员，安装到 `/opt/research-projects/trusted_root.jsonl`。按 [GitHub 离线验证指南](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/verify-attestations-offline) 定期刷新信任根。接收端固定校验仓库名和 ID、工作流路径、来源分支、提交 SHA 及 GitHub 托管的 Runner。换仓库或重命名工作流要单独审核并更新接收端。

下列命令在 root 的 Bash 会话中执行一次。确认 `research-projects-api:live`、`:previous`、`:ci-*` 标签专供本项目使用。首次把静态目录改为软链接时有短暂切换窗口，建议在站点正式开放前完成。

```bash
set -euo pipefail
cd /opt/research-projects
dc=(docker compose --env-file .env.nginx -f compose.nginx.yaml)
web=/var/www/research-projects
test -s trusted_root.jsonl
test -s "$web/dist/index.html" && test ! -L "$web/dist" || exit 1
test ! -e "$web/releases/0-0" || exit 1
if grep -q '^RESEARCH_LIVE_API_IMAGE=' .env.nginx; then exit 1; fi
current=$(docker inspect -f '{{.Image}}' "$("${dc[@]}" ps -q api)")
docker tag "$current" localhost/research-projects-api:baseline
docker tag "$current" research-projects-api:live
printf '\nRESEARCH_LIVE_API_IMAGE=research-projects-api:live\n' >> .env.nginx
"${dc[@]}" config --quiet
install -d -m 0755 "$web/releases"
mv -T "$web/dist" "$web/releases/0-0"
ln -sT "$web/releases/0-0" "$web/dist"
curl -fsS http://127.0.0.1:18001/api/health
```

`RESEARCH_LIVE_API_IMAGE` 仅覆盖 API。管理工具仍使用初装时受控的 `RESEARCH_API_IMAGE` 或默认本地镜像，避免让自动发布的应用镜像获得数据库所有者权限。

首次准备基准镜像时，确认 `backend/Dockerfile` 和 `backend/requirements.txt` 与构建该镜像的版本一致。Runner 仍然完整构建并测试 API。为减少跨境传输量，签名包仅含版本、静态文件、后端应用源码和上述两个文件。服务器逐字节比对这两个文件，然后用本机基准镜像和固定的 `deploy/update.Dockerfile` 离线替换应用层。上传的 Dockerfile 仅用于比对，禁止执行。

若依赖或镜像构建方式变动，自动更新会在切换服务前停止。在可信机器构建、测试并通过运维通道导入新的完整 API 镜像，审核更新脚本的兼容性，保留旧基准镜像标签和对应文件。将新镜像标记为 `localhost/research-projects-api:baseline`，同步服务器上的两份比对文件，再手动运行工作流。定期更新基准镜像以获取安全修复。

在 SSH 用户的 `~/.ssh/authorized_keys` **追加**一行受限公钥，保留原有运维入口。替换末尾的公钥占位符，禁止单独追加裸公钥。下例适用于已有免密 sudo 的运维账号。不要为此授予新账号完整 sudo 权限。

```text
restrict,command="test \"$SSH_ORIGINAL_COMMAND\" = release && exec /usr/bin/sudo -n /usr/bin/env -i HOME=/root PATH=/opt/research-projects/bin:/usr/local/bin:/usr/bin:/bin /usr/bin/python3 -I /opt/research-projects/deploy/receive.py" ssh-ed25519 替换为专用公钥数据 research-projects-production
```

### 启用与故障处理

确认默认分支已经包含工作流，构建通过，服务器已就绪。设置仓库变量 `DEPLOY_ENABLED=true`，在 Actions → Check and deploy → Run workflow 选择 `main` 验证。若工作流已运行但部署任务跳过，检查开关、分支保护和仓库名。停用开关只阻止后续发布，紧急吊销需移除服务器上对应的受限公钥。

- 发布任务串行执行。接收端在校验签名后按工作流运行序号和尝试次数拒绝旧包，离线构建新应用镜像后先备份再切换。仅用 `--no-deps --no-build` 更新 API。数据库迁移、Nginx 配置和证书变更仍由管理员独立处理。
- API 健康和邀请码检查通过后才原子切换 `dist`。失败时保留旧前端并尝试恢复旧 API。若中断或恢复失败，核对 `dist` 指向和容器状态，将 `research-projects-api:previous` 重新标记为 `research-projects-api:live` 并单独重建 API。先确认标签对应正确版本。不要重放初始化脚本。
- 每次发布后验证原网站、新站首页和 `/api/health`。观察磁盘用量，按需人工清理本项目已确认不再需要的旧版本目录和 `:ci-*` 标签，保留当前及回退版本。不得全局清理 Docker 资源。
