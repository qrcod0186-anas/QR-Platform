-- ============================================================================
-- Migration: 20261219000400_fix_prefs_rls_and_owner_blocked_visitors_rpcs.sql
-- Purpose:
--   1. Fix RLS policy "Owners manage preferences for active cards" on
--      public.qr_card_notification_preferences to call the existing safe helper
--      private.is_active_card_owner(card_id) instead of querying
--      public.card_activations directly under role `authenticated`.
--      Preserves `owner_user_id = auth.uid()` in both USING and WITH CHECK.
--   2. Provide narrow owner-scoped SECURITY DEFINER RPCs for local per-card
--      visitor blocks stored in public.car_card_blocked_visitors:
--        - public.list_my_active_car_visitor_blocks(p_card_id uuid DEFAULT NULL)
--        - public.lift_car_visitor_block_by_card_owner(p_block_id uuid)
--      Without granting direct table privileges to `authenticated` or `anon`,
--      without touching `car_global_blocked_visitors` or `car_visitor_devices`,
--      and without setting `lifted_by_admin_id` when lifted by a card owner.
--
-- IMPORTANT:
--   - Do NOT apply automatically; prepared for manual review on Supabase DEV
--     (upelseojppxdafoahudi).
--   - Requires prior application of:
--       20261219000200_fix_car_visitor_alerts_rls_owner_check.sql
--       20261219000300_add_car_visitor_short_display_code.sql
--   - Does NOT grant SELECT on public.card_activations to authenticated or anon.
--   - Does NOT grant direct table access on car_card_blocked_visitors or
--     car_visitor_devices or car_global_blocked_visitors to authenticated/anon.
--   - Does NOT modify table structure, delete preferences/blocks/reports, or
--     change visitor_key_hash / visitor_code / display_code / admin RPCs.
-- ============================================================================

BEGIN;

-- 1. Pre-flight checks (fail loudly if DEV schema or helper state differs)
DO $$
DECLARE
  v_helper_oid oid;
  v_helper_secdef boolean;
  v_helper_config text[];
  v_helper_ret oid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_namespace WHERE nspname = 'private'
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: required schema "private" does not exist.';
  END IF;

  -- Verify private.is_active_card_owner(uuid) exists and is hardened
  SELECT p.oid, p.prosecdef, p.proconfig, p.prorettype
  INTO v_helper_oid, v_helper_secdef, v_helper_config, v_helper_ret
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'private'
    AND p.proname = 'is_active_card_owner'
    AND p.pronargs = 1
    AND p.proargtypes[0] = 'uuid'::regtype;

  IF v_helper_oid IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: private.is_active_card_owner(uuid) not found. Apply 20261219000200 first.';
  END IF;

  IF v_helper_ret <> 'boolean'::regtype OR NOT v_helper_secdef THEN
    RAISE EXCEPTION 'Pre-flight failed: private.is_active_card_owner(uuid) must be a SECURITY DEFINER function returning boolean.';
  END IF;

  IF v_helper_config IS NULL OR NOT (
    'search_path=""' = ANY (v_helper_config) OR 'search_path=' = ANY (v_helper_config)
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: private.is_active_card_owner(uuid) must have an empty search_path. Actual: %', v_helper_config;
  END IF;

  IF NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Pre-flight failed: role authenticated lacks USAGE on schema private.';
  END IF;

  IF NOT has_function_privilege('authenticated', v_helper_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Pre-flight failed: role authenticated lacks EXECUTE on private.is_active_card_owner(uuid).';
  END IF;

  IF has_function_privilege('anon', v_helper_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Pre-flight failed: role anon must NOT have EXECUTE on private.is_active_card_owner(uuid).';
  END IF;

  -- Verify public.qr_card_notification_preferences + policy + RLS
  IF to_regclass('public.qr_card_notification_preferences') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.qr_card_notification_preferences does not exist.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'qr_card_notification_preferences'
      AND column_name IN ('card_id', 'owner_user_id')
  ) <> 2 THEN
    RAISE EXCEPTION 'Pre-flight failed: required columns (card_id, owner_user_id) missing on public.qr_card_notification_preferences.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'qr_card_notification_preferences'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: RLS is not enabled on public.qr_card_notification_preferences.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'qr_card_notification_preferences'
      AND policyname = 'Owners manage preferences for active cards'
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: expected policy "Owners manage preferences for active cards" not found.';
  END IF;

  -- Verify public.car_card_blocked_visitors confirmed schema
  IF to_regclass('public.car_card_blocked_visitors') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.car_card_blocked_visitors does not exist.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_card_blocked_visitors'
      AND column_name IN (
        'id',
        'card_id',
        'visitor_device_id',
        'blocked_by_user_id',
        'reason',
        'status',
        'created_at',
        'lifted_at',
        'lifted_by_admin_id'
      )
  ) <> 9 THEN
    RAISE EXCEPTION 'Pre-flight failed: confirmed columns missing on public.car_card_blocked_visitors.';
  END IF;

  -- Verify public.car_visitor_devices.display_code exists (from 20261219000300)
  IF to_regclass('public.car_visitor_devices') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.car_visitor_devices does not exist.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_visitor_devices'
      AND column_name IN ('id', 'display_code')
  ) <> 2 THEN
    RAISE EXCEPTION 'Pre-flight failed: public.car_visitor_devices must contain (id, display_code). Apply 20261219000300 first.';
  END IF;
END $$;

-- 2. Replace ONLY the named RLS policy on public.qr_card_notification_preferences
DROP POLICY "Owners manage preferences for active cards"
  ON public.qr_card_notification_preferences;

CREATE POLICY "Owners manage preferences for active cards"
  ON public.qr_card_notification_preferences
  FOR ALL
  TO authenticated
  USING (
    owner_user_id = auth.uid()
    AND private.is_active_card_owner(card_id)
  )
  WITH CHECK (
    owner_user_id = auth.uid()
    AND private.is_active_card_owner(card_id)
  );

-- 3. Owner-only RPC: list active local per-card visitor blocks
--    Strictly returns display-safe fields (never visitor_key_hash, network_hash,
--    device_metadata, or global block records).
CREATE OR REPLACE FUNCTION public.list_my_active_car_visitor_blocks(
  p_card_id uuid DEFAULT NULL
)
RETURNS TABLE (
  block_id uuid,
  card_id uuid,
  visitor_device_id uuid,
  display_code text,
  reason text,
  status text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    b.id AS block_id,
    b.card_id AS card_id,
    b.visitor_device_id AS visitor_device_id,
    d.display_code AS display_code,
    b.reason AS reason,
    b.status AS status,
    b.created_at AS created_at
  FROM public.car_card_blocked_visitors AS b
  JOIN public.car_visitor_devices AS d
    ON d.id = b.visitor_device_id
  WHERE auth.uid() IS NOT NULL
    AND b.status = 'active'
    AND b.lifted_at IS NULL
    AND private.is_active_card_owner(b.card_id)
    AND (p_card_id IS NULL OR b.card_id = p_card_id)
  ORDER BY b.created_at DESC, b.id DESC;
$$;

REVOKE ALL ON FUNCTION public.list_my_active_car_visitor_blocks(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.list_my_active_car_visitor_blocks(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.list_my_active_car_visitor_blocks(uuid) TO authenticated;

-- 4. Owner-only RPC: lift a SINGLE local per-card visitor block
--    - Requires authenticated caller (auth.uid() IS NOT NULL).
--    - Verifies caller is the active owner of the block's card via
--      private.is_active_card_owner(card_id).
--    - Updates ONLY status = 'lifted' and lifted_at = now().
--    - Leaves lifted_by_admin_id untouched (NULL for owner lifts).
--    - Never modifies car_global_blocked_visitors, car_visitor_devices,
--      or blocks belonging to any other card.
CREATE OR REPLACE FUNCTION public.lift_car_visitor_block_by_card_owner(
  p_block_id uuid
)
RETURNS TABLE (
  block_id uuid,
  card_id uuid,
  visitor_device_id uuid,
  status text,
  lifted_at timestamptz
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_block record;
  v_lifted_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_block_id IS NULL THEN
    RAISE EXCEPTION 'Block id is required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT b.id, b.card_id, b.visitor_device_id, b.status, b.lifted_at
  INTO v_block
  FROM public.car_card_blocked_visitors AS b
  WHERE b.id = p_block_id
  FOR UPDATE;

  -- Return uniform authorization error so foreign block IDs are not leaked
  IF NOT FOUND OR NOT private.is_active_card_owner(v_block.card_id) THEN
    RAISE EXCEPTION 'Not authorized to lift this visitor block.'
      USING ERRCODE = '42501';
  END IF;

  IF v_block.status <> 'active' OR v_block.lifted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Visitor block is not active.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.car_card_blocked_visitors AS b
  SET status = 'lifted',
      lifted_at = pg_catalog.now()
  WHERE b.id = p_block_id
    AND b.status = 'active'
    AND b.lifted_at IS NULL
    AND private.is_active_card_owner(b.card_id)
  RETURNING b.lifted_at INTO v_lifted_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not lift visitor block because it is no longer active.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    v_block.id::uuid,
    v_block.card_id::uuid,
    v_block.visitor_device_id::uuid,
    'lifted'::text,
    v_lifted_at;
END;
$$;

REVOKE ALL ON FUNCTION public.lift_car_visitor_block_by_card_owner(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.lift_car_visitor_block_by_card_owner(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.lift_car_visitor_block_by_card_owner(uuid) TO authenticated;

-- 5. Post-change security assertions
DO $$
DECLARE
  v_policy_cmd text;
  v_policy_roles name[];
  v_policy_qual text;
  v_policy_check text;
  v_rpc_sig text;
  v_rpc_oid oid;
  v_prosecdef boolean;
  v_proconfig text[];
  v_public_has_exec boolean;
BEGIN
  -- Verify notification preferences RLS policy
  SELECT cmd, roles, qual, with_check
  INTO v_policy_cmd, v_policy_roles, v_policy_qual, v_policy_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'qr_card_notification_preferences'
    AND policyname = 'Owners manage preferences for active cards';

  IF v_policy_cmd IS NULL OR v_policy_cmd <> 'ALL' THEN
    RAISE EXCEPTION 'Post-check failed: expected FOR ALL policy "Owners manage preferences for active cards".';
  END IF;

  IF v_policy_roles IS DISTINCT FROM ARRAY['authenticated']::name[] THEN
    RAISE EXCEPTION 'Post-check failed: policy must target authenticated only. Actual: %', v_policy_roles;
  END IF;

  IF v_policy_qual IS NULL
     OR v_policy_qual NOT LIKE '%owner_user_id%'
     OR v_policy_qual NOT LIKE '%private.is_active_card_owner%' THEN
    RAISE EXCEPTION 'Post-check failed: USING clause missing owner_user_id or private.is_active_card_owner. Actual: %', v_policy_qual;
  END IF;

  IF v_policy_check IS NULL
     OR v_policy_check NOT LIKE '%owner_user_id%'
     OR v_policy_check NOT LIKE '%private.is_active_card_owner%' THEN
    RAISE EXCEPTION 'Post-check failed: WITH CHECK clause missing owner_user_id or private.is_active_card_owner. Actual: %', v_policy_check;
  END IF;

  -- Confirm authenticated and anon do NOT have SELECT on public.card_activations
  IF has_table_privilege('authenticated', 'public.card_activations', 'SELECT') THEN
    RAISE EXCEPTION 'Post-check failed: authenticated must NOT have SELECT on public.card_activations.';
  END IF;

  IF has_table_privilege('anon', 'public.card_activations', 'SELECT') THEN
    RAISE EXCEPTION 'Post-check failed: anon must NOT have SELECT on public.card_activations.';
  END IF;

  -- Confirm anon does NOT have direct access on blocked visitors tables
  IF has_table_privilege('anon', 'public.car_card_blocked_visitors', 'SELECT')
     OR has_table_privilege('anon', 'public.car_card_blocked_visitors', 'UPDATE')
     OR has_table_privilege('anon', 'public.car_card_blocked_visitors', 'DELETE') THEN
    RAISE EXCEPTION 'Post-check failed: anon must NOT have table privileges on public.car_card_blocked_visitors.';
  END IF;

  -- Verify both new RPCs are hardened and granted strictly to authenticated
  FOREACH v_rpc_sig IN ARRAY ARRAY[
    'public.list_my_active_car_visitor_blocks(uuid)',
    'public.lift_car_visitor_block_by_card_owner(uuid)'
  ] LOOP
    v_rpc_oid := to_regprocedure(v_rpc_sig);
    IF v_rpc_oid IS NULL THEN
      RAISE EXCEPTION 'Post-check failed: function % not found.', v_rpc_sig;
    END IF;

    SELECT p.prosecdef, p.proconfig
    INTO v_prosecdef, v_proconfig
    FROM pg_proc p
    WHERE p.oid = v_rpc_oid;

    IF NOT v_prosecdef THEN
      RAISE EXCEPTION 'Post-check failed: % must be SECURITY DEFINER.', v_rpc_sig;
    END IF;

    IF v_proconfig IS NULL OR NOT (
      'search_path=""' = ANY (v_proconfig) OR 'search_path=' = ANY (v_proconfig)
    ) THEN
      RAISE EXCEPTION 'Post-check failed: % must have empty search_path. Actual: %', v_rpc_sig, v_proconfig;
    END IF;

    IF NOT has_function_privilege('authenticated', v_rpc_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-check failed: authenticated must have EXECUTE on %.', v_rpc_sig;
    END IF;

    IF has_function_privilege('anon', v_rpc_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Post-check failed: anon must NOT have EXECUTE on %.', v_rpc_sig;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
      WHERE p.oid = v_rpc_oid
        AND acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    ) INTO v_public_has_exec;

    IF v_public_has_exec THEN
      RAISE EXCEPTION 'Post-check failed: PUBLIC must NOT have EXECUTE on %.', v_rpc_sig;
    END IF;
  END LOOP;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback — restore backed-up policy body):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.lift_car_visitor_block_by_card_owner(uuid);
-- DROP FUNCTION IF EXISTS public.list_my_active_car_visitor_blocks(uuid);
-- DROP POLICY IF EXISTS "Owners manage preferences for active cards"
--   ON public.qr_card_notification_preferences;
-- -- Restore exact backed-up policy definition from DEV here.
-- COMMIT;
-- ============================================================================
