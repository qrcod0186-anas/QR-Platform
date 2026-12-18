-- ============================================================================
-- Migration: 202612170001_card_activation_reservation_and_lifecycle.sql
-- Purpose:
--   1. Two-step QR card activation (reservation lock -> service data save -> atomic activation).
--   2. Safe ownership verification & reservation expiration/release.
--   3. Card lifecycle management:
--      - update_my_car_profile (edit vehicle details & visibility flags)
--      - pause_my_card / resume_my_card (distinguishing user_paused vs admin_suspended)
--      - deactivate_my_card (closes active service link preserving FK history, keeps ownership)
--      - relinquish_my_card (irreversible transfer/relinquish keeping qr_cards & history)
--   4. Updated get_my_cards() returning pause_reason flags & excluding transferred cards.
--
-- IMPORTANT: Standalone migration for manual review on Supabase DEV (upelseojppxdafoahudi).
-- Verify actual column names of qr_cards, car_vehicle_profiles, card_activations,
-- card_ownership_history, and card_service_history on DEV before running.
-- ============================================================================

BEGIN;

-- 1. Support columns on public.qr_cards for reservation locking & pause reason distinction
ALTER TABLE public.qr_cards
  ADD COLUMN IF NOT EXISTS reserved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reserved_until timestamptz,
  ADD COLUMN IF NOT EXISTS reservation_id uuid,
  ADD COLUMN IF NOT EXISTS pause_reason text CHECK (pause_reason IN ('user', 'admin'));

CREATE INDEX IF NOT EXISTS idx_qr_cards_reserved_by_until
  ON public.qr_cards (reserved_by, reserved_until)
  WHERE reserved_by IS NOT NULL;

-- 2. Optional service history audit table for deactivate_my_card (preserves ON DELETE RESTRICT integrity)
CREATE TABLE IF NOT EXISTS public.card_service_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id uuid NOT NULL REFERENCES public.qr_cards(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL,
  service_code text NOT NULL,
  snapshot_json jsonb NOT NULL,
  ended_reason text NOT NULL,
  ended_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Step 1: Reserve card for activation without activating prematurely
CREATE OR REPLACE FUNCTION public.reserve_card_for_activation(p_qr_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_account_status text;
  v_token_hash text;
  v_card record;
  v_reservation_id uuid := gen_random_uuid();
  v_reserved_until timestamptz := now() + interval '10 minutes';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT account_status INTO v_account_status
  FROM public.profiles
  WHERE id = v_uid;

  IF COALESCE(v_account_status, '') <> 'active' THEN
    RAISE EXCEPTION 'account_inactive';
  END IF;

  IF p_qr_token IS NULL OR length(trim(p_qr_token)) < 6 THEN
    RAISE EXCEPTION 'invalid_qr';
  END IF;

  v_token_hash := encode(extensions.digest(convert_to(trim(p_qr_token), 'UTF8'), 'sha256'), 'hex');

  SELECT
    c.id,
    c.serial_number,
    c.status,
    c.owner_user_id,
    c.reserved_by,
    c.reserved_until,
    c.service_id,
    s.code AS service_code,
    s.name_ar AS service_name_ar,
    s.name_en AS service_name_en
  INTO v_card
  FROM public.qr_cards c
  JOIN public.services s ON s.id = c.service_id
  WHERE c.qr_token_hash = v_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'qr_not_found';
  END IF;

  -- Reject already active, paused, admin-suspended, transferred, or revoked cards
  IF v_card.status IN ('active', 'user_paused', 'paused', 'admin_suspended', 'suspended', 'transferred', 'relinquished', 'revoked') THEN
    RAISE EXCEPTION 'already_activated';
  END IF;

  -- If deactivated, only original owner may re-activate
  IF v_card.status = 'deactivated' AND v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'already_owned';
  END IF;

  -- Reject if currently reserved by a different user and lock has not expired
  IF v_card.reserved_by IS NOT NULL
     AND v_card.reserved_by <> v_uid
     AND v_card.reserved_until IS NOT NULL
     AND v_card.reserved_until > now() THEN
    RAISE EXCEPTION 'reservation_conflict';
  END IF;

  UPDATE public.qr_cards
  SET
    status = 'pending_activation',
    reserved_by = v_uid,
    reserved_until = v_reserved_until,
    reservation_id = v_reservation_id
  WHERE id = v_card.id;

  RETURN jsonb_build_object(
    'ok', true,
    'reservation_id', v_reservation_id,
    'card_id', v_card.id,
    'serial_number', v_card.serial_number,
    'service_id', v_card.service_id,
    'service_code', v_card.service_code,
    'service_name_ar', v_card.service_name_ar,
    'service_name_en', v_card.service_name_en,
    'reserved_until', v_reserved_until
  );
END;
$$;

-- 4. Release reservation safely if user cancels step 2 before saving service data
CREATE OR REPLACE FUNCTION public.release_card_reservation(
  p_card_id uuid,
  p_reservation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT id, status, owner_user_id, reserved_by, reservation_id
  INTO v_card
  FROM public.qr_cards
  WHERE id = p_card_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF v_card.status = 'pending_activation'
     AND v_card.reserved_by = v_uid
     AND (p_reservation_id IS NULL OR v_card.reservation_id = p_reservation_id) THEN
    UPDATE public.qr_cards
    SET
      status = CASE WHEN owner_user_id = v_uid THEN 'deactivated' ELSE 'unactivated' END,
      reserved_by = NULL,
      reserved_until = NULL,
      reservation_id = NULL
    WHERE id = p_card_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5. Step 2: Atomically save car vehicle profile and activate card
CREATE OR REPLACE FUNCTION public.complete_card_activation_car(
  p_card_id uuid,
  p_reservation_id uuid,
  p_vehicle_label text,
  p_vehicle_color text,
  p_plate_hint text,
  p_show_owner_name boolean,
  p_show_vehicle_label boolean,
  p_show_vehicle_color boolean,
  p_show_plate_hint boolean,
  p_show_phone boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
  v_clean_label text := NULLIF(trim(COALESCE(p_vehicle_label, '')), '');
  v_clean_color text := NULLIF(trim(COALESCE(p_vehicle_color, '')), '');
  v_clean_plate text := NULLIF(trim(COALESCE(p_plate_hint, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_clean_label IS NULL OR length(v_clean_label) < 2 THEN
    RAISE EXCEPTION 'vehicle_label is required';
  END IF;

  SELECT c.*, s.code AS service_code
  INTO v_card
  FROM public.qr_cards c
  JOIN public.services s ON s.id = c.service_id
  WHERE c.id = p_card_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'card not found';
  END IF;

  IF v_card.service_code <> 'car' THEN
    RAISE EXCEPTION 'invalid service for car profile';
  END IF;

  IF v_card.status <> 'pending_activation' OR v_card.reserved_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'reservation_conflict';
  END IF;

  IF v_card.reservation_id IS DISTINCT FROM p_reservation_id THEN
    RAISE EXCEPTION 'reservation_conflict';
  END IF;

  IF v_card.reserved_until IS NULL OR v_card.reserved_until < now() THEN
    -- Revert expired reservation
    UPDATE public.qr_cards
    SET
      status = CASE WHEN owner_user_id = v_uid THEN 'deactivated' ELSE 'unactivated' END,
      reserved_by = NULL,
      reserved_until = NULL,
      reservation_id = NULL
    WHERE id = p_card_id;
    RAISE EXCEPTION 'reservation_expired';
  END IF;

  INSERT INTO public.car_vehicle_profiles (
    card_id,
    owner_user_id,
    vehicle_label,
    vehicle_color,
    plate_hint,
    show_owner_name,
    show_vehicle_label,
    show_vehicle_color,
    show_plate_hint,
    show_phone,
    updated_at
  )
  VALUES (
    p_card_id,
    v_uid,
    v_clean_label,
    v_clean_color,
    v_clean_plate,
    COALESCE(p_show_owner_name, true),
    COALESCE(p_show_vehicle_label, true),
    COALESCE(p_show_vehicle_color, true),
    COALESCE(p_show_plate_hint, true),
    COALESCE(p_show_phone, true),
    now()
  )
  ON CONFLICT (card_id) DO UPDATE SET
    owner_user_id = EXCLUDED.owner_user_id,
    vehicle_label = EXCLUDED.vehicle_label,
    vehicle_color = EXCLUDED.vehicle_color,
    plate_hint = EXCLUDED.plate_hint,
    show_owner_name = EXCLUDED.show_owner_name,
    show_vehicle_label = EXCLUDED.show_vehicle_label,
    show_vehicle_color = EXCLUDED.show_vehicle_color,
    show_plate_hint = EXCLUDED.show_plate_hint,
    show_phone = EXCLUDED.show_phone,
    updated_at = now();

  UPDATE public.qr_cards
  SET
    status = 'active',
    owner_user_id = v_uid,
    activated_at = COALESCE(activated_at, now()),
    pause_reason = NULL,
    reserved_by = NULL,
    reserved_until = NULL,
    reservation_id = NULL
  WHERE id = p_card_id;

  RETURN jsonb_build_object(
    'ok', true,
    'card_id', p_card_id,
    'status', 'active'
  );
END;
$$;

-- 6. Edit vehicle profile without changing serial_number / qr_token_hash / activated_at
CREATE OR REPLACE FUNCTION public.update_my_car_profile(
  p_card_id uuid,
  p_vehicle_label text,
  p_vehicle_color text,
  p_plate_hint text,
  p_show_owner_name boolean,
  p_show_vehicle_label boolean,
  p_show_vehicle_color boolean,
  p_show_plate_hint boolean,
  p_show_phone boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
  v_clean_label text := NULLIF(trim(COALESCE(p_vehicle_label, '')), '');
  v_clean_color text := NULLIF(trim(COALESCE(p_vehicle_color, '')), '');
  v_clean_plate text := NULLIF(trim(COALESCE(p_plate_hint, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_clean_label IS NULL OR length(v_clean_label) < 2 THEN
    RAISE EXCEPTION 'vehicle_label is required';
  END IF;

  SELECT id, status, owner_user_id, pause_reason
  INTO v_card
  FROM public.qr_cards
  WHERE id = p_card_id
  FOR UPDATE;

  IF NOT FOUND OR v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not owner' USING ERRCODE = '42501';
  END IF;

  IF v_card.status IN ('admin_suspended', 'suspended', 'revoked', 'transferred', 'relinquished', 'deactivated') THEN
    RAISE EXCEPTION 'card_unavailable';
  END IF;

  UPDATE public.car_vehicle_profiles
  SET
    vehicle_label = v_clean_label,
    vehicle_color = v_clean_color,
    plate_hint = v_clean_plate,
    show_owner_name = COALESCE(p_show_owner_name, true),
    show_vehicle_label = COALESCE(p_show_vehicle_label, true),
    show_vehicle_color = COALESCE(p_show_vehicle_color, true),
    show_plate_hint = COALESCE(p_show_plate_hint, true),
    show_phone = COALESCE(p_show_phone, true),
    updated_at = now()
  WHERE card_id = p_card_id
    AND owner_user_id = v_uid;

  IF NOT FOUND THEN
    INSERT INTO public.car_vehicle_profiles (
      card_id, owner_user_id, vehicle_label, vehicle_color, plate_hint,
      show_owner_name, show_vehicle_label, show_vehicle_color, show_plate_hint, show_phone, updated_at
    ) VALUES (
      p_card_id, v_uid, v_clean_label, v_clean_color, v_clean_plate,
      COALESCE(p_show_owner_name, true), COALESCE(p_show_vehicle_label, true),
      COALESCE(p_show_vehicle_color, true), COALESCE(p_show_plate_hint, true),
      COALESCE(p_show_phone, true), now()
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'card_id', p_card_id);
END;
$$;

-- 7. User temporary pause
CREATE OR REPLACE FUNCTION public.pause_my_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT id, status, owner_user_id
  INTO v_card
  FROM public.qr_cards
  WHERE id = p_card_id
  FOR UPDATE;

  IF NOT FOUND OR v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not owner' USING ERRCODE = '42501';
  END IF;

  IF v_card.status <> 'active' THEN
    RAISE EXCEPTION 'card_not_active';
  END IF;

  UPDATE public.qr_cards
  SET status = 'user_paused',
      pause_reason = 'user'
  WHERE id = p_card_id;

  RETURN jsonb_build_object('ok', true, 'card_id', p_card_id, 'status', 'user_paused');
END;
$$;

-- 8. User resume (explicitly blocks admin_suspended / suspended cards)
CREATE OR REPLACE FUNCTION public.resume_my_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT id, status, pause_reason, owner_user_id
  INTO v_card
  FROM public.qr_cards
  WHERE id = p_card_id
  FOR UPDATE;

  IF NOT FOUND OR v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not owner' USING ERRCODE = '42501';
  END IF;

  IF v_card.status IN ('admin_suspended', 'suspended', 'revoked') OR v_card.pause_reason = 'admin' THEN
    RAISE EXCEPTION 'cannot resume admin_suspended card' USING ERRCODE = '42501';
  END IF;

  IF v_card.status NOT IN ('user_paused', 'paused') THEN
    RAISE EXCEPTION 'card_not_paused';
  END IF;

  UPDATE public.qr_cards
  SET status = 'active',
      pause_reason = NULL
  WHERE id = p_card_id;

  RETURN jsonb_build_object('ok', true, 'card_id', p_card_id, 'status', 'active');
END;
$$;

-- 9. Deactivate card (closes active service link into history, keeps owner_user_id for future re-activation)
CREATE OR REPLACE FUNCTION public.deactivate_my_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
  v_profile jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT c.id, c.status, c.pause_reason, c.owner_user_id, s.code AS service_code
  INTO v_card
  FROM public.qr_cards c
  JOIN public.services s ON s.id = c.service_id
  WHERE c.id = p_card_id
  FOR UPDATE;

  IF NOT FOUND OR v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not owner' USING ERRCODE = '42501';
  END IF;

  IF v_card.status IN ('admin_suspended', 'suspended', 'revoked', 'transferred', 'relinquished') OR v_card.pause_reason = 'admin' THEN
    RAISE EXCEPTION 'card_locked';
  END IF;

  SELECT to_jsonb(vp) INTO v_profile
  FROM public.car_vehicle_profiles vp
  WHERE vp.card_id = p_card_id;

  IF v_profile IS NOT NULL THEN
    INSERT INTO public.card_service_history (card_id, owner_user_id, service_code, snapshot_json, ended_reason)
    VALUES (p_card_id, v_uid, v_card.service_code, v_profile, 'user_deactivated');

    -- Clear displayed fields while avoiding FK ON DELETE RESTRICT failures
    UPDATE public.car_vehicle_profiles
    SET
      vehicle_label = NULL,
      vehicle_color = NULL,
      plate_hint = NULL,
      show_owner_name = false,
      show_vehicle_label = false,
      show_vehicle_color = false,
      show_plate_hint = false,
      show_phone = false,
      updated_at = now()
    WHERE card_id = p_card_id;
  END IF;

  UPDATE public.qr_cards
  SET
    status = 'deactivated',
    pause_reason = NULL
  WHERE id = p_card_id;

  RETURN jsonb_build_object('ok', true, 'card_id', p_card_id, 'status', 'deactivated');
END;
$$;

-- 10. Irreversible relinquish/transfer (preserves qr_cards row & ownership history, removes from active owner list)
CREATE OR REPLACE FUNCTION public.relinquish_my_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
  v_profile jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT c.id, c.status, c.pause_reason, c.owner_user_id, s.code AS service_code
  INTO v_card
  FROM public.qr_cards c
  JOIN public.services s ON s.id = c.service_id
  WHERE c.id = p_card_id
  FOR UPDATE;

  IF NOT FOUND OR v_card.owner_user_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not owner' USING ERRCODE = '42501';
  END IF;

  IF v_card.status IN ('admin_suspended', 'suspended', 'revoked') OR v_card.pause_reason = 'admin' THEN
    RAISE EXCEPTION 'admin_suspended';
  END IF;

  SELECT to_jsonb(vp) INTO v_profile
  FROM public.car_vehicle_profiles vp
  WHERE vp.card_id = p_card_id;

  IF v_profile IS NOT NULL THEN
    INSERT INTO public.card_service_history (card_id, owner_user_id, service_code, snapshot_json, ended_reason)
    VALUES (p_card_id, v_uid, v_card.service_code, v_profile, 'user_relinquished');

    UPDATE public.car_vehicle_profiles
    SET
      vehicle_label = NULL,
      vehicle_color = NULL,
      plate_hint = NULL,
      show_owner_name = false,
      show_vehicle_label = false,
      show_vehicle_color = false,
      show_plate_hint = false,
      show_phone = false,
      updated_at = now()
    WHERE card_id = p_card_id;
  END IF;

  -- Record ownership history if table exists in DEV schema
  IF to_regclass('public.card_ownership_history') IS NOT NULL THEN
    INSERT INTO public.card_ownership_history (card_id, owner_user_id, event_type, created_at)
    VALUES (p_card_id, v_uid, 'relinquished', now());
  END IF;

  UPDATE public.qr_cards
  SET
    status = 'transferred',
    owner_user_id = NULL,
    pause_reason = NULL,
    reserved_by = NULL,
    reserved_until = NULL,
    reservation_id = NULL
  WHERE id = p_card_id;

  RETURN jsonb_build_object('ok', true, 'card_id', p_card_id, 'status', 'transferred');
END;
$$;

-- 11. Grants
REVOKE ALL ON FUNCTION public.reserve_card_for_activation(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_card_reservation(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_card_activation_car(uuid, uuid, text, text, text, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_my_car_profile(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pause_my_card(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resume_my_card(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.deactivate_my_card(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.relinquish_my_card(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.reserve_card_for_activation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_card_reservation(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_card_activation_car(uuid, uuid, text, text, text, boolean, boolean, boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_car_profile(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pause_my_card(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resume_my_card(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deactivate_my_card(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.relinquish_my_card(uuid) TO authenticated;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL (Manual emergency rollback):
-- DROP FUNCTION IF EXISTS public.relinquish_my_card(uuid);
-- DROP FUNCTION IF EXISTS public.deactivate_my_card(uuid);
-- DROP FUNCTION IF EXISTS public.resume_my_card(uuid);
-- DROP FUNCTION IF EXISTS public.pause_my_card(uuid);
-- DROP FUNCTION IF EXISTS public.update_my_car_profile(uuid, text, text, text, boolean, boolean, boolean, boolean, boolean);
-- DROP FUNCTION IF EXISTS public.complete_card_activation_car(uuid, uuid, text, text, text, boolean, boolean, boolean, boolean, boolean);
-- DROP FUNCTION IF EXISTS public.release_card_reservation(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.reserve_card_for_activation(text);
-- ALTER TABLE public.qr_cards DROP COLUMN IF EXISTS pause_reason, DROP COLUMN IF EXISTS reservation_id, DROP COLUMN IF EXISTS reserved_until, DROP COLUMN IF EXISTS reserved_by;
-- ============================================================================
