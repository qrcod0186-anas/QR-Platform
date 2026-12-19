-- ============================================================================
-- Migration: 20261219000700_create_fcm_notification_dispatches.sql
-- Purpose:
--   Close the lost-notification gap when a Database Webhook fails to reach
--   `send-fcm-notification` OR when `claim_fcm_delivery_attempt` fails before
--   the first per-device attempt row is ever created.
--
-- Design & Security guarantees:
--   1. Notification-level tracking table `public.fcm_notification_dispatches`:
--      distinguishes clearly between:
--        - no row + created_at >= enabled_since  -> unprocessed / missed Webhook / DB failure before first claim
--        - 'processing'                          -> active lease (prevents concurrent Webhook + Workflow double run)
--        - 'completed'                           -> terminal success / permanent-only completion
--        - 'no_enabled_devices'                  -> terminal (0 enabled Android devices; never retried)
--        - 'retryable_failed'                    -> needs automatic retry (up to max_attempts)
--        - 'config_error'                        -> paused until Firebase config fixed (manual include_config_errors=true)
--        - 'exhausted'                           -> reached max_attempts (8); stops infinite retries; visible & manually recoverable
--   2. Safe historical cutoff `public.fcm_dispatch_state`:
--      single row (`id = 1`, `enabled_since = now()` at migration apply time).
--      Pre-existing historical `owner_notifications` created BEFORE migration
--      time are NEVER auto-sent simply because they have no attempt rows.
--   3. NO triggers added to `public.owner_notifications` (Database Webhook
--      remains the sole immediate trigger).
--   4. NO parallel send path and NO assumed DB extensions (`pg_cron` / `pgmq`).
--   5. Hardened SECURITY DEFINER RPCs:
--        - `SET search_path = ''` on all functions.
--        - Explicit schema qualification (`public.*`, `pg_catalog.*`, `OPERATOR(pg_catalog.~)`).
--        - Strict RLS with ZERO access for `PUBLIC`, `anon`, or `authenticated`.
--        - `EXECUTE` granted strictly to `service_role`.
--   6. Privacy-safe: stores NO raw device tokens, NO secrets, NO visitor PII.
--
-- IMPORTANT:
--   - PREPARED FOR MANUAL REVIEW ONLY — DO NOT APPLY AUTOMATICALLY.
--   - Target project: Supabase DEV (upelseojppxdafoahudi).
--   - Prerequisites:
--       * public.owner_notifications (id uuid PK, created_at timestamptz)
--       * public.fcm_delivery_attempts (from 20261219000600)
-- ============================================================================

BEGIN;

-- 1. Pre-flight verification
DO $$
BEGIN
  IF pg_catalog.to_regclass('public.owner_notifications') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.owner_notifications does not exist.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'owner_notifications'
      AND column_name = 'id'
      AND udt_name = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: public.owner_notifications.id (uuid) is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'owner_notifications'
      AND column_name = 'created_at'
      AND data_type IN ('timestamp with time zone', 'timestamp without time zone')
  ) THEN
    RAISE EXCEPTION 'Pre-flight failed: public.owner_notifications.created_at is missing.';
  END IF;

  IF pg_catalog.to_regclass('public.fcm_delivery_attempts') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: public.fcm_delivery_attempts does not exist (apply 20261219000600 first).';
  END IF;

  IF pg_catalog.to_regprocedure('pg_catalog.gen_random_uuid()') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: pg_catalog.gen_random_uuid() is required (PostgreSQL 13+).';
  END IF;
END $$;

-- 2. Single-row watermark preventing historical notifications from auto-sending
CREATE TABLE IF NOT EXISTS public.fcm_dispatch_state (
  id smallint PRIMARY KEY CHECK (id = 1),
  enabled_since timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

INSERT INTO public.fcm_dispatch_state (id, enabled_since, updated_at)
VALUES (1, pg_catalog.now(), pg_catalog.now())
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.fcm_dispatch_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fcm_dispatch_state FROM PUBLIC;
REVOKE ALL ON TABLE public.fcm_dispatch_state FROM anon;
REVOKE ALL ON TABLE public.fcm_dispatch_state FROM authenticated;
REVOKE ALL ON TABLE public.fcm_dispatch_state FROM service_role;

GRANT SELECT ON TABLE public.fcm_dispatch_state TO service_role;

-- 3. Notification-level dispatch state table
CREATE TABLE IF NOT EXISTS public.fcm_notification_dispatches (
  notification_id uuid PRIMARY KEY
    REFERENCES public.owner_notifications(id) ON DELETE CASCADE,
  status text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  lease_expires_at timestamptz,
  lease_token uuid,
  completed_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_fcm_notification_dispatches_status
    CHECK (
      status IN (
        'processing',
        'completed',
        'no_enabled_devices',
        'retryable_failed',
        'config_error',
        'exhausted'
      )
    ),
  CONSTRAINT chk_fcm_notification_dispatches_attempt_count_nonneg
    CHECK (attempt_count >= 0),
  CONSTRAINT chk_fcm_notification_dispatches_error_code_safe
    CHECK (last_error_code IS NULL OR last_error_code OPERATOR(pg_catalog.~) '^[A-Z0-9_:-]{1,64}$'),
  CONSTRAINT chk_fcm_notification_dispatches_lease_consistency
    CHECK (
      status <> 'processing'
      OR (lease_expires_at IS NOT NULL AND lease_token IS NOT NULL)
    ),
  CONSTRAINT chk_fcm_notification_dispatches_completed_consistency
    CHECK (
      status NOT IN ('completed', 'no_enabled_devices')
      OR completed_at IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_fcm_notification_dispatches_pending
  ON public.fcm_notification_dispatches (status, lease_expires_at, updated_at)
  WHERE status IN ('processing', 'retryable_failed', 'config_error', 'exhausted');

-- Additive index to keep recent unprocessed scans fast without altering owner_notifications behavior
CREATE INDEX IF NOT EXISTS idx_owner_notifications_created_at
  ON public.owner_notifications (created_at ASC);

ALTER TABLE public.fcm_notification_dispatches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fcm_notification_dispatches FROM PUBLIC;
REVOKE ALL ON TABLE public.fcm_notification_dispatches FROM anon;
REVOKE ALL ON TABLE public.fcm_notification_dispatches FROM authenticated;
REVOKE ALL ON TABLE public.fcm_notification_dispatches FROM service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.fcm_notification_dispatches TO service_role;

-- 4. Hardened RPC: discover recent unprocessed owner_notifications (never touches historical rows)
CREATE OR REPLACE FUNCTION public.list_unprocessed_fcm_notifications(
  p_limit integer DEFAULT 20,
  p_now timestamptz DEFAULT pg_catalog.now(),
  p_lookback_hours integer DEFAULT 24,
  p_since timestamptz DEFAULT NULL
)
RETURNS TABLE (notification_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, pg_catalog.now());
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 20), 50));
  v_lookback_hours integer := GREATEST(1, LEAST(COALESCE(p_lookback_hours, 24), 168));
  v_enabled_since timestamptz;
  v_cutoff timestamptz;
BEGIN
  SELECT s.enabled_since
  INTO v_enabled_since
  FROM public.fcm_dispatch_state AS s
  WHERE s.id = 1;

  -- Fail closed: if watermark row is missing, never scan historical notifications
  IF v_enabled_since IS NULL THEN
    RAISE EXCEPTION 'fcm_dispatch_state watermark (id = 1) is missing'
      USING ERRCODE = '55000';
  END IF;

  v_cutoff := GREATEST(
    v_enabled_since,
    v_now - pg_catalog.make_interval(hours => v_lookback_hours)
  );
  IF p_since IS NOT NULL AND p_since > v_cutoff THEN
    v_cutoff := p_since;
  END IF;

  RETURN QUERY
  SELECT n.id
  FROM public.owner_notifications AS n
  WHERE n.created_at >= v_cutoff
    AND n.created_at <= v_now
    AND NOT EXISTS (
      SELECT 1
      FROM public.fcm_notification_dispatches AS d
      WHERE d.notification_id = n.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.fcm_delivery_attempts AS a
      WHERE a.notification_id = n.id
    )
  ORDER BY n.created_at ASC
  LIMIT v_limit;
END;
$$;

-- 5. Hardened atomic notification-level claim RPC
CREATE OR REPLACE FUNCTION public.claim_fcm_notification_dispatch(
  p_notification_id uuid,
  p_lease_seconds integer DEFAULT 60,
  p_max_attempts integer DEFAULT 8,
  p_now timestamptz DEFAULT pg_catalog.now(),
  p_allow_config_error_retry boolean DEFAULT false,
  p_allow_exhausted_retry boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, pg_catalog.now());
  v_lease_secs integer := GREATEST(10, LEAST(COALESCE(p_lease_seconds, 60), 300));
  v_max_attempts integer := GREATEST(1, LEAST(COALESCE(p_max_attempts, 8), 20));
  v_lease_expires_at timestamptz := v_now + pg_catalog.make_interval(secs => v_lease_secs);
  v_new_lease_token uuid := pg_catalog.gen_random_uuid();
  v_allow_config_retry boolean := COALESCE(p_allow_config_error_retry, false);
  v_allow_exhausted_retry boolean := COALESCE(p_allow_exhausted_retry, false);
  v_status text;
  v_attempt_count integer;
  v_existing_lease_expires_at timestamptz;
BEGIN
  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'notification_id is required' USING ERRCODE = '22023';
  END IF;

  -- Step A: First dispatch attempt for this notification
  INSERT INTO public.fcm_notification_dispatches (
    notification_id,
    status,
    attempt_count,
    last_attempt_at,
    lease_expires_at,
    lease_token,
    created_at,
    updated_at
  )
  VALUES (
    p_notification_id,
    'processing',
    1,
    v_now,
    v_lease_expires_at,
    v_new_lease_token,
    v_now,
    v_now
  )
  ON CONFLICT (notification_id) DO NOTHING
  RETURNING status, attempt_count, lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'claimed', true,
      'status', v_status,
      'attempt_count', v_attempt_count,
      'lease_token', v_new_lease_token,
      'lease_expires_at', v_existing_lease_expires_at
    );
  END IF;

  -- Step B1: On automatic runs ONLY, transition retryable/expired rows at max_attempts to 'exhausted'
  UPDATE public.fcm_notification_dispatches AS d
  SET status = 'exhausted',
      lease_expires_at = NULL,
      lease_token = NULL,
      last_error_code = COALESCE(d.last_error_code, 'MAX_ATTEMPTS_REACHED'),
      updated_at = v_now
  WHERE d.notification_id = p_notification_id
    AND NOT v_allow_exhausted_retry
    AND d.attempt_count >= v_max_attempts
    AND (
      d.status = 'retryable_failed'
      OR (d.status = 'processing' AND d.lease_expires_at <= v_now)
    )
  RETURNING d.status, d.attempt_count, d.lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'claimed', false,
      'status', v_status,
      'attempt_count', v_attempt_count,
      'lease_expires_at', v_existing_lease_expires_at
    );
  END IF;

  -- Step B2: Claim eligible row.
  -- Manual recovery (v_allow_exhausted_retry = true) can reclaim 'exhausted',
  -- 'retryable_failed' (>= max_attempts), or expired 'processing' (>= max_attempts)
  -- in a single run, while active (unexpired) 'processing' leases stay protected.
  UPDATE public.fcm_notification_dispatches AS d
  SET status = 'processing',
      attempt_count = d.attempt_count + 1,
      last_attempt_at = v_now,
      lease_expires_at = v_lease_expires_at,
      lease_token = v_new_lease_token,
      updated_at = v_now
  WHERE d.notification_id = p_notification_id
    AND (
      (
        d.attempt_count < v_max_attempts
        AND (
          d.status = 'retryable_failed'
          OR (d.status = 'processing' AND d.lease_expires_at <= v_now)
        )
      )
      OR (v_allow_config_retry AND d.status = 'config_error')
      OR (
        v_allow_exhausted_retry
        AND (
          d.status = 'exhausted'
          OR (
            d.attempt_count >= v_max_attempts
            AND (
              d.status = 'retryable_failed'
              OR (d.status = 'processing' AND d.lease_expires_at <= v_now)
            )
          )
        )
      )
    )
  RETURNING d.status, d.attempt_count, d.lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'claimed', true,
      'status', v_status,
      'attempt_count', v_attempt_count,
      'lease_token', v_new_lease_token,
      'lease_expires_at', v_existing_lease_expires_at
    );
  END IF;

  -- Step C: Row exists in non-claimable state ('completed', 'no_enabled_devices', active 'processing', 'config_error', or 'exhausted')
  SELECT d.status, d.attempt_count, d.lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at
  FROM public.fcm_notification_dispatches AS d
  WHERE d.notification_id = p_notification_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'claimed', false,
      'status', 'conflict',
      'attempt_count', 0
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'claimed', false,
    'status', v_status,
    'attempt_count', v_attempt_count,
    'lease_expires_at', v_existing_lease_expires_at
  );
END;
$$;

-- 6. Hardened atomic fenced notification-level completion RPC
CREATE OR REPLACE FUNCTION public.complete_fcm_notification_dispatch(
  p_notification_id uuid,
  p_lease_token uuid,
  p_status text,
  p_error_code text DEFAULT NULL,
  p_max_attempts integer DEFAULT 8,
  p_now timestamptz DEFAULT pg_catalog.now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, pg_catalog.now());
  v_max_attempts integer := GREATEST(1, LEAST(COALESCE(p_max_attempts, 8), 20));
  v_safe_error_code text := NULL;
  v_status text;
  v_attempt_count integer;
  v_existing_status text;
BEGIN
  IF p_notification_id IS NULL OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'notification_id and lease_token are required' USING ERRCODE = '22023';
  END IF;

  IF p_status IS NULL
     OR p_status NOT IN ('completed', 'no_enabled_devices', 'retryable_failed', 'config_error', 'exhausted') THEN
    RAISE EXCEPTION 'Invalid notification dispatch completion status' USING ERRCODE = '22023';
  END IF;

  IF p_status NOT IN ('completed', 'no_enabled_devices')
     AND p_error_code IS NOT NULL
     AND pg_catalog.length(pg_catalog.btrim(p_error_code)) > 0 THEN
    IF pg_catalog.upper(pg_catalog.btrim(p_error_code)) OPERATOR(pg_catalog.~) '^[A-Z0-9_:-]{1,64}$' THEN
      v_safe_error_code := pg_catalog.upper(pg_catalog.btrim(p_error_code));
    ELSE
      v_safe_error_code := 'UNKNOWN_ERROR';
    END IF;
  END IF;

  UPDATE public.fcm_notification_dispatches AS d
  SET status = CASE
        WHEN p_status = 'retryable_failed' AND d.attempt_count >= v_max_attempts THEN 'exhausted'
        ELSE p_status
      END,
      completed_at = CASE
        WHEN p_status IN ('completed', 'no_enabled_devices') THEN COALESCE(d.completed_at, v_now)
        ELSE d.completed_at
      END,
      last_error_code = CASE
        WHEN p_status IN ('completed', 'no_enabled_devices') THEN NULL
        WHEN p_status = 'retryable_failed' AND d.attempt_count >= v_max_attempts
          THEN COALESCE(v_safe_error_code, 'MAX_ATTEMPTS_REACHED')
        ELSE v_safe_error_code
      END,
      lease_expires_at = NULL,
      lease_token = NULL,
      updated_at = v_now
  WHERE d.notification_id = p_notification_id
    AND d.status = 'processing'
    AND d.lease_token = p_lease_token
  RETURNING d.status, d.attempt_count
  INTO v_status, v_attempt_count;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'updated', true,
      'status', v_status,
      'attempt_count', v_attempt_count
    );
  END IF;

  SELECT d.status
  INTO v_existing_status
  FROM public.fcm_notification_dispatches AS d
  WHERE d.notification_id = p_notification_id;

  RETURN pg_catalog.jsonb_build_object(
    'updated', false,
    'status', COALESCE(v_existing_status, 'missing')
  );
END;
$$;

-- 7. Restrict RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.list_unprocessed_fcm_notifications(integer, timestamptz, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_fcm_notification_dispatch(uuid, integer, integer, timestamptz, boolean, boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_fcm_notification_dispatch(uuid, uuid, text, text, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.list_unprocessed_fcm_notifications(integer, timestamptz, integer, timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_fcm_notification_dispatch(uuid, integer, integer, timestamptz, boolean, boolean)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_fcm_notification_dispatch(uuid, uuid, text, text, integer, timestamptz)
  TO service_role;

-- 8. Post-change security & integrity assertions
DO $$
DECLARE
  v_list_proc regprocedure := 'public.list_unprocessed_fcm_notifications(integer, timestamptz, integer, timestamptz)'::regprocedure;
  v_claim_proc regprocedure := 'public.claim_fcm_notification_dispatch(uuid, integer, integer, timestamptz, boolean, boolean)'::regprocedure;
  v_complete_proc regprocedure := 'public.complete_fcm_notification_dispatch(uuid, uuid, text, text, integer, timestamptz)'::regprocedure;
  v_proc record;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.fcm_dispatch_state WHERE id = 1
  ) THEN
    RAISE EXCEPTION 'Post-check failed: public.fcm_dispatch_state watermark row (id = 1) is missing.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'fcm_notification_dispatches'
      AND c.relrowsecurity = true
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'fcm_dispatch_state'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Post-check failed: RLS must be enabled on fcm_notification_dispatches and fcm_dispatch_state.';
  END IF;

  IF pg_catalog.has_table_privilege('anon', 'public.fcm_notification_dispatches', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'public.fcm_notification_dispatches', 'INSERT')
     OR pg_catalog.has_table_privilege('anon', 'public.fcm_notification_dispatches', 'UPDATE')
     OR pg_catalog.has_table_privilege('anon', 'public.fcm_notification_dispatches', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.fcm_notification_dispatches', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.fcm_notification_dispatches', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.fcm_notification_dispatches', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.fcm_notification_dispatches', 'DELETE')
     OR pg_catalog.has_table_privilege('anon', 'public.fcm_dispatch_state', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.fcm_dispatch_state', 'SELECT') THEN
    RAISE EXCEPTION 'Post-check failed: anon/authenticated must NOT have privileges on FCM dispatch tables.';
  END IF;

  IF NOT pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'INSERT')
     OR NOT pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'UPDATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'REFERENCES')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_notification_dispatches', 'TRIGGER')
     OR NOT pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'INSERT')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'UPDATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'REFERENCES')
     OR pg_catalog.has_table_privilege('service_role', 'public.fcm_dispatch_state', 'TRIGGER') THEN
    RAISE EXCEPTION 'Post-check failed: service_role privileges on FCM dispatch tables do not match the strict minimum.';
  END IF;

  IF pg_catalog.has_function_privilege('anon', v_list_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_list_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_claim_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_claim_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_complete_proc, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_complete_proc, 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: anon/authenticated must NOT execute FCM dispatch RPCs.';
  END IF;

  IF NOT pg_catalog.has_function_privilege('service_role', v_list_proc, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', v_claim_proc, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', v_complete_proc, 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: service_role lacks EXECUTE on FCM dispatch RPCs.';
  END IF;

  FOR v_proc IN
    SELECT p.proname, p.prosecdef, p.proconfig, pg_catalog.pg_get_userbyid(p.proowner) AS owner_name
    FROM pg_catalog.pg_proc p
    WHERE p.oid IN (v_list_proc, v_claim_proc, v_complete_proc)
  LOOP
    IF NOT v_proc.prosecdef THEN
      RAISE EXCEPTION 'Post-check failed: % must be SECURITY DEFINER.', v_proc.proname;
    END IF;

    IF v_proc.owner_name IN ('anon', 'authenticated', 'public') THEN
      RAISE EXCEPTION 'Post-check failed: % must not be owned by %.', v_proc.proname, v_proc.owner_name;
    END IF;

    IF v_proc.proconfig IS NULL
       OR NOT EXISTS (
         SELECT 1
         FROM pg_catalog.unnest(v_proc.proconfig) AS cfg
         WHERE cfg IN ('search_path=""', 'search_path=')
       ) THEN
      RAISE EXCEPTION 'Post-check failed: % must enforce empty search_path (got %).', v_proc.proname, v_proc.proconfig;
    END IF;
  END LOOP;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.complete_fcm_notification_dispatch(uuid, uuid, text, text, integer, timestamptz);
-- DROP FUNCTION IF EXISTS public.claim_fcm_notification_dispatch(uuid, integer, integer, timestamptz, boolean, boolean);
-- DROP FUNCTION IF EXISTS public.list_unprocessed_fcm_notifications(integer, timestamptz, integer, timestamptz);
-- DROP INDEX IF EXISTS public.idx_owner_notifications_created_at;
-- DROP TABLE IF EXISTS public.fcm_notification_dispatches;
-- DROP TABLE IF EXISTS public.fcm_dispatch_state;
-- COMMIT;
-- ============================================================================
