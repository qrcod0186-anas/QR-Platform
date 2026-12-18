-- ============================================================================
-- Migration: 20261219000200_fix_car_visitor_alerts_rls_owner_check.sql
-- Purpose:
--   Fix HTTP 403 / PostgreSQL 42501 ("permission denied for table card_activations")
--   when active card owners read their own rows from public.qr_card_visitor_alerts.
--
--   Creates a narrow boolean SECURITY DEFINER helper in schema `private`:
--     private.is_active_card_owner(p_card_id uuid)
--   and replaces ONLY the SELECT policy:
--     "Owners can read alerts for their active cards"
--   on public.qr_card_visitor_alerts to call that helper instead of querying
--   public.card_activations directly under the authenticated role.
--
-- IMPORTANT:
--   - Do NOT apply automatically; prepared for manual review on Supabase DEV
--     (upelseojppxdafoahudi).
--   - Does NOT grant SELECT on public.card_activations to authenticated or anon.
--   - Does NOT grant EXECUTE to PUBLIC or anon.
--   - Does NOT modify existing RPCs, tables, visitor/report/block tables,
--     rate limits, alerts data, activation data, or Edge Functions.
-- ============================================================================

BEGIN;

-- 1. Pre-flight structural checks (fail loudly if DEV schema differs from assumptions)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_namespace
    WHERE nspname = 'private'
  ) THEN
    RAISE EXCEPTION 'Required schema "private" does not exist.';
  END IF;

  IF to_regclass('public.qr_card_visitor_alerts') IS NULL THEN
    RAISE EXCEPTION 'Required table public.qr_card_visitor_alerts does not exist.';
  END IF;

  IF to_regclass('public.card_activations') IS NULL THEN
    RAISE EXCEPTION 'Required table public.card_activations does not exist.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'qr_card_visitor_alerts'
      AND column_name = 'card_id'
  ) THEN
    RAISE EXCEPTION 'Required column public.qr_card_visitor_alerts.card_id not found.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'card_activations'
      AND column_name IN ('card_id', 'user_id', 'deactivated_at')
  ) <> 3 THEN
    RAISE EXCEPTION 'Required columns (card_id, user_id, deactivated_at) on public.card_activations not found.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'qr_card_visitor_alerts'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Row Level Security is not enabled on public.qr_card_visitor_alerts.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'qr_card_visitor_alerts'
      AND policyname = 'Owners can read alerts for their active cards'
  ) THEN
    RAISE EXCEPTION 'Expected policy "Owners can read alerts for their active cards" not found on public.qr_card_visitor_alerts.';
  END IF;
END $$;

-- 2. Create narrow boolean ownership-check helper inside schema `private`
CREATE OR REPLACE FUNCTION private.is_active_card_owner(p_card_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND p_card_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.card_activations AS ca
      WHERE ca.card_id = p_card_id
        AND ca.user_id = auth.uid()
        AND ca.deactivated_at IS NULL
    );
$$;

-- Lock down execution privileges strictly to `authenticated`
REVOKE ALL ON FUNCTION private.is_active_card_owner(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.is_active_card_owner(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.is_active_card_owner(uuid) TO authenticated;

-- 3. Replace ONLY the named SELECT policy on public.qr_card_visitor_alerts
DROP POLICY "Owners can read alerts for their active cards"
  ON public.qr_card_visitor_alerts;

CREATE POLICY "Owners can read alerts for their active cards"
  ON public.qr_card_visitor_alerts
  FOR SELECT
  TO authenticated
  USING (private.is_active_card_owner(card_id));

-- 4. Post-change security assertions
DO $$
DECLARE
  v_func_oid oid;
  v_prosecdef boolean;
  v_prorettype oid;
  v_proconfig text[];
  v_proowner oid;
  v_owner_name text;
  v_owner_trusted boolean;
  v_public_has_exec boolean;
  v_policy_cmd text;
  v_policy_roles name[];
  v_policy_qual text;
BEGIN
  -- Verify function exists with exact signature (uuid) -> boolean
  SELECT p.oid, p.prosecdef, p.prorettype, p.proconfig, p.proowner
  INTO v_func_oid, v_prosecdef, v_prorettype, v_proconfig, v_proowner
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'is_active_card_owner'
    AND p.pronargs = 1
    AND p.proargtypes[0] = 'uuid'::regtype;

  IF v_func_oid IS NULL THEN
    RAISE EXCEPTION 'Security check failed: private.is_active_card_owner(uuid) not found.';
  END IF;

  IF v_prorettype <> 'boolean'::regtype THEN
    RAISE EXCEPTION 'Security check failed: private.is_active_card_owner(uuid) must return boolean.';
  END IF;

  IF NOT v_prosecdef THEN
    RAISE EXCEPTION 'Security check failed: private.is_active_card_owner(uuid) must be SECURITY DEFINER.';
  END IF;

  IF v_proconfig IS NULL OR NOT (
    'search_path=""' = ANY (v_proconfig) OR 'search_path=' = ANY (v_proconfig)
  ) THEN
    RAISE EXCEPTION 'Security check failed: private.is_active_card_owner(uuid) must have an empty search_path. Actual: %', v_proconfig;
  END IF;

  SELECT r.rolname,
         (r.rolname NOT IN ('anon', 'authenticated', 'public'))
         AND (
           r.rolsuper
           OR r.rolbypassrls
           OR c.relowner = r.oid
         )
         AND has_table_privilege(r.oid, 'public.card_activations', 'SELECT')
  INTO v_owner_name, v_owner_trusted
  FROM pg_roles r
  JOIN pg_class c ON c.oid = 'public.card_activations'::regclass
  WHERE r.oid = v_proowner;

  IF NOT COALESCE(v_owner_trusted, false) THEN
    RAISE EXCEPTION 'Security check failed: owner (%) of private.is_active_card_owner(uuid) is not trusted to read public.card_activations.', v_owner_name;
  END IF;

  -- Verify authenticated has EXECUTE, anon and PUBLIC do NOT
  IF NOT has_function_privilege('authenticated', v_func_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Security check failed: authenticated must have EXECUTE on private.is_active_card_owner(uuid).';
  END IF;

  IF has_function_privilege('anon', v_func_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Security check failed: anon must NOT have EXECUTE on private.is_active_card_owner(uuid).';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
    WHERE p.oid = v_func_oid
      AND acl.grantee = 0
      AND acl.privilege_type = 'EXECUTE'
  )
  INTO v_public_has_exec;

  IF v_public_has_exec THEN
    RAISE EXCEPTION 'Security check failed: PUBLIC must NOT have EXECUTE on private.is_active_card_owner(uuid).';
  END IF;

  -- Verify authenticated can resolve functions in schema `private` when evaluating RLS
  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Security check failed: role authenticated lacks USAGE on schema private (audit existing private objects and grant USAGE ON SCHEMA private TO authenticated before applying if safe).';
  END IF;

  -- Verify SELECT policy exists, is restricted to authenticated, and calls the private helper
  SELECT cmd, roles, qual
  INTO v_policy_cmd, v_policy_roles, v_policy_qual
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'qr_card_visitor_alerts'
    AND policyname = 'Owners can read alerts for their active cards';

  IF v_policy_cmd IS NULL OR v_policy_cmd <> 'SELECT' THEN
    RAISE EXCEPTION 'Security check failed: SELECT policy "Owners can read alerts for their active cards" not found.';
  END IF;

  IF v_policy_roles IS DISTINCT FROM ARRAY['authenticated']::name[] THEN
    RAISE EXCEPTION 'Security check failed: policy must apply strictly to authenticated. Actual roles: %', v_policy_roles;
  END IF;

  IF v_policy_qual IS NULL OR v_policy_qual NOT LIKE '%private.is_active_card_owner%' THEN
    RAISE EXCEPTION 'Security check failed: policy USING clause must call private.is_active_card_owner(card_id). Actual: %', v_policy_qual;
  END IF;

  -- Ensure authenticated and anon were NOT granted SELECT on public.card_activations
  IF has_table_privilege('authenticated', 'public.card_activations', 'SELECT') THEN
    RAISE EXCEPTION 'Security check failed: authenticated must NOT have SELECT on public.card_activations.';
  END IF;

  IF has_table_privilege('anon', 'public.card_activations', 'SELECT') THEN
    RAISE EXCEPTION 'Security check failed: anon must NOT have SELECT on public.card_activations.';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- Note: Restore the exact original policy definition from your DEV backup
-- before running rollback.
--
-- BEGIN;
-- DROP POLICY IF EXISTS "Owners can read alerts for their active cards"
--   ON public.qr_card_visitor_alerts;
-- -- Re-create original policy definition backed up from DEV here.
-- DROP FUNCTION IF EXISTS private.is_active_card_owner(uuid);
-- COMMIT;
-- ============================================================================
