-- ============================================================================
-- Migration: 20261219000500_grant_user_push_devices_service_role.sql
-- Purpose:
--   Grant strictly minimal server-side privileges on public.user_push_devices
--   to `service_role` so the FCM sender Edge Function can:
--     1. SELECT enabled device tokens for a notification's owner_user_id.
--     2. UPDATE ONLY (is_enabled, updated_at) to disable invalid/unregistered
--        FCM tokens.
--   Ensures `anon` holds zero privileges on public.user_push_devices.
--   Does NOT modify or weaken RLS policies or authenticated user privileges.
--   Does NOT create any new table, RPC, or store any secrets.
--
-- IMPORTANT:
--   - PREPARED FOR MANUAL REVIEW ONLY — DO NOT APPLY AUTOMATICALLY.
--   - Target project: Supabase DEV (upelseojppxdafoahudi).
-- ============================================================================

BEGIN;

-- 1. Pre-flight verification against confirmed DEV schema
DO $$
BEGIN
  IF to_regclass('public.user_push_devices') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.user_push_devices does not exist.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'user_push_devices'
      AND column_name IN (
        'id',
        'owner_user_id',
        'device_token',
        'platform',
        'is_enabled',
        'last_seen_at',
        'created_at',
        'updated_at'
      )
  ) <> 8 THEN
    RAISE EXCEPTION 'Pre-flight failed: expected confirmed columns missing on public.user_push_devices.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'user_push_devices'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: RLS must remain enabled on public.user_push_devices.';
  END IF;
END $$;

-- 2. Lock down anon explicitly (zero privileges)
REVOKE ALL ON TABLE public.user_push_devices FROM anon;

-- 3. Remove inherited/default and previously granted service_role privileges.
-- Column-level UPDATE grants are revoked separately because table-level REVOKE
-- does not remove independently granted column privileges.
REVOKE ALL ON TABLE public.user_push_devices FROM service_role;
REVOKE UPDATE (id, owner_user_id, device_token, platform, last_seen_at, created_at)
  ON TABLE public.user_push_devices FROM service_role;
REVOKE UPDATE (is_enabled, updated_at)
  ON TABLE public.user_push_devices FROM service_role;

-- 4. Grant minimal server privileges to service_role only
GRANT SELECT ON TABLE public.user_push_devices TO service_role;
GRANT UPDATE (is_enabled, updated_at) ON TABLE public.user_push_devices TO service_role;

-- 5. Post-change security assertions
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.user_push_devices', 'SELECT')
     OR has_table_privilege('anon', 'public.user_push_devices', 'INSERT')
     OR has_table_privilege('anon', 'public.user_push_devices', 'UPDATE')
     OR has_table_privilege('anon', 'public.user_push_devices', 'DELETE') THEN
    RAISE EXCEPTION 'Post-check failed: anon must NOT have any privileges on public.user_push_devices.';
  END IF;

  IF has_table_privilege('service_role', 'public.user_push_devices', 'INSERT')
     OR has_table_privilege('service_role', 'public.user_push_devices', 'DELETE')
     OR has_table_privilege('service_role', 'public.user_push_devices', 'TRUNCATE')
     OR has_table_privilege('service_role', 'public.user_push_devices', 'REFERENCES')
     OR has_table_privilege('service_role', 'public.user_push_devices', 'TRIGGER') THEN
    RAISE EXCEPTION 'Post-check failed: service_role has excessive table privileges on public.user_push_devices.';
  END IF;

  IF has_column_privilege('service_role', 'public.user_push_devices', 'id', 'UPDATE')
     OR has_column_privilege('service_role', 'public.user_push_devices', 'owner_user_id', 'UPDATE')
     OR has_column_privilege('service_role', 'public.user_push_devices', 'device_token', 'UPDATE')
     OR has_column_privilege('service_role', 'public.user_push_devices', 'platform', 'UPDATE')
     OR has_column_privilege('service_role', 'public.user_push_devices', 'last_seen_at', 'UPDATE')
     OR has_column_privilege('service_role', 'public.user_push_devices', 'created_at', 'UPDATE') THEN
    RAISE EXCEPTION 'Post-check failed: service_role has UPDATE on a disallowed user_push_devices column.';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.user_push_devices', 'SELECT') THEN
    RAISE EXCEPTION 'Post-check failed: service_role lacks SELECT on public.user_push_devices.';
  END IF;

  IF NOT has_column_privilege('service_role', 'public.user_push_devices', 'is_enabled', 'UPDATE')
     OR NOT has_column_privilege('service_role', 'public.user_push_devices', 'updated_at', 'UPDATE') THEN
    RAISE EXCEPTION 'Post-check failed: service_role lacks column UPDATE(is_enabled, updated_at) on public.user_push_devices.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'user_push_devices'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Post-check failed: RLS must remain enabled on public.user_push_devices.';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- BEGIN;
-- REVOKE UPDATE (is_enabled, updated_at) ON TABLE public.user_push_devices FROM service_role;
-- REVOKE SELECT ON TABLE public.user_push_devices FROM service_role;
-- COMMIT;
-- ============================================================================
