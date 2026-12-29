-- Run as the database owner after creating the research_app login role.
GRANT CONNECT ON DATABASE research_projects TO research_app;
GRANT USAGE ON SCHEMA public TO research_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON departments, projects TO research_app;
GRANT SELECT, INSERT, UPDATE ON closures TO research_app;
GRANT SELECT, UPDATE ON researchers TO research_app;
GRANT SELECT ON app_users TO research_app;
GRANT SELECT ON audit_history TO research_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO research_app;
GRANT EXECUTE ON FUNCTION next_project_no() TO research_app;
GRANT EXECUTE ON FUNCTION register_researcher_account(
    VARCHAR, VARCHAR, VARCHAR, BIGINT, VARCHAR, VARCHAR, VARCHAR
) TO research_app;
GRANT EXECUTE ON FUNCTION change_own_password(BIGINT, VARCHAR) TO research_app;
GRANT SELECT ON registration_settings TO research_app;
GRANT EXECUTE ON FUNCTION reset_researcher_password(BIGINT, BIGINT, BIGINT, VARCHAR) TO research_app;
GRANT EXECUTE ON FUNCTION set_registration_invite(BIGINT, VARCHAR) TO research_app;
GRANT EXECUTE ON FUNCTION set_researcher_account_active(BIGINT, BIGINT, BIGINT, BOOLEAN) TO research_app;
