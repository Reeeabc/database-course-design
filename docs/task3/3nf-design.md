# 任务三：科研项目管理数据库设计

## 原始关系与设计目标

指导书第 72 张表为“科研项目基本情况表”（ResearchProjects_Info）。原表同时保存部门名称、负责人信息、项目基本信息和结题评价。本设计将部门与人员档案独立维护，将项目基本信息和结题记录分开存储，并以主键、外键保持关联。

本说明按最终实现中的 9 张表撰写：`departments`、`researchers`、`researcher_no_counters`、`project_no_counters`、`projects`、`closures`、`audit_history`、`app_users` 及 `registration_settings`（其中 `project_no_counters` 和 `registration_settings` 无外键依赖，E-R 图中仅绘出存在外键关联的 7 个实体）。实现 DDL（[001_schema.sql](../../backend/sql/001_schema.sql)）是字段名和约束的最终依据。可用的报告截图请另存到 evidence/，不要用示意图冒充实际运行证据。

## 函数依赖与 3NF 推导

原始数据中的主要决定关系如下：

- ProjectID 决定项目名称、部门、负责人、项目日期、人数、委托单位、类型、级别、学科、合同、经费与结题信息。
- DepartmentID 决定部门代码、部门名称、办公地点和简介。
- ResearcherID 决定工号、姓名、所属部门、职称和联系方式。
- ProjectID 决定该项目的结题日期、任务完成情况、经费审计、结题报告与结题评价。

如果把部门描述和负责人档案放在每条项目记录中，同一部门或人员的资料会被重复保存。部门名称或人员档案变更时需要修改多条项目记录，容易发生更新异常。拆分部门、人员关系后，项目记录只保存相应外键。结题状态与评价独立存储，允许在项目尚未结题时保留空值，同时由外键保证结题记录对应实际项目。

关系模式及主键如下：

| 关系 | 主键 | 外键及主要职责 |
| --- | --- | --- |
| departments | id | 保存部门代码、名称、办公地点和简介 |
| researchers | id | department_id 引用 departments.id，保存科研人员档案；工号在注册时按部门自动生成且终身不变 |
| researcher_no_counters | (department_id, reg_year) | department_id 引用 departments.id，按部门与年份并发安全生成科研人员工号流水 |
| project_no_counters | project_day | 无外键，按上海日期并发安全生成 12 位项目编号日流水（由 `next_project_no()` 原子维护） |
| projects | project_no | department_id 引用 departments.id；leader_id 引用 researchers.id；保存项目业务字段 |
| closures | project_no | project_no 引用 projects.project_no；保存项目结题与四态审计状态（空/待审/通过/未通过） |
| audit_history | id | project_no 引用 projects.project_no；保存审计状态变更记录 |
| app_users | id | researcher_id 唯一引用 researchers.id；保存登录名、密码摘要、角色（admin/researcher）、启用状态和密码重置版本 |
| registration_settings | singleton | 仅允许一条注册配置，保存邀请码摘要和修改时间 |

各关系的主键决定该行的非键属性，避免以非键属性决定同一关系中的其他非键属性，因此全部关系均满足 3NF（且均满足 BCNF）：

- 项目归属部门与负责人所属部门是两个独立事实，由各自外键表达，不限制负责人必须来自项目归属部门；科研人员调换部门时仅更新 `researchers.department_id`，注册时按部门生成的 `employee_no` 保持不变，避免级联更新异常。
- `researcher_no_counters` 以 `(department_id, reg_year)` 为复合主键，非主属性 `last_value` 完全函数依赖于整个复合主键，满足 2NF/3NF。
- `app_users` 通过唯一外键 `researcher_id` 与 `researchers` 建立 `0..1 : 1` 绑定，并通过检查约束保证管理员无绑定、科研人员必绑定。
- `audit_history` 为独立事件日志表，唯一非平凡函数依赖为 `id -> (project_no, old_status, new_status, changed_at)`；将状态域扩展为四态（增加 `'未申请'`）仅改变属性取值域，不产生任何传递函数依赖，仍严格满足 3NF / BCNF。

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
- 科研人员可浏览全站信息、在个人中心维护本人联系电话与电子邮箱及修改本人密码；可新建本人负责的项目、在未提交待审（`NULL`）或被驳回（`fail`）状态下编辑本人项目基本信息，并提交或重提结题申请（仅允许 `未申请 / 待审计`，`grade` 与 `evaluation` 对科研人员只读）。系统内不提供直接新增人员入口，统一通过未登录页面注册。
- 管理员不可注册，由数据库所有者通过 `app.accounts` 命令行发放，支持在账号设置弹窗修改本人密码（12–512 位）；可编辑部门、已有科研人员及全部项目信息，并对已提交为 `待审计` 的项目审核为 `已通过` 或 `未通过`，亦可将 `已通过` 项目复核更新为 `未通过`（不可跳过待审计直接判通过）。

在账号与最小权限边界上，`research_app` 不具备 `app_users` 写权限和 `researchers` 直接插入权限；未登录页面的科研人员自助注册通过 `SECURITY DEFINER` 函数 `register_researcher_account(...)` 原子调用 `next_employee_no(department_id)` 生成 `{部门代码}{YYYY}{001}` 工号，并强制以 `role = 'researcher'` 写入关联账号，杜绝越权注册管理员；个人中心自助修改密码通过 `SECURITY DEFINER` 函数 `change_own_password(p_user_id, p_password_hash)` 仅更新已启用账号的密码摘要，避免向应用角色开放 `app_users` 直接 `UPDATE` 权限。管理员通过 `reset_researcher_password` 重置所选科研人员的密码并递增会话校验版本，通过 `set_registration_invite` 设置注册邀请码摘要。应用角色只能读取注册配置并调用受限函数。系统管理员仍仅由数据库所有者运行 `app.accounts` CLI 创建。此外，在 `projects(leader_id)` 建立索引 `projects_leader_idx`，支撑“仅看我的项目”筛选及科研人员按负责人统计查询。

## E-R 模型与报告截图

可直接在报告中插入 [E-R 图](research-projects-erd.svg)，也可编辑 [Mermaid 源文件](research-projects-erd.mmd) 并从 Mermaid CLI 或支持 Mermaid 的编辑器重新生成图形。

本机实测结果、SQL 验证语句和界面截图见[运行验收记录](verification.md)。
