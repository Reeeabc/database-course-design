-- Incremental migration for existing databases:
-- Add statement-level AFTER INSERT/UPDATE/DELETE triggers on departments,
-- researchers, projects, and closures that emit PostgreSQL NOTIFY events on
-- channel 'research_changes' upon transaction commit.
--
-- IMPORTANT: Take a pg_dump backup before running this script on a live database.
-- Rollback:
--   DROP TRIGGER IF EXISTS departments_notify_change ON departments;
--   DROP TRIGGER IF EXISTS researchers_notify_change ON researchers;
--   DROP TRIGGER IF EXISTS projects_notify_change ON projects;
--   DROP TRIGGER IF EXISTS closures_notify_change ON closures;
--   DROP FUNCTION IF EXISTS notify_research_change();

BEGIN;

CREATE OR REPLACE FUNCTION notify_research_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM pg_catalog.pg_notify(
        'research_changes',
        pg_catalog.json_build_object('topic', TG_TABLE_NAME)::text
    );
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS departments_notify_change ON departments;
CREATE TRIGGER departments_notify_change
AFTER INSERT OR UPDATE OR DELETE ON departments
FOR EACH STATEMENT EXECUTE FUNCTION notify_research_change();

DROP TRIGGER IF EXISTS researchers_notify_change ON researchers;
CREATE TRIGGER researchers_notify_change
AFTER INSERT OR UPDATE OR DELETE ON researchers
FOR EACH STATEMENT EXECUTE FUNCTION notify_research_change();

DROP TRIGGER IF EXISTS projects_notify_change ON projects;
CREATE TRIGGER projects_notify_change
AFTER INSERT OR UPDATE OR DELETE ON projects
FOR EACH STATEMENT EXECUTE FUNCTION notify_research_change();

DROP TRIGGER IF EXISTS closures_notify_change ON closures;
CREATE TRIGGER closures_notify_change
AFTER INSERT OR UPDATE OR DELETE ON closures
FOR EACH STATEMENT EXECUTE FUNCTION notify_research_change();

COMMIT;
