-- ============================================================================
-- Migration: 20261219000600_create_fcm_delivery_attempts.sql
-- Purpose:
--   Create persistent, privacy-safe FCM delivery tracking and atomic lease-based
--   claiming/completion RPCs to prevent duplicate push sends across concurrent
--   requests and Webhook retries.
--
-- Design & Security guarantees:
--   1. Stores ONLY SHA-256 hex digest of FCM registration token (`device_token_hash`).
--      Raw FCM tokens are NEVER stored in this table.
--   2. Unique constraint on (notification_id, device_token_hash) guarantees one row
--      per notification per device.
--   3. Statuses: 'sending', 'sent', 'retryable_failed', 'permanent_failed', 'config_error'.
--   4. Concurrency protection: `claim_fcm_delivery_attempt` uses atomic
--      INSERT ... ON CONFLICT DO NOTHING + conditional UPDATE with a fencing
--      `lease_token` and `lease_expires_at` so two simultaneous calls cannot both
--      claim and send the same notification to the same device.
--   5. Stale lease recovery: if a worker crashes while 'sending', retries may
--      reclaim the row once `lease_expires_at <= now()`, rotating `lease_token`
--      so the stalled worker cannot later overwrite a newer 'sent' outcome.
--   6. Safe error codes only: `last_error_code` is strictly constrained to short
--      uppercase codes (no raw Firebase error bodies or tokens).
--   7. RLS is enabled with ZERO grants or policies for `anon` or `authenticated`.
--      Access to the table and both RPCs is restricted strictly to `service_role`.
--
-- IMPORTANT:
--   - PREPARED FOR MANUAL REVIEW ONLY — DO NOT APPLY AUTOMATICALLY.
--   - Target project: Supabase DEV (upelseojppxdafoahudi).
--   - Prerequisite: public.owner_notifications must exist (id uuid PK).
--   - Honest delivery semantics: at-least-once / best-effort deduplication, NOT
--     strictly guaranteed exactly-once (if FCM accepts a message and the Edge
--     Function crashes before `complete_fcm_delivery_attempt` commits, a retry
--     after lease expiry could resend; Android `tag`/`collapse_key` mitigates
--     visible duplicates on the device).
-- ============================================================================

BEGIN;

-- 1. Pre-flight checks
DO $$
BEGIN
  IF to_regclass('public.owner_notifications') IS NULL THEN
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
END $$;

-- 2. Persistent delivery attempts table (no raw device tokens stored)
CREATE TABLE IF NOT EXISTS public.fcm_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.owner_notifications(id) ON DELETE CASCADE,
  device_token_hash text NOT NULL,
  status text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  lease_expires_at timestamptz,
  lease_token uuid,
  sent_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_fcm_delivery_attempts_notification_device
    UNIQUE (notification_id, device_token_hash),
  CONSTRAINT chk_fcm_delivery_attempts_token_hash_hex
    CHECK (device_token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_fcm_delivery_attempts_status
    CHECK (status IN ('sending', 'sent', 'retryable_failed', 'permanent_failed', 'config_error')),
  CONSTRAINT chk_fcm_delivery_attempts_attempt_count_nonneg
    CHECK (attempt_count >= 0),
  CONSTRAINT chk_fcm_delivery_attempts_error_code_safe
    CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_:-]{1,64}$'),
  CONSTRAINT chk_fcm_delivery_attempts_sent_consistency
    CHECK (status <> 'sent' OR sent_at IS NOT NULL),
  CONSTRAINT chk_fcm_delivery_attempts_lease_consistency
    CHECK (
      status <> 'sending'
      OR (lease_expires_at IS NOT NULL AND lease_token IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_fcm_delivery_attempts_status_lease
  ON public.fcm_delivery_attempts (status, lease_expires_at)
  WHERE status IN ('sending', 'retryable_failed');

-- 3. Strict RLS & privilege lockdown (service_role only; zero anon/authenticated access)
ALTER TABLE public.fcm_delivery_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fcm_delivery_attempts FROM PUBLIC;
REVOKE ALL ON TABLE public.fcm_delivery_attempts FROM anon;
REVOKE ALL ON TABLE public.fcm_delivery_attempts FROM authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.fcm_delivery_attempts TO service_role;

-- 4. Atomic claim RPC with lease + fencing token
CREATE OR REPLACE FUNCTION public.claim_fcm_delivery_attempt(
  p_notification_id uuid,
  p_device_token_hash text,
  p_lease_seconds integer DEFAULT 60,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  v_lease_secs integer := GREATEST(10, LEAST(COALESCE(p_lease_seconds, 60), 300));
  v_lease_expires_at timestamptz := v_now + make_interval(secs => v_lease_secs);
  v_new_lease_token uuid := gen_random_uuid();
  v_status text;
  v_attempt_count integer;
  v_existing_lease_expires_at timestamptz;
BEGIN
  IF p_notification_id IS NULL THEN
    RAISE EXCEPTION 'notification_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_device_token_hash IS NULL OR p_device_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'device_token_hash must be a 64-character lowercase SHA-256 hex digest'
      USING ERRCODE = '22023';
  END IF;

  -- Step A: First attempt for this (notification_id, device_token_hash)
  INSERT INTO public.fcm_delivery_attempts (
    notification_id,
    device_token_hash,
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
    p_device_token_hash,
    'sending',
    1,
    v_now,
    v_lease_expires_at,
    v_new_lease_token,
    v_now,
    v_now
  )
  ON CONFLICT (notification_id, device_token_hash) DO NOTHING
  RETURNING status, attempt_count, lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'claimed', true,
      'status', v_status,
      'attempt_count', v_attempt_count,
      'lease_token', v_new_lease_token,
      'lease_expires_at', v_existing_lease_expires_at
    );
  END IF;

  -- Step B: Reclaim ONLY if previously retryable_failed OR active 'sending' lease expired
  UPDATE public.fcm_delivery_attempts
  SET status = 'sending',
      attempt_count = attempt_count + 1,
      last_attempt_at = v_now,
      lease_expires_at = v_lease_expires_at,
      lease_token = v_new_lease_token,
      updated_at = v_now
  WHERE notification_id = p_notification_id
    AND device_token_hash = p_device_token_hash
    AND (
      status = 'retryable_failed'
      OR (status = 'sending' AND lease_expires_at <= v_now)
    )
  RETURNING status, attempt_count, lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'claimed', true,
      'status', v_status,
      'attempt_count', v_attempt_count,
      'lease_token', v_new_lease_token,
      'lease_expires_at', v_existing_lease_expires_at
    );
  END IF;

  -- Step C: Row exists in a non-claimable state ('sent', active 'sending', 'permanent_failed', 'config_error')
  SELECT status, attempt_count, lease_expires_at
  INTO v_status, v_attempt_count, v_existing_lease_expires_at
  FROM public.fcm_delivery_attempts
  WHERE notification_id = p_notification_id
    AND device_token_hash = p_device_token_hash;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'status', 'conflict',
      'attempt_count', 0
    );
  END IF;

  RETURN jsonb_build_object(
    'claimed', false,
    'status', v_status,
    'attempt_count', v_attempt_count,
    'lease_expires_at', v_existing_lease_expires_at
  );
END;
$$;

-- 5. Atomic fenced completion RPC (prevents stale workers from overwriting newer results)
CREATE OR REPLACE FUNCTION public.complete_fcm_delivery_attempt(
  p_notification_id uuid,
  p_device_token_hash text,
  p_lease_token uuid,
  p_status text,
  p_error_code text DEFAULT NULL,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  v_safe_error_code text := NULL;
  v_status text;
  v_attempt_count integer;
  v_existing_status text;
BEGIN
  IF p_notification_id IS NULL OR p_lease_token IS NULL THEN
    RAISE EXCEPTION 'notification_id and lease_token are required' USING ERRCODE = '22023';
  END IF;

  IF p_device_token_hash IS NULL OR p_device_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'device_token_hash must be a 64-character lowercase SHA-256 hex digest'
      USING ERRCODE = '22023';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('sent', 'retryable_failed', 'permanent_failed', 'config_error') THEN
    RAISE EXCEPTION 'Invalid completion status' USING ERRCODE = '22023';
  END IF;

  IF p_status <> 'sent' AND p_error_code IS NOT NULL AND length(btrim(p_error_code)) > 0 THEN
    IF upper(btrim(p_error_code)) ~ '^[A-Z0-9_:-]{1,64}$' THEN
      v_safe_error_code := upper(btrim(p_error_code));
    ELSE
      v_safe_error_code := 'UNKNOWN_ERROR';
    END IF;
  END IF;

  UPDATE public.fcm_delivery_attempts
  SET status = p_status,
      sent_at = CASE WHEN p_status = 'sent' THEN COALESCE(sent_at, v_now) ELSE sent_at END,
      last_error_code = CASE WHEN p_status = 'sent' THEN NULL ELSE v_safe_error_code END,
      lease_expires_at = NULL,
      lease_token = NULL,
      updated_at = v_now
  WHERE notification_id = p_notification_id
    AND device_token_hash = p_device_token_hash
    AND status = 'sending'
    AND lease_token = p_lease_token
  RETURNING status, attempt_count
  INTO v_status, v_attempt_count;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'updated', true,
      'status', v_status,
      'attempt_count', v_attempt_count
    );
  END IF;

  SELECT status
  INTO v_existing_status
  FROM public.fcm_delivery_attempts
  WHERE notification_id = p_notification_id
    AND device_token_hash = p_device_token_hash;

  RETURN jsonb_build_object(
    'updated', false,
    'status', COALESCE(v_existing_status, 'missing')
  );
END;
$$;

-- 6. Restrict RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz)
  TO service_role;

-- 7. Post-change security assertions
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'fcm_delivery_attempts'
      AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'Post-check failed: RLS must be enabled on public.fcm_delivery_attempts.';
  END IF;

  IF has_table_privilege('anon', 'public.fcm_delivery_attempts', 'SELECT')
     OR has_table_privilege('anon', 'public.fcm_delivery_attempts', 'INSERT')
     OR has_table_privilege('anon', 'public.fcm_delivery_attempts', 'UPDATE')
     OR has_table_privilege('anon', 'public.fcm_delivery_attempts', 'DELETE')
     OR has_table_privilege('authenticated', 'public.fcm_delivery_attempts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.fcm_delivery_attempts', 'INSERT')
     OR has_table_privilege('authenticated', 'public.fcm_delivery_attempts', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.fcm_delivery_attempts', 'DELETE') THEN
    RAISE EXCEPTION 'Post-check failed: anon/authenticated must NOT have privileges on public.fcm_delivery_attempts.';
  END IF;

  IF has_table_privilege('service_role', 'public.fcm_delivery_attempts', 'DELETE') THEN
    RAISE EXCEPTION 'Post-check failed: service_role does not need DELETE on public.fcm_delivery_attempts.';
  END IF;

  IF has_function_privilege('anon', 'public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: anon/authenticated must NOT execute FCM delivery RPCs.';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Post-check failed: service_role lacks EXECUTE on FCM delivery RPCs.';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.complete_fcm_delivery_attempt(uuid, text, uuid, text, text, timestamptz);
-- DROP FUNCTION IF EXISTS public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz);
-- DROP TABLE IF EXISTS public.fcm_delivery_attempts;
-- COMMIT;
-- ============================================================================
