# 任务 3 运行验收记录

验证日期为 2026 年 11 月 22 日。应用连接 Windows Docker Desktop 上的 PostgreSQL 18.6，开发服务运行于 WSL。演示项目及科研人员为课程用虚构数据。

## 系统功能

| 场景 | 实测结果 |
| --- | --- |
| 登录与退出 | 管理员、只读账号分别登录成功。未登录读取业务接口返回 `401`，退出后再次读取也返回 `401`。 |
| 项目维护 | 管理员从浏览器创建项目并填写结题数据。API 验证了跨部门负责、按项目编号查询、仅修改经费字段、拒绝早于开始日期的计划结束日期。 |
| 多表查询 | 台账显示项目、部门和负责人，详情显示结题字段与审计历史。打开并关闭详情后保留台账搜索条件。 |
| 只读权限 | 只读账号可以查看台账，页面提供查看入口。API 拒绝该账号新增项目和保存结题，两次均返回 `403`。 |
| 触发器 | 通过 API 录入审计通过后记录待审到通过，再修改为未通过后记录通过到未通过。重复保存原状态时记录数保持原样。 |
| 桌面与手机 | Chrome 使用 1440 × 1000 和 390 × 844 两种视口。桌面核对图表、筛选和抽屉，手机核对总览、列表卡片及详情。 |

## 数据库验收

从 `information_schema.columns` 核对，部门、科研人员、科研项目、结题记录分别有 7、10、15、9 个属性。应用数据库角色可查询审计历史，历史写入权限由触发器持有。登录账号由管理命令维护。

项目台账可通过下列关联查询核对部门、负责人和审计状态。`p.department_id` 与 `r.department_id` 表达不同事实，支持跨部门负责。

```sql
SELECT p.project_no, p.name, d.name AS project_department,
       r.name AS leader, p.budget, c.audit_passed
FROM projects AS p
JOIN departments AS d ON d.id = p.department_id
JOIN researchers AS r ON r.id = p.leader_id
LEFT JOIN closures AS c ON c.project_no = p.project_no
ORDER BY p.project_no DESC;
```

在 SQL 客户端对演示项目 `202611220001` 开启事务，将审计状态从未通过修改为通过。查询 `audit_history` 时新增一条对应记录。回滚后确认记录条数回到更新前，说明状态和历史一起回滚。

```sql
BEGIN;
UPDATE closures SET audit_passed = TRUE
WHERE project_no = '202611220001';
SELECT project_no, old_status, new_status, changed_at
FROM audit_history WHERE project_no = '202611220001'
ORDER BY id DESC;
ROLLBACK;
```

使用 `pg_dump` 和 `pg_restore` 在独立临时库完成恢复验证。测试快照的项目、结题、审计历史条数分别为 9、3、3，恢复后条数和触发器状态与备份源一致。此快照生成后，本机库又录入了一条用于浏览器验收的项目。

## 部署验收

在本机隔离的 Docker Compose 环境构建 API 和 Caddy 镜像，初始化独立数据库并通过管理命令创建账号。验证了 Caddy 的 `/api` 转发、SPA 路径刷新、登录及 8 条初始项目的读取。真实云服务器的域名解析和 HTTPS 证书在部署时验收。

## 界面截图

| 截图 | 可用于报告的内容 |
| --- | --- |
| [登录](evidence/01-login.png) | 应用入口 |
| [科研总览](evidence/02-overview.png) | 经费、项目和部门统计 |
| [项目台账](evidence/03-ledger.png) | 多表数据和组合筛选 |
| [项目详情及审计记录](evidence/04-project-detail.png) | 结题信息和自动写入的状态变化 |
| [只读账号](evidence/05-viewer.png) | 只读角色界面 |
| [手机总览](evidence/06-mobile.png) | 窄屏统计页面 |
| [结题表单](evidence/07-closure-form.png) | 管理员录入结题和审计结果 |
| [手机台账](evidence/08-mobile-ledger.png) | 可点击项目卡片 |
| [手机详情](evidence/09-mobile-detail.png) | 窄屏项目详情 |

## 2026 年 12 月 5 日后端复验

使用独立 PostgreSQL 18.6 实例，依次执行建表、演示数据和授权脚本，通过账号命令创建管理员和只读账号。部门、人员、项目、结题、审计历史分别有 7、10、15、9、5 个属性。现有开发库通过 Uvicorn 的 HTTP 健康检查，本轮写入均在隔离实例内完成。

| 场景 | 实测结果 |
| --- | --- |
| 登录和权限 | 首尾有空格的密码按原样登录，裁掉空格后返回 `401`。退出后读取返回 `401`，来源不匹配和只读账号写入返回 `403`。应用数据库角色无权直接写入审计历史、修改账号或删除项目。 |
| 多表维护 | 管理员新增及编辑部门、人员、项目及结题数据，项目详情正确显示其他部门的负责人。重复部门代码返回 `409`，不存在的负责人及早于开始日期的计划结束日期返回 `422`。 |
| 项目编号 | 同一批次 8 个并发创建请求均成功，返回同一天的不同流水编号。 |
| 结题与审计 | 待审、通过、未通过、回到待审的变更返回对应的有序历史。重复保存通过未新增历史。用 SQL 更新审计状态后执行回滚，状态和新增历史均撤销。 |
| 台账和总览 | 项目编号、部门、级别与审计状态可组合筛选，超大页码返回空列表及总数，含空字符的查询返回 `422`。在同一请求的两次查询之间提交新项目，台账条目和总数一致，总览合计和分组也一致。 |

## 2026 年 12 月 26 日第二次过程材料复验

源码基线为 `11bb243`。在 WSL 的独立 PostgreSQL 16.16 实例执行建表、演示数据和应用角色授权脚本。FastAPI 以应用角色连接，前端经 Vite 代理访问 API。浏览器使用 Chromium。

| 场景 | 实测结果 |
| --- | --- |
| 初始化与结构核对 | 导入后共 4 个部门、6 名科研人员、8 个项目、2 条结题记录和 1 条审计历史。总览经费合计 140.60 万元。数据库目录显示五张业务表分别有 7、10、15、9、5 个属性。 |
| 关联录入与查询 | 新增项目 `202612260001`，由公共管理系人员负责，归属信息管理系。经费从 8.50 万元修改为 9.25 万元。按编号、部门与级别组合筛选返回 1 条。结束日期倒置及负责人不存在均返回 `422`。 |
| 并发编号 | 8 个并发新增请求全部成功，编号范围为 `202612260002` 至 `202612260009`，互不重复。 |
| 审计触发器 | 依次保存待审、通过、再次通过、未通过、待审，累计历史为 0、1、1、2、3 条。另一个项目首次登记为通过，生成 1 条待审到通过的历史。 |
| 事务回滚 | SQL 事务内更新审计状态，历史由 3 条增到 4 条。回滚后状态恢复为待审，历史恢复为 3 条。 |
| 权限 | 未登录读取返回 `401`。只读用户可以查询，新增项目及保存结题均返回 `403`。应用数据库角色可读审计历史，且无直接插入历史或删除项目的权限。 |
| 浏览器联调 | 管理员登录后按项目编号筛选台账，打开项目详情，确认经费 9.25 万元并核对全部 3 条审计历史。 |

## 2026 年 12 月 28 日用户系统与四态经费审计复验

源码基线为 `ebc9741`（用户系统与四态经费审计改造）及 `42fa305`（日历组件 UTC/纯整数切月修复）。先在完全隔离的临时 PostgreSQL 18 容器上完成全量初始化、旧库增量迁移和全流程 HTTP 集成验证，再对本机 `research_projects` 库执行 `pg_dump` 备份与无损迁移。

| 场景 | 实测结果 |
| --- | --- |
| 自动化回归与构建 | 后端 `unittest` 15/15 全部通过、`compileall` 通过；前端 `tsc --noEmit` 与 `vite build` 0 错误通过；`compose.yaml` 配置校验通过。 |
| 全新初始化与最小权限 | 在临时 PostgreSQL 18 依次执行 `001_schema.sql`、`002_seed.sql`、`003_app_grants.sql`。验证 `research_app` 直插 `app_users` 与 `researchers` 均被 PostgreSQL 拒绝，经 `register_researcher_account(...)` 并发安全生成工号 `XXGL2026001`、`XXGL2026002`、`GSGC2026001`。 |
| 增量迁移与幂等性 | 基于改造前脚本构造旧库并写入 `admin`/`viewer` 账号与结题记录，连续执行两次 `004_user_system_and_audit_status.sql` 均成功：自动清理旧 `viewer` 账号，回填 `audit_status`，原有项目与 `audit_history` 无损保留。 |
| 四态触发器与回滚 | 草稿（`audit_status IS NULL`）不写历史；依次流转 `NULL -> pending -> pass -> fail -> pending`（含重复保存 `pending`），历史精确记录 4 条：`未申请 -> 待审 -> 通过 -> 未通过 -> 待审`；事务回滚后状态与历史同步撤销。 |
| 双角色全流程 HTTP 集成 | 验证科研人员自助注册与自动分配工号、部门与人员写接口 `403`、新建项目强制本人负责且默认审计状态为空、提交待审计后锁定基本信息、管理员换部门保持工号不变、管理员禁止跳过待审计直接判通过（`422`）、`pending -> pass -> fail` 审核以及科研人员打回重提全链路。 |
| 本机库无损升级 | 对本机 `research_projects` 完成 `pg_dump -F c` 备份并通过 `pg_restore --list` 校验，随后执行 `004_user_system_and_audit_status.sql`：10 个项目、6 名科研人员、5 条结题与 9 条审计历史全部保留；为 6 名既有科研人员绑定 `r2020003`～`r2023006` 登录账号并验证本机 `/api/auth/login` 与 Vite `/api` 代理正常。 |

更新后的四态审计关联查询与触发器验收 SQL 如下：

```sql
SELECT p.project_no, p.name, d.name AS project_department,
       r.employee_no, r.name AS leader, p.budget,
       COALESCE(c.audit_status, 'none') AS audit_status
FROM projects AS p
JOIN departments AS d ON d.id = p.department_id
JOIN researchers AS r ON r.id = p.leader_id
LEFT JOIN closures AS c ON c.project_no = p.project_no
ORDER BY p.project_no DESC;
```

```sql
BEGIN;
UPDATE closures SET audit_status = 'pass', actual_end_date = DATE '2026-10-20'
WHERE project_no = '202510100001';
SELECT project_no, old_status, new_status, changed_at
FROM audit_history WHERE project_no = '202510100001'
ORDER BY id DESC;
ROLLBACK;
```

> 说明：上方 2026 年 11 月的 `evidence/*.png` 为初始版本截图；如需在最终报告中展示新版注册页、双角色权限和四态分布，请在本机浏览器实际运行页面重新截取并替换。
