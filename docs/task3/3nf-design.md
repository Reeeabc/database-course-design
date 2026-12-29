# 任务三：科研项目管理数据库设计

## 原始关系与设计目标

指导书第 72 张表为“科研项目基本情况表”（ResearchProjects_Info）。原表同时保存部门名称、负责人信息、项目基本信息和结题评价。本设计将部门与人员档案独立维护，将项目基本信息和结题记录分开存储，并以主键、外键保持关联。

## 数据库结构

[建表脚本](../../backend/sql/001_schema.sql)定义了 9 张表。[E-R 图](research-projects-erd.svg)上方展示 7 张表之间的外键关系，下方单列 2 张无外键的表。按用途划分，核心业务占 5 张，账号与注册占 2 张，自动编号占 2 张。

| 表名 | 主键 | 外键及用途 |
| --- | --- | --- |
| `departments` 部门 | `id` | 部门代码和名称分别唯一，保存办公地点和简介 |
| `researchers` 科研人员 | `id` | `department_id` 引用部门，工号唯一，调换部门时保持不变 |
| `projects` 科研项目 | `project_no` | `department_id` 引用项目归属部门，`leader_id` 引用科研人员 |
| `closures` 结题记录 | `project_no` | 主键同时引用项目，每个项目至多一条结题记录 |
| `audit_history` 审计历史 | `id` | `project_no` 引用项目，记录每次变更前后的状态和时间 |
| `app_users` 登录账号 | `id` | `researcher_id` 唯一引用人员档案，保存用户名、密码哈希、角色、启用状态和重置版本 |
| `registration_settings` 注册配置 | `singleton` | 无外键，至多一行，保存邀请码哈希和修改时间 |
| `researcher_no_counters` 工号流水 | `(department_id, reg_year)` | `department_id` 引用部门，按部门和注册年份分别计数 |
| `project_no_counters` 项目编号流水 | `project_day` | 无外键，按上海日期计数，生成日期加四位流水的项目编号 |

工号和登录用户名各自唯一。项目负责人和科研人员账号都通过人员主键关联，修正工号不会改变项目归属或登录用户名。管理员账号不绑定科研人员档案。

## 函数依赖与 3NF 推导

原始数据中的主要决定关系如下：

- ProjectID 决定项目名称、部门、负责人、项目日期、人数、委托单位、类型、级别、学科、合同、经费与结题信息。
- DepartmentID 决定部门代码、部门名称、办公地点和简介。
- ResearcherID 决定工号、姓名、所属部门、职称和联系方式。
- ProjectID 决定该项目的结题日期、任务完成情况、经费审计、结题报告与结题评价。

如果把部门描述和负责人档案放在每条项目记录中，同一部门或人员的资料会被重复保存。部门名称或人员档案变更时需要修改多条项目记录，容易发生更新异常。拆分部门、人员关系后，项目记录只保存相应外键。结题状态与评价独立存储，允许在项目尚未结题时保留空值，同时由外键保证结题记录对应实际项目。

在上述业务规则下，各表的非键属性依赖于候选键。以下几处依赖关系说明了拆表的原因。

- 项目归属部门与负责人所属部门是两个独立事实，由各自外键表达，不限制负责人必须来自项目归属部门；科研人员调换部门时仅更新 `researchers.department_id`，注册时按部门生成的 `employee_no` 保持不变，避免级联更新异常。
- `researcher_no_counters` 以 `(department_id, reg_year)` 为复合主键，非主属性 `last_value` 完全函数依赖于整个复合主键，满足 2NF/3NF。
- `app_users` 的 `id` 和 `username` 都是候选键。外键 `researcher_id` 允许为空且具有唯一约束，每份档案最多绑定一个账号。角色检查约束要求科研人员账号必须绑定档案，管理员账号必须留空。
- `project_no_counters` 中的日期决定当天最后一个流水号。项目编号由函数分配，项目表无需引用计数表。
- `registration_settings` 的布尔主键只能为真，因此至多保存一行。表为空时使用环境配置，管理员首次在网页设置邀请码后保存加盐哈希和修改时间。所有人共用的配置只保存一次。
- `audit_history` 为独立事件日志表，唯一非平凡函数依赖为 `id -> (project_no, old_status, new_status, changed_at)`；将状态域扩展为四态（增加 `'未申请'`）仅改变属性取值域，不产生任何传递函数依赖，仍严格满足 3NF / BCNF。

部门名称和办公地点只保存在部门表，负责人联系方式只保存在科研人员表，项目与结题属性分别由各自的项目编号决定。按上述函数依赖，非键属性对候选键没有部分依赖或传递依赖，9 张表均满足第三范式。

## 原表字段映射

| 原表字段 | 归属关系 | 映射说明 |
| --- | --- | --- |
| ProjectID | projects | 项目主键。保留年月日加四位流水规则，由数据库安全生成 |
| ProjectName | projects | 项目名称 |
| Department | departments、projects | 原部门名称归一到部门记录；项目记录保存 department_id |
| BeginDate | projects | 开始日期 |
| EndDate | projects | 计划结束日期 |
| ProjectLeader | researchers、projects | 负责人档案归一到人员记录；项目记录保存 leader_id |
| MainMembers | projects | 主要承担人数 |
| FromOrg | projects | 项目委托单位 |
| TypeProject | projects | 项目类型，横向或纵向 |
| LevelProject | projects | 项目级别 |
| Discipline | projects | 学科领域 |
| Contract_Pic | projects | 合同 URL |
| TotalMoney | projects | 经费总额，保留原单位“万元”，使用精确数值类型 |
| RealEndDate | closures | 实际结束日期 |
| CompletionTask | closures | 任务完成情况 |
| PassAudit | closures | 映射为 `audit_status` 四态：空（未申请，进行中默认）、待审（`pending`）、通过（`pass`）、未通过（`fail`） |
| ConclusionReport | closures | 结题报告 URL |
| Rank | closures | 结题评价 |
| RankContent | closures | 评价内容 |

原表的部门和负责人字段为名称，实施关系使用部门及人员外键。负责人或部门资料不应从真实姓名、机构名推断。演示数据应采用明确虚构的部门、项目和人员。

## 触发器与安全函数设计

closures 保存当前经费审计状态（`audit_status`：`NULL` 表示未申请，`pending` 表示待审，`pass` 表示通过，`fail` 表示未通过），audit_history 保存状态变化。触发器在结题记录首次进入非空审计状态时（如 `未申请 -> 待审`），或后续审计状态确实改变时（如 `待审 -> 通过`、`通过 -> 未通过`、`未通过 -> 待审`），写入项目编号、旧状态、新状态和变更时间。仅保存草稿（`NULL -> NULL`）或重复保存相同状态不新增审计历史。

历史写入和结题状态更新处于同一数据库事务中。若历史记录写入失败，原状态更新应一并回滚。报告验收应分别用应用页面和 SQL 客户端修改状态，再查询 audit_history 核对结果。

除审计历史触发器外，数据库还通过 `closures_actual_end_date_check` 和 `projects_start_date_closure_check` 两个前置触发器维护跨表日期约束，确保项目的实际结束日期（`closures.actual_end_date`）不早于项目开始日期（`projects.start_date`）；同时在 `closures` 上通过 `CHECK` 约束保证审计通过时已填实际结束日期、审计未通过时实际结束日期和等级为空（允许保留文字反馈）、未填实际结束日期时不评定结题等级，以及不写入全空结题记录。此外，在 `departments`、`researchers`、`projects`、`closures` 四张表上设置了语句级后置触发器（`*_notify_change`），调用 `notify_research_change()` 经 `pg_notify('research_changes', ...)` 仅在事务提交后推送变更主题（回滚事务不会发出通知），配合 FastAPI 的 `LISTEN` 与 SSE 接口 `/api/events` 实现多终端实时同步。

在权限与结题状态流转上，系统采用「科研人员（`researcher`） + 系统管理员（`admin`）」双角色模型：

- 项目新建后默认处于未申请审计（`audit_status IS NULL`，界面展示为 `—`）；仅当 `audit_status = 'pass'` 且 `actual_end_date IS NOT NULL` 时计为“已结题”。
- 科研人员可浏览项目、部门和人员档案，可在个人中心维护本人联系电话与电子邮箱及修改本人密码；可新建本人负责的项目、在未提交待审（`NULL`）或被驳回（`fail`）状态下编辑本人项目基本信息，并提交或重提结题申请（仅允许 `未申请 / 待审计`，`grade` 与 `evaluation` 对科研人员只读）。系统内不提供直接新增人员入口，统一通过未登录页面注册。
- 管理员不可注册，由数据库所有者通过 `app.accounts` 命令行发放，支持在账号设置弹窗修改本人密码（12–512 位）；可编辑部门、已有科研人员及全部项目信息，可删除科研项目（由外键级联清理关联结题记录和审计历史）以及无关联科研项目、科研人员和工号流水记录的部门（由外键 `ON DELETE RESTRICT` 保护），并对已提交为 `待审计` 的项目审核为 `已通过` 或 `未通过`，亦可将 `已通过` 项目复核更新为 `未通过`（不可跳过待审计直接判通过）。

### 账号管理与最小权限

常规 API 使用 `research_app`。该角色不能直接写入账号表和注册配置表，也不能直接插入科研人员档案。以下操作通过 `SECURITY DEFINER` 函数完成。

| 操作 | 数据库函数 | 约束与结果 |
| --- | --- | --- |
| 科研人员注册 | `register_researcher_account` | 调用 `next_employee_no`，在同一事务内生成工号、建立档案和科研人员账号 |
| 自助改密 | `change_own_password` | API 验证当前密码后，用当前会话的账号 ID 更新密码哈希 |
| 管理员重置密码 | `reset_researcher_password` | 仅限人员绑定匹配且已启用的科研人员账号。递增 `reset_version`，旧会话下次请求时失效 |
| 管理员启停账号 | `set_researcher_account_active` | 仅限人员绑定匹配的科研人员账号且状态确实变化。切换 `is_active` 并递增 `reset_version`，保留原密码与业务数据，旧会话不随重新启用恢复 |
| 管理员更换邀请码 | `set_registration_invite` | 与注册共用事务级咨询锁，避免使用已失效的邀请码完成注册 |

管理员重置他人密码、启停科研人员账号或修改邀请码时，系统会校验角色和管理员当前密码。密码和网页设置的邀请码均使用带随机盐的 scrypt 哈希，管理页不提供明文查询。详见[账号管理接口](../../backend/README.md#网页账号管理)。

## E-R 模型与报告截图

报告可使用[排版后的 SVG 图](research-projects-erd.svg)。[Mermaid 版本](research-projects-erd.mmd)包含相同的表、字段和关联，可单独编辑，布局由渲染器决定。

本机实测结果、SQL 验证语句和界面截图见[运行验收记录](verification.md)。
