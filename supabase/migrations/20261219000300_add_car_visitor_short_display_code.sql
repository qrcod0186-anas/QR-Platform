-- ============================================================================
-- Migration: 20261219000300_add_car_visitor_short_display_code.sql
-- Purpose:
--   Add a platform-wide unique, random, non-sequential, human-readable short
--   display code (`display_code`) to `public.car_visitor_devices`, backfill
--   existing rows safely without altering any existing values or legacy
--   `visitor_code`, enforce immutability + uniqueness + format via constraints
--   and triggers, and expose an owner-scoped read RPC:
--     public.get_car_alert_visitor_display_code(p_alert_id uuid)
--
-- Code Format & Collision Math:
--   - Alphabet (32 chars, excludes visually ambiguous 0, 1, I, O):
--       ABCDEFGHJKLMNPQRSTUVWXYZ23456789
--   - Format: QZ-XXXX-XXXX (8 random chars => 32^8 = 1,099,511,627,776 codes,
--     40 bits of entropy, exact zero modulo bias from `gen_random_bytes(8)`
--     using `get_byte(b, i) & 31`).
--   - Birthday collision probability (any collision across entire table):
--       n = 10,000    => ~0.0045%
--       n = 100,000   => ~0.45%
--       n = 1,000,000 => ~36.5% (single-insert collision ~0.00009% / 1 in 1.1M)
--   - Compared to 6 chars (32^6 = 1.07B), 8 chars gives 1,024x larger space
--     with only 2 extra characters while remaining easy to scan visually.
--
-- IMPORTANT:
--   - Do NOT apply automatically; prepared for manual review on Supabase DEV
--     (upelseojppxdafoahudi).
--   - Does NOT replace or modify legacy `visitor_code`, `visitor_key_hash`,
--     `id`, alerts, reports, blocks, or rate limits.
--   - Does NOT replace `public.get_car_alert_visitor_summary` blindly because
--     its exact DEV function body is not present in this repository. Instead,
--     this migration adds a minimal owner-only companion RPC
--     `public.get_car_alert_visitor_display_code(uuid)` and documents the exact
--     optional merge snippet at the bottom of this file.
--   - Does NOT grant SELECT/INSERT/UPDATE/DELETE to `anon` or `authenticated`
--     on `public.car_visitor_devices` or any internal identity table.
-- ============================================================================

BEGIN;

-- 1. Pre-flight structural & security checks (fail loudly if DEV schema differs)
DO $$
DECLARE
  v_bad_display_code_count bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_namespace WHERE nspname = 'private'
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: required schema "private" does not exist.';
  END IF;

  IF to_regclass('public.car_visitor_devices') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: required table public.car_visitor_devices does not exist.';
  END IF;

  IF to_regclass('public.qr_card_visitor_alerts') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: required table public.qr_card_visitor_alerts does not exist.';
  END IF;

  IF to_regclass('public.card_activations') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: required table public.card_activations does not exist.';
  END IF;

  IF to_regclass('public.car_visitor_reports') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: required table public.car_visitor_reports does not exist.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_visitor_devices'
      AND column_name = 'id'
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: public.car_visitor_devices.id not found.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'qr_card_visitor_alerts'
      AND column_name IN ('id', 'card_id', 'visitor_device_id')
  ) <> 3 THEN
    RAISE EXCEPTION 'Pre-flight failed: required columns (id, card_id, visitor_device_id) missing on public.qr_card_visitor_alerts.';
  END IF;

  IF (
    SELECT count(*)
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'card_activations'
      AND column_name IN ('card_id', 'user_id', 'deactivated_at')
  ) <> 3 THEN
    RAISE EXCEPTION 'Pre-flight failed: required columns (card_id, user_id, deactivated_at) missing on public.card_activations.';
  END IF;

  IF to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: extensions.gen_random_bytes(integer) not found. Ensure pgcrypto is installed in schema "extensions".';
  END IF;

  IF to_regprocedure('public.get_car_alert_visitor_summary(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: expected public.get_car_alert_visitor_summary(uuid) not found.';
  END IF;

  -- If display_code already exists from a prior manual change, make sure no malformed rows exist
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'car_visitor_devices'
      AND column_name = 'display_code'
  ) THEN
    EXECUTE $q$
      SELECT count(*)
      FROM public.car_visitor_devices
      WHERE display_code IS NOT NULL
        AND display_code !~ '^QZ-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'
    $q$ INTO v_bad_display_code_count;

    IF v_bad_display_code_count > 0 THEN
      RAISE EXCEPTION 'Pre-flight failed: % existing display_code rows do not match expected format QZ-XXXX-XXXX.', v_bad_display_code_count;
    END IF;
  END IF;
END $$;

-- 2. Add nullable column first (preserves all existing rows and legacy visitor_code)
ALTER TABLE public.car_visitor_devices
  ADD COLUMN IF NOT EXISTS display_code text;

-- 3. Pure server-side cryptographically random generator inside schema `private`
CREATE OR REPLACE FUNCTION private.generate_car_visitor_display_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text := '';
  v_idx integer;
  v_i integer;
BEGIN
  v_bytes := extensions.gen_random_bytes(8);
  FOR v_i IN 0..7 LOOP
    -- 32 symbols => exact 5-bit mask (0..31), zero modulo bias
    v_idx := (get_byte(v_bytes, v_i) & 31) + 1;
    v_code := v_code || substr(v_alphabet, v_idx, 1);
  END LOOP;

  RETURN 'QZ-' || substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);
END;
$$;

REVOKE ALL ON FUNCTION private.generate_car_visitor_display_code() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.generate_car_visitor_display_code() FROM anon;
REVOKE EXECUTE ON FUNCTION private.generate_car_visitor_display_code() FROM authenticated;

-- 4. Unique constraint + format CHECK constraint (added safely if missing)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.car_visitor_devices'::regclass
      AND conname = 'car_visitor_devices_display_code_format_chk'
  ) THEN
    ALTER TABLE public.car_visitor_devices
      ADD CONSTRAINT car_visitor_devices_display_code_format_chk
      CHECK (display_code ~ '^QZ-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.car_visitor_devices'::regclass
      AND conname = 'car_visitor_devices_display_code_key'
  ) THEN
    ALTER TABLE public.car_visitor_devices
      ADD CONSTRAINT car_visitor_devices_display_code_key
      UNIQUE (display_code);
  END IF;
END $$;

-- 5. Safe backfill: assigns codes ONLY where display_code IS NULL, with
--    non-blocking candidate lock + constraint-scoped unique_violation retry
DO $$
DECLARE
  v_row record;
  v_max_attempts constant integer := 16;
  v_attempt integer;
  v_candidate text;
  v_updated boolean;
  v_constraint_name text;
  v_table_name text;
  v_schema_name text;
BEGIN
  FOR v_row IN
    SELECT id
    FROM public.car_visitor_devices
    WHERE display_code IS NULL
    ORDER BY id
  LOOP
    v_updated := false;
    FOR v_attempt IN 1..v_max_attempts LOOP
      v_candidate := private.generate_car_visitor_display_code();

      -- Skip immediately if another uncommitted transaction holds this candidate
      IF NOT pg_catalog.pg_try_advisory_xact_lock(
        pg_catalog.hashtextextended('qreza:car_visitor_display_code:' || v_candidate, 0)
      ) THEN
        CONTINUE;
      END IF;

      -- Subtransaction (savepoint): rolls back ONLY this failed UPDATE on collision
      BEGIN
        UPDATE public.car_visitor_devices
        SET display_code = v_candidate
        WHERE id = v_row.id
          AND display_code IS NULL;

        -- If FOUND is false, another transaction already assigned a code; never overwrite
        v_updated := true;
        EXIT;
      EXCEPTION
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS
            v_constraint_name = CONSTRAINT_NAME,
            v_table_name = TABLE_NAME,
            v_schema_name = SCHEMA_NAME;

          -- Retry ONLY on the display_code UNIQUE constraint; re-raise everything else
          IF v_schema_name = 'public'
             AND v_table_name = 'car_visitor_devices'
             AND v_constraint_name = 'car_visitor_devices_display_code_key' THEN
            CONTINUE;
          END IF;

          RAISE;
      END;
    END LOOP;

    IF NOT v_updated THEN
      RAISE EXCEPTION 'Backfill failed: could not assign a unique display_code for visitor_device id % after % attempts.', v_row.id, v_max_attempts
        USING ERRCODE = '23505',
              CONSTRAINT = 'car_visitor_devices_display_code_key',
              TABLE = 'car_visitor_devices',
              SCHEMA = 'public';
    END IF;
  END LOOP;
END $$;

-- 6. Enforce NOT NULL once all legacy records are populated
ALTER TABLE public.car_visitor_devices
  ALTER COLUMN display_code SET NOT NULL;

-- 7. Concurrency-safe candidate picker + trigger (auto-generate on INSERT, immutable on UPDATE)
--    Note on PostgreSQL trigger execution model:
--    A BEFORE INSERT trigger cannot catch a 23505 thrown by the outer INSERT's
--    UNIQUE index check (that happens after the trigger returns). To close the
--    TOCTOU race under READ COMMITTED with zero table locking and zero deadlock
--    risk, this helper acquires a non-blocking candidate-scoped transaction lock
--    (`pg_try_advisory_xact_lock`) before checking `NOT EXISTS`. If a concurrent
--    uncommitted transaction already picked the exact same candidate, this helper
--    immediately skips and draws a fresh CSPRNG candidate.
--    Callers running under REPEATABLE READ / SERIALIZABLE should still retry the
--    statement ONLY when SQLSTATE = '23505' and CONSTRAINT = 'car_visitor_devices_display_code_key'.
CREATE OR REPLACE FUNCTION private.pick_unique_car_visitor_display_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_max_attempts constant integer := 16;
  v_attempt integer;
  v_candidate text;
BEGIN
  FOR v_attempt IN 1..v_max_attempts LOOP
    v_candidate := private.generate_car_visitor_display_code();

    IF NOT pg_catalog.pg_try_advisory_xact_lock(
      pg_catalog.hashtextextended('qreza:car_visitor_display_code:' || v_candidate, 0)
    ) THEN
      CONTINUE;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.car_visitor_devices AS d
      WHERE d.display_code = v_candidate
    ) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;

  RAISE EXCEPTION 'Could not generate a unique car visitor display_code after % attempts.', v_max_attempts
    USING ERRCODE = '23505',
          CONSTRAINT = 'car_visitor_devices_display_code_key',
          TABLE = 'car_visitor_devices',
          SCHEMA = 'public';
END;
$$;

REVOKE ALL ON FUNCTION private.pick_unique_car_visitor_display_code() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.pick_unique_car_visitor_display_code() FROM anon;
REVOKE EXECUTE ON FUNCTION private.pick_unique_car_visitor_display_code() FROM authenticated;

CREATE OR REPLACE FUNCTION private.enforce_car_visitor_display_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.display_code IS NULL OR btrim(NEW.display_code) = '' THEN
      NEW.display_code := private.pick_unique_car_visitor_display_code();
      RETURN NEW;
    END IF;

    -- Keep explicit valid value; UNIQUE + CHECK constraints enforce validity and uniqueness
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Never overwrite or clear an existing display_code for the same visitor_device_id
    IF OLD.display_code IS NOT NULL AND NEW.display_code IS DISTINCT FROM OLD.display_code THEN
      RAISE EXCEPTION 'display_code is immutable once assigned to a visitor device.';
    END IF;

    IF NEW.display_code IS NULL OR btrim(NEW.display_code) = '' THEN
      NEW.display_code := private.pick_unique_car_visitor_display_code();
      RETURN NEW;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_car_visitor_display_code() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.enforce_car_visitor_display_code() FROM anon;
REVOKE EXECUTE ON FUNCTION private.enforce_car_visitor_display_code() FROM authenticated;

DROP TRIGGER IF EXISTS trg_car_visitor_display_code ON public.car_visitor_devices;
CREATE TRIGGER trg_car_visitor_display_code
  BEFORE INSERT OR UPDATE ON public.car_visitor_devices
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_car_visitor_display_code();

-- 8. Owner-only companion RPC to read ONLY `visitor_device_id` and `display_code`
--    Strictly enforces active card ownership and never leaks technical fields
--    (no visitor_key_hash, no network_hash, no device_metadata).
CREATE OR REPLACE FUNCTION public.get_car_alert_visitor_display_code(p_alert_id uuid)
RETURNS TABLE (
  visitor_device_id uuid,
  display_code text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    d.id AS visitor_device_id,
    d.display_code AS display_code
  FROM public.qr_card_visitor_alerts AS a
  JOIN public.card_activations AS ca
    ON ca.card_id = a.card_id
   AND ca.user_id = auth.uid()
   AND ca.deactivated_at IS NULL
  JOIN public.car_visitor_devices AS d
    ON d.id = a.visitor_device_id
  WHERE a.id = p_alert_id
    AND auth.uid() IS NOT NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_car_alert_visitor_display_code(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_car_alert_visitor_display_code(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_car_alert_visitor_display_code(uuid) TO authenticated;

-- 9. Post-change security & integrity assertions
DO $$
DECLARE
  v_null_count bigint;
  v_dup_count bigint;
  v_rpc_oid oid;
  v_prosecdef boolean;
  v_proconfig text[];
  v_public_has_exec boolean;
BEGIN
  SELECT count(*) INTO v_null_count
  FROM public.car_visitor_devices
  WHERE display_code IS NULL;

  IF v_null_count > 0 THEN
    RAISE EXCEPTION 'Post-check failed: % rows in public.car_visitor_devices still have NULL display_code.', v_null_count;
  END IF;

  SELECT count(*) INTO v_dup_count
  FROM (
    SELECT display_code
    FROM public.car_visitor_devices
    GROUP BY display_code
    HAVING count(*) > 1
  ) AS dup;

  IF v_dup_count > 0 THEN
    RAISE EXCEPTION 'Post-check failed: found % duplicate display_code values.', v_dup_count;
  END IF;

  -- Verify companion RPC security properties
  SELECT p.oid, p.prosecdef, p.proconfig
  INTO v_rpc_oid, v_prosecdef, v_proconfig
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'get_car_alert_visitor_display_code'
    AND p.pronargs = 1
    AND p.proargtypes[0] = 'uuid'::regtype;

  IF v_rpc_oid IS NULL THEN
    RAISE EXCEPTION 'Post-check failed: public.get_car_alert_visitor_display_code(uuid) not found.';
  END IF;

  IF NOT v_prosecdef THEN
    RAISE EXCEPTION 'Post-check failed: get_car_alert_visitor_display_code must be SECURITY DEFINER.';
  END IF;

  IF v_proconfig IS NULL OR NOT (
    'search_path=""' = ANY (v_proconfig) OR 'search_path=' = ANY (v_proconfig)
  ) THEN
    RAISE EXCEPTION 'Post-check failed: get_car_alert_visitor_display_code must have empty search_path. Actual: %', v_proconfig;
  END IF;

  IF NOT has_function_privilege('authenticated', v_rpc_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: authenticated must have EXECUTE on get_car_alert_visitor_display_code.';
  END IF;

  IF has_function_privilege('anon', v_rpc_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: anon must NOT have EXECUTE on get_car_alert_visitor_display_code.';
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
    RAISE EXCEPTION 'Post-check failed: PUBLIC must NOT have EXECUTE on get_car_alert_visitor_display_code.';
  END IF;

  -- Confirm internal private helpers are NOT callable by anon or authenticated
  IF has_function_privilege('anon', 'private.generate_car_visitor_display_code()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.generate_car_visitor_display_code()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.pick_unique_car_visitor_display_code()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.pick_unique_car_visitor_display_code()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.enforce_car_visitor_display_code()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.enforce_car_visitor_display_code()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: internal display_code helpers must not be executable by anon or authenticated.';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- OPTIONAL FOLLOW-UP (Manual merge after reviewing DEV function body):
--   To avoid an extra RPC round-trip per visitor, inspect the exact body of
--   `public.get_car_alert_visitor_summary(uuid)` on Supabase DEV and add
--   `d.display_code` to its returned columns without changing its ownership
--   check, `SECURITY DEFINER`, empty `search_path`, or `car_visitor_reports`
--   counting logic. The frontend already accepts `display_code` directly from
--   `get_car_alert_visitor_summary` and only falls back to
--   `public.get_car_alert_visitor_display_code(uuid)` when absent.
--
-- NOTE ON ROLLBACK (Manual emergency rollback):
--   BEGIN;
--   DROP FUNCTION IF EXISTS public.get_car_alert_visitor_display_code(uuid);
--   DROP TRIGGER IF EXISTS trg_car_visitor_display_code ON public.car_visitor_devices;
--   DROP FUNCTION IF EXISTS private.enforce_car_visitor_display_code();
--   DROP FUNCTION IF EXISTS private.pick_unique_car_visitor_display_code();
--   DROP FUNCTION IF EXISTS private.generate_car_visitor_display_code();
--   ALTER TABLE public.car_visitor_devices DROP COLUMN IF EXISTS display_code;
--   COMMIT;
-- ============================================================================
