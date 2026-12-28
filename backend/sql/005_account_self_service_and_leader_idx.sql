-- Incremental migration for existing databases:
-- 1. Add projects(leader_id) index for "my projects" filtering and leader aggregation.
-- 2. Add SECURITY DEFINER function change_own_password(p_user_id, p_password_hash) so
--    research_app can change passwords without direct UPDATE privilege on app_users.
-- 3. Grant EXECUTE on change_own_password to research_app when that role exists.
--
-- IMPORTANT: Take a pg_dump backup before running this script on a live database.
-- Rollback:
--   DROP INDEX IF EXISTS projects_leader_idx;
--   DROP FUNCTION IF EXISTS change_own_password(BIGINT, VARCHAR);

BEGIN;

CREATE INDEX IF NOT EXISTS projects_leader_idx ON projects(leader_id);

CREATE OR REPLACE FUNCTION change_own_password(
    p_user_id BIGINT,
    p_password_hash VARCHAR(255)
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF p_password_hash IS NULL OR btrim(p_password_hash) = '' THEN
        RAISE EXCEPTION '密码摘要不能为空'
            USING ERRCODE = 'check_violation';
    END IF;

    UPDATE public.app_users
    SET password_hash = p_password_hash,
        updated_at = now()
    WHERE id = p_user_id
      AND is_active = TRUE;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION change_own_password(BIGINT, VARCHAR) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'research_app') THEN
        GRANT EXECUTE ON FUNCTION public.change_own_password(BIGINT, VARCHAR) TO research_app;
    END IF;
END;
$$;

COMMIT;
