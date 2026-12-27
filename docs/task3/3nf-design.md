# 任务三：科研项目管理数据库设计

## 原始关系与设计目标

指导书第 72 张表为“科研项目基本情况表”（ResearchProjects_Info）。原表同时保存部门名称、负责人信息、项目基本信息和结题评价。本设计将部门与人员档案独立维护，将项目基本信息和结题记录分开存储，并以主键、外键保持关联。

本说明按最终实现中的 departments、researchers、projects、closures 及 audit_history 关系撰写。实现 DDL 是字段名和约束的最终依据。可用的报告截图请另存到 evidence/，不要用示意图冒充实际运行证据。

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
| projects | project_no | department_id 引用 departments.id；leader_id 引用 researchers.id；保存项目业务字段 |
| closures | project_no | project_no 引用 projects.project_no；保存项目结题与四态审计状态（空/待审/通过/未通过） |
| audit_history | id | project_no 引用 projects.project_no；保存审计状态变更记录 |
| app_users | id | researcher_id 唯一引用 researchers.id；保存登录名、密码摘要、角色（admin/researcher）和启用状态 |

各关系的主键决定该行的非键属性。部门、人员、项目和结题描述了不同业务实体，避免以非键属性决定同一关系中的其他非键属性，因此这些关系满足 3NF。项目归属部门与负责人所属部门是两个独立事实，由各自外键表达，不限制负责人必须来自项目归属部门。审计历史是独立事件记录，不参与项目的当前状态字段推导。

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

除审计历史触发器外，数据库还通过 `closures_actual_end_date_check` 和 `projects_start_date_closure_check` 两个前置触发器维护跨表日期约束，确保项目的实际结束日期（`closures.actual_end_date`）不早于项目开始日期（`projects.start_date`）；同时在 `closures` 上通过 `CHECK` 约束保证审计通过时已填实际结束日期、审计未通过时清空实际结束日期与结题评价、未填实际结束日期时不评定结题等级，以及不写入全空结题记录。

在账号与最小权限边界上，`research_app` 不具备 `app_users` 写权限和 `researchers` 直接插入权限；未登录页面的科研人员自助注册通过 `SECURITY DEFINER` 函数 `register_researcher_account(...)` 原子调用 `next_employee_no(department_id)` 生成 `{部门代码}{YYYY}{001}` 工号，并强制以 `role = 'researcher'` 写入关联账号，杜绝越权注册管理员。系统管理员仍仅由数据库所有者运行 `app.accounts` CLI 创建。

## E-R 模型与报告截图

可直接在报告中插入 research-projects-erd.svg，也可编辑 research-projects-erd.mmd 并从 Mermaid CLI 或支持 Mermaid 的编辑器重新生成图形。

本机实测结果、SQL 验证语句和界面截图见[运行验收记录](verification.md)。
