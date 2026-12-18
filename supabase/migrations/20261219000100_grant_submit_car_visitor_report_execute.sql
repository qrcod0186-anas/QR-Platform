-- ============================================================================
-- Migration: 20261219000100_grant_submit_car_visitor_report_execute.sql
-- Purpose:
--   Grant EXECUTE on existing public.submit_car_visitor_report(p_card_id,
--   p_visitor_device_id, p_category, p_details) to the `authenticated` role ONLY.
--
-- IMPORTANT:
--   - Do NOT apply automatically; prepared for manual review on Supabase DEV
--     (upelseojppxdafoahudi).
--   - Does NOT modify the function body or ownership validation logic.
--   - Does NOT grant EXECUTE to `anon` or `PUBLIC`.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_sig regprocedure;
  v_count integer;
BEGIN
  SELECT count(*), min(p.oid::regprocedure::text)::regprocedure
  INTO v_count, v_sig
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'submit_car_visitor_report'
    AND p.pronargs = 4;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'Function public.submit_car_visitor_report (4 args) not found';
  END IF;

  IF v_count > 1 THEN
    RAISE EXCEPTION 'Multiple overloads found for public.submit_car_visitor_report (4 args); specify exact signature manually';
  END IF;

  -- Ensure PUBLIC and anon remain explicitly revoked
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', v_sig);
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', v_sig);

  -- Grant EXECUTE strictly to authenticated users (function enforces active card ownership)
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_sig);
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- DO $$
-- DECLARE v_sig regprocedure;
-- BEGIN
--   SELECT p.oid::regprocedure INTO v_sig
--   FROM pg_proc p
--   JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname = 'public'
--     AND p.proname = 'submit_car_visitor_report'
--     AND p.pronargs = 4
--   LIMIT 1;
--   IF v_sig IS NOT NULL THEN
--     EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', v_sig);
--   END IF;
-- END $$;
-- ============================================================================
