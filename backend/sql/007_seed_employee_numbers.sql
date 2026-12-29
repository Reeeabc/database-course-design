-- Back up first. To reverse, swap old_no and new_no in the column list
-- and restrict the update to the IDs returned by the original run.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Only the original demo records qualify. A duplicate target number aborts
-- the whole update. Projects and accounts reference the unchanged primary key.
UPDATE researchers AS r
SET employee_no = seed.new_no, updated_at = now()
FROM (VALUES
    ('R2021001', 'XXGL2021001', '林知远', 'XXGL', DATE '2021-09-01'),
    ('R2021002', 'XXGL2021002', '周若溪', 'XXGL', DATE '2021-09-01'),
    ('R2020003', 'GSGC2020001', '陈一诺', 'GSGC', DATE '2020-03-15'),
    ('R2022004', 'GSGC2022001', '许明礼', 'GSGC', DATE '2022-08-20'),
    ('R2020005', 'GJMY2020001', '顾清和', 'GJMY', DATE '2020-09-01'),
    ('R2023006', 'GJSH2023001', '宋予安', 'GJSH', DATE '2023-07-01')
) AS seed(old_no, new_no, name, code, joined_at)
JOIN departments AS d ON d.code = seed.code
WHERE r.employee_no = seed.old_no
  AND r.name = seed.name
  AND r.department_id = d.id
  AND r.joined_at = seed.joined_at
RETURNING r.id, seed.old_no, r.employee_no;

COMMIT;
