-- Incremental migration for existing databases:
-- 1. Replace admin/viewer roles with admin/researcher bound to researchers.
-- 2. Add per-department automatic employee number generation and SECURITY DEFINER registration.
-- 3. Upgrade closures.audit_passed (3-state) to closures.audit_status (4-state: NULL/pending/pass/fail)
--    and update audit_history constraints and trigger.
--
-- IMPORTANT: Take a pg_dump backup before running this script on a live database.

BEGIN;

-- 1. Per-department employee number counter & generator
CREATE TABLE IF NOT EXISTS researcher_no_counters (
    department_id BIGINT NOT NULL REFERENCES departments(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    reg_year INTEGER NOT NULL CHECK (reg_year BETWEEN 2000 AND 9999),
    last_value INTEGER NOT NULL CHECK (last_value BETWEEN 0 AND 9999),
    PRIMARY KEY (department_id, reg_year)
);

CREATE OR REPLACE FUNCTION next_employee_no(p_department_id BIGINT)
RETURNS VARCHAR(20)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    dept_code VARCHAR(20);
    prefix VARCHAR(12);
    shanghai_year INTEGER := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Shanghai'))::INTEGER;
    next_value INTEGER;
    candidate VARCHAR(20);
BEGIN
    SELECT code INTO dept_code
    FROM public.departments
    WHERE id = p_department_id
    FOR SHARE;

    IF dept_code IS NULL THEN
        RAISE EXCEPTION '所选部门不存在'
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    prefix := left(upper(btrim(dept_code)), 12);

    LOOP
        INSERT INTO public.researcher_no_counters (department_id, reg_year, last_value)
        VALUES (p_department_id, shanghai_year, 1)
        ON CONFLICT (department_id, reg_year) DO UPDATE
            SET last_value = public.researcher_no_counters.last_value + 1
            WHERE public.researcher_no_counters.last_value < 9999
        RETURNING last_value INTO next_value;

        IF next_value IS NULL THEN
            RAISE EXCEPTION '该部门当年工号流水已达上限';
        END IF;

        candidate := prefix || shanghai_year::TEXT || lpad(next_value::TEXT, 3, '0');
        EXIT WHEN NOT EXISTS (
            SELECT 1 FROM public.researchers WHERE employee_no = candidate
        );
    END LOOP;

    RETURN candidate;
END;
$$;

REVOKE ALL ON FUNCTION next_employee_no(BIGINT) FROM PUBLIC;

-- 2. Upgrade app_users to admin / researcher with researcher_id binding
ALTER TABLE app_users
    ALTER COLUMN role TYPE VARCHAR(16);

ALTER TABLE app_users
    ADD COLUMN IF NOT EXISTS researcher_id BIGINT UNIQUE REFERENCES researchers(id) ON UPDATE CASCADE ON DELETE RESTRICT;

DELETE FROM app_users WHERE role = 'viewer';

DO $$
DECLARE
    constraint_record RECORD;
BEGIN
    FOR constraint_record IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.app_users'::regclass
          AND contype = 'c'
          AND conname IN ('app_users_role_check', 'app_users_username_check', 'app_users_role_researcher_match')
    LOOP
        EXECUTE format('ALTER TABLE public.app_users DROP CONSTRAINT %I', constraint_record.conname);
    END LOOP;
END;
$$;

ALTER TABLE app_users
    ADD CONSTRAINT app_users_username_check CHECK (btrim(username) <> ''),
    ADD CONSTRAINT app_users_role_check CHECK (role IN ('admin', 'researcher')),
    ADD CONSTRAINT app_users_role_researcher_match CHECK (
        (role = 'admin' AND researcher_id IS NULL)
        OR (role = 'researcher' AND researcher_id IS NOT NULL)
    );

CREATE OR REPLACE FUNCTION register_researcher_account(
    p_username VARCHAR(50),
    p_password_hash VARCHAR(255),
    p_name VARCHAR(30),
    p_department_id BIGINT,
    p_title VARCHAR(40),
    p_email VARCHAR(254) DEFAULT '',
    p_phone VARCHAR(30) DEFAULT ''
)
RETURNS TABLE (
    user_id BIGINT,
    username VARCHAR(50),
    role VARCHAR(16),
    researcher_id BIGINT,
    researcher_name VARCHAR(30),
    employee_no VARCHAR(20),
    department_id BIGINT,
    department_name VARCHAR(60)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_employee_no VARCHAR(20);
    v_researcher_id BIGINT;
    v_user_id BIGINT;
    v_department_name VARCHAR(60);
    v_joined_at DATE := (now() AT TIME ZONE 'Asia/Shanghai')::DATE;
BEGIN
    SELECT d.name INTO v_department_name
    FROM public.departments AS d
    WHERE d.id = p_department_id;

    IF v_department_name IS NULL THEN
        RAISE EXCEPTION '所选部门不存在'
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_employee_no := public.next_employee_no(p_department_id);

    INSERT INTO public.researchers (
        employee_no, name, department_id, title, email, phone, joined_at
    ) VALUES (
        v_employee_no, btrim(p_name), p_department_id, btrim(p_title),
        COALESCE(btrim(p_email), ''), COALESCE(btrim(p_phone), ''), v_joined_at
    )
    RETURNING id INTO v_researcher_id;

    INSERT INTO public.app_users (username, password_hash, role, researcher_id, is_active)
    VALUES (btrim(p_username), p_password_hash, 'researcher', v_researcher_id, TRUE)
    RETURNING id INTO v_user_id;

    RETURN QUERY
    SELECT v_user_id, btrim(p_username)::VARCHAR(50), 'researcher'::VARCHAR(16),
           v_researcher_id, btrim(p_name)::VARCHAR(30), v_employee_no,
           p_department_id, v_department_name;
END;
$$;

REVOKE ALL ON FUNCTION register_researcher_account(
    VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, VARCHAR, VARCHAR
) FROM PUBLIC;

-- 3. Upgrade closures.audit_passed -> closures.audit_status (NULL / pending / pass / fail)
DROP TRIGGER IF EXISTS closures_audit_status_history ON closures;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'closures' AND column_name = 'audit_passed'
    ) THEN
        ALTER TABLE public.closures
            ADD COLUMN IF NOT EXISTS audit_status VARCHAR(10);

        UPDATE public.closures
        SET audit_status = CASE
            WHEN audit_passed IS TRUE THEN 'pass'
            WHEN audit_passed IS FALSE THEN 'fail'
            ELSE 'pending'
        END
        WHERE audit_status IS NULL;

        ALTER TABLE public.closures
            DROP CONSTRAINT IF EXISTS closures_pass_requires_date,
            DROP CONSTRAINT IF EXISTS closures_fail_clears_conclusion,
            DROP CONSTRAINT IF EXISTS closures_not_empty,
            DROP CONSTRAINT IF EXISTS closures_audit_status_check;

        ALTER TABLE public.closures
            DROP COLUMN audit_passed;
    END IF;
END;
$$;

ALTER TABLE closures
    DROP CONSTRAINT IF EXISTS closures_audit_status_check,
    DROP CONSTRAINT IF EXISTS closures_pass_requires_date,
    DROP CONSTRAINT IF EXISTS closures_fail_clears_conclusion,
    DROP CONSTRAINT IF EXISTS closures_not_empty;

ALTER TABLE closures
    ADD CONSTRAINT closures_audit_status_check CHECK (
        audit_status IS NULL OR audit_status IN ('pending', 'pass', 'fail')
    ),
    ADD CONSTRAINT closures_pass_requires_date CHECK (
        audit_status IS DISTINCT FROM 'pass' OR actual_end_date IS NOT NULL
    ),
    ADD CONSTRAINT closures_fail_clears_conclusion CHECK (
        audit_status IS DISTINCT FROM 'fail' OR (actual_end_date IS NULL AND grade IS NULL)
    ),
    ADD CONSTRAINT closures_not_empty CHECK (
        actual_end_date IS NOT NULL
        OR audit_status IS NOT NULL
        OR grade IS NOT NULL
        OR btrim(completion_summary) <> ''
        OR btrim(evaluation) <> ''
        OR btrim(report_url) <> ''
    );

-- 4. Update audit_history check constraints & trigger
DO $$
DECLARE
    constraint_record RECORD;
BEGIN
    FOR constraint_record IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.audit_history'::regclass
          AND contype = 'c'
    LOOP
        EXECUTE format('ALTER TABLE public.audit_history DROP CONSTRAINT %I', constraint_record.conname);
    END LOOP;
END;
$$;

ALTER TABLE audit_history
    ADD CONSTRAINT audit_history_old_status_check CHECK (old_status IN ('未申请', '待审', '通过', '未通过')),
    ADD CONSTRAINT audit_history_new_status_check CHECK (new_status IN ('未申请', '待审', '通过', '未通过'));

CREATE OR REPLACE FUNCTION record_audit_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    old_value VARCHAR(8);
    new_value VARCHAR(8);
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.audit_status IS NULL THEN
            RETURN NEW;
        END IF;
        old_value := '未申请';
        new_value := CASE NEW.audit_status
            WHEN 'pending' THEN '待审'
            WHEN 'pass' THEN '通过'
            WHEN 'fail' THEN '未通过'
        END;
    ELSE
        IF NEW.audit_status IS NOT DISTINCT FROM OLD.audit_status THEN
            RETURN NEW;
        END IF;
        old_value := CASE OLD.audit_status
            WHEN 'pending' THEN '待审'
            WHEN 'pass' THEN '通过'
            WHEN 'fail' THEN '未通过'
            ELSE '未申请'
        END;
        new_value := CASE NEW.audit_status
            WHEN 'pending' THEN '待审'
            WHEN 'pass' THEN '通过'
            WHEN 'fail' THEN '未通过'
            ELSE '未申请'
        END;
    END IF;

    INSERT INTO public.audit_history (project_no, old_status, new_status)
    VALUES (NEW.project_no, old_value, new_value);
    RETURN NEW;
END;
$$;

CREATE TRIGGER closures_audit_status_history
AFTER INSERT OR UPDATE OF audit_status ON closures
FOR EACH ROW EXECUTE FUNCTION record_audit_status_change();

-- 5. Update least-privilege grants for research_app if present
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'research_app') THEN
        REVOKE INSERT ON public.researchers FROM research_app;
        GRANT SELECT, UPDATE ON public.researchers TO research_app;
        GRANT EXECUTE ON FUNCTION public.register_researcher_account(
            VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, VARCHAR, VARCHAR
        ) TO research_app;
    END IF;
END;
$$;

COMMIT;
