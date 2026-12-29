BEGIN;

INSERT INTO departments (code, name, office, description) VALUES
    ('XXGL', '信息管理系', '管理楼 305', '负责信息管理与数据科学相关科研项目'),
    ('GSGC', '工商管理系', '管理楼 402', '负责工商管理与组织治理相关科研项目'),
    ('GJMY', '国际商务系', '管理楼 215', '负责国际商务与贸易相关科研项目'),
    ('GJSH', '公共管理系', '管理楼 316', '负责公共政策与社会治理相关科研项目')
ON CONFLICT (code) DO NOTHING;

INSERT INTO researchers (employee_no, name, department_id, title, email, phone, joined_at)
SELECT seed.employee_no, seed.name, department.id, seed.title, seed.email, seed.phone, seed.joined_at
FROM (VALUES
    ('XXGL2021001', '林知远', '信息管理系', '教授', 'lin@example.edu.cn', '13800001001', DATE '2021-09-01'),
    ('XXGL2021002', '周若溪', '信息管理系', '副教授', 'zhou@example.edu.cn', '13800001002', DATE '2021-09-01'),
    ('GSGC2020001', '陈一诺', '工商管理系', '教授', 'chen@example.edu.cn', '13800001003', DATE '2020-03-15'),
    ('GSGC2022001', '许明礼', '工商管理系', '讲师', 'xu@example.edu.cn', '13800001004', DATE '2022-08-20'),
    ('GJMY2020001', '顾清和', '国际商务系', '副教授', 'gu@example.edu.cn', '13800001005', DATE '2020-09-01'),
    ('GJSH2023001', '宋予安', '公共管理系', '讲师', 'song@example.edu.cn', '13800001006', DATE '2023-07-01')
) AS seed(employee_no, name, department_name, title, email, phone, joined_at)
JOIN departments AS department ON department.name = seed.department_name
ON CONFLICT (employee_no) DO NOTHING;

INSERT INTO projects (
    project_no, name, department_id, leader_id, start_date, end_date,
    main_member_count, commissioning_org, project_type, level, discipline,
    contract_url, budget
)
SELECT seed.project_no, seed.name, department.id, researcher.id, seed.start_date, seed.end_date,
       seed.member_count, seed.commissioning_org, seed.project_type, seed.level,
       seed.discipline, seed.contract_url, seed.budget
FROM (VALUES
    ('202503010001', '高校科研成果数据治理与知识服务平台研究', '信息管理系', 'XXGL2021001', DATE '2025-03-01', DATE '2027-02-28', 8, '合肥市科学技术协会', '纵向', '省部级', '信息资源管理', '', 28.50::NUMERIC),
    ('202504120001', '中小企业数字化转型成熟度评价体系研究', '工商管理系', 'GSGC2020001', DATE '2025-04-12', DATE '2026-12-31', 6, '安徽省经济研究中心', '横向', '省部级', '工商管理', '', 18.00::NUMERIC),
    ('202505200001', '跨境电商供应链韧性提升路径分析', '国际商务系', 'GJMY2020001', DATE '2025-05-20', DATE '2028-05-19', 7, '合肥市商务局', '纵向', '市级', '国际商务', '', 12.80::NUMERIC),
    ('202506150001', '城市社区公共服务协同治理机制研究', '公共管理系', 'GJSH2023001', DATE '2025-06-15', DATE '2026-10-31', 5, '合肥市蜀山区人民政府', '横向', '市级', '公共管理', '', 9.60::NUMERIC),
    ('202509010001', '数据要素市场化配置机制研究', '信息管理系', 'XXGL2021002', DATE '2025-09-01', DATE '2027-08-31', 9, '安徽省教育厅', '纵向', '省部级', '数字经济', '', 35.00::NUMERIC),
    ('202510100001', '国有企业创新绩效评价与提升策略', '工商管理系', 'GSGC2022001', DATE '2025-10-10', DATE '2026-09-30', 5, '安徽省国资委', '横向', '市级', '工商管理', '', 16.20::NUMERIC),
    ('202601150001', '人工智能赋能高校科研管理流程优化', '信息管理系', 'XXGL2021001', DATE '2026-01-15', DATE '2027-12-31', 7, '校级科研发展基金', '纵向', '校级', '教育管理', '', 6.00::NUMERIC),
    ('202602050001', '县域营商环境与民营经济发展研究', '公共管理系', 'GJSH2023001', DATE '2026-02-05', DATE '2027-02-04', 6, '合肥市发展改革委', '纵向', '市级', '公共管理', '', 14.50::NUMERIC)
) AS seed(project_no, name, department_name, employee_no, start_date, end_date, member_count,
          commissioning_org, project_type, level, discipline, contract_url, budget)
JOIN departments AS department ON department.name = seed.department_name
JOIN researchers AS researcher ON researcher.employee_no = seed.employee_no
ON CONFLICT (project_no) DO NOTHING;

INSERT INTO closures (project_no, actual_end_date, completion_summary, audit_status, report_url, grade, evaluation)
VALUES
    ('202506150001', DATE '2026-10-20', '完成社区走访、服务需求分析与协同治理案例评估。', 'pass', '', '优', '形成社区协同治理机制分析报告。'),
    ('202510100001', DATE '2026-09-25', '完成企业访谈与创新绩效指标体系构建。', 'pending', '', NULL, '已提交结题材料，等待经费审计审核。')
ON CONFLICT (project_no) DO NOTHING;

COMMIT;
