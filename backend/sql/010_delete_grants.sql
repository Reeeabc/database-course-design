-- Back up before upgrading. Safe to re-run; rolling back to the previous API
-- version leaves DELETE unused while preserving existing schema constraints.
BEGIN;
SET LOCAL lock_timeout = '5s';

GRANT DELETE ON public.departments, public.projects TO research_app;

COMMIT;
