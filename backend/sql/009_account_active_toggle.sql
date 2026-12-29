-- Back up before upgrading. Safe to re-run; rolling back to the previous API
-- version leaves this function unused while keeping existing active/reset checks.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION set_researcher_account_active(
    p_admin_id BIGINT, p_account_id BIGINT, p_researcher_id BIGINT, p_is_active BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.app_users
                   WHERE id = p_admin_id AND role = 'admin' AND is_active)
       OR p_is_active IS NULL THEN
        RETURN FALSE;
    END IF;
    -- Serialize with password resets and self-service changes for the same account.
    PERFORM pg_advisory_xact_lock(p_account_id);
    UPDATE public.app_users
    SET is_active = p_is_active,
        updated_at = now(),
        reset_version = reset_version + 1
    WHERE id = p_account_id
      AND researcher_id = p_researcher_id
      AND role = 'researcher'
      AND is_active IS DISTINCT FROM p_is_active;
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION set_researcher_account_active(BIGINT, BIGINT, BIGINT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_researcher_account_active(BIGINT, BIGINT, BIGINT, BOOLEAN) TO research_app;

COMMIT;
