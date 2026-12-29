-- Back up before upgrading. Earlier application versions can run with these
-- additions, but ignore web invite changes and session revocations on rollback.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS reset_version BIGINT NOT NULL DEFAULT 0;

-- No row means the initial environment setting still applies.
CREATE TABLE IF NOT EXISTS registration_settings (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    invite_hash VARCHAR(255) NOT NULL CHECK (btrim(invite_hash) <> ''),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION reset_researcher_password(
    p_admin_id BIGINT, p_account_id BIGINT, p_researcher_id BIGINT, p_hash VARCHAR
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.app_users
                   WHERE id = p_admin_id AND role = 'admin' AND is_active)
       OR p_hash IS NULL OR btrim(p_hash) = '' THEN
        RETURN FALSE;
    END IF;
    -- Serialize with self-service changes for the same account.
    PERFORM pg_advisory_xact_lock(p_account_id);
    UPDATE public.app_users
    SET password_hash = p_hash, updated_at = now(), reset_version = reset_version + 1
    WHERE id = p_account_id AND researcher_id = p_researcher_id
      AND role = 'researcher' AND is_active;
    RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION set_registration_invite(p_admin_id BIGINT, p_hash VARCHAR)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.app_users
                   WHERE id = p_admin_id AND role = 'admin' AND is_active)
       OR p_hash IS NULL OR btrim(p_hash) = '' THEN
        RETURN FALSE;
    END IF;
    -- Share the registration lock so an old code cannot be used after rotation.
    PERFORM pg_advisory_xact_lock(18276, 1);
    INSERT INTO public.registration_settings (invite_hash) VALUES (p_hash)
    ON CONFLICT (singleton) DO UPDATE
        SET invite_hash = EXCLUDED.invite_hash, updated_at = now();
    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION reset_researcher_password(BIGINT, BIGINT, BIGINT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION set_registration_invite(BIGINT, VARCHAR) FROM PUBLIC;

GRANT SELECT ON registration_settings TO research_app;
GRANT EXECUTE ON FUNCTION reset_researcher_password(BIGINT, BIGINT, BIGINT, VARCHAR) TO research_app;
GRANT EXECUTE ON FUNCTION set_registration_invite(BIGINT, VARCHAR) TO research_app;

COMMIT;
