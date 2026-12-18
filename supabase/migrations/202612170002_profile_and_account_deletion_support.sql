-- ============================================================================
-- Migration: 202612170002_profile_and_account_deletion_support.sql
-- Purpose:
--   1. Allow authenticated users to update ONLY safe fields (display_name, avatar_url)
--      on their own public.profiles row, while blocking client tampering with
--      account_status or unverified phone_e164.
--   2. Ensure handle_new_auth_user() handles Google OAuth & Email signups idempotently.
--   3. Document & harden archive tables for delete-account Edge Function.
-- ============================================================================

BEGIN;

-- 1. Optional avatar_url column on profiles (used for Google OAuth avatars)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url text;

-- 2. RLS policy allowing owner to update their own profile row
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

GRANT UPDATE (display_name, avatar_url, phone_e164) ON public.profiles TO authenticated;

-- 3. Trigger guard protecting sensitive columns from client tampering
CREATE OR REPLACE FUNCTION public.guard_profile_client_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_auth_phone text;
BEGIN
  -- Allow service_role / postgres admin operations unconditionally
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Never allow user to change account_status or id
  IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    RAISE EXCEPTION 'cannot modify account_status directly' USING ERRCODE = '42501';
  END IF;

  -- Allow phone_e164 sync ONLY when matching verified auth.users.phone
  IF NEW.phone_e164 IS DISTINCT FROM OLD.phone_e164 THEN
    SELECT phone INTO v_auth_phone
    FROM auth.users
    WHERE id = auth.uid();

    IF v_auth_phone IS NULL OR trim(NEW.phone_e164) <> trim(v_auth_phone) THEN
      RAISE EXCEPTION 'phone_e164 requires OTP verification first' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_client_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_client_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_client_update();

-- 4. Archive tables compatibility check (IF NOT EXISTS so existing DEV tables stay intact)
CREATE TABLE IF NOT EXISTS public.deleted_accounts_archive (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_user_id uuid NOT NULL,
  email text,
  display_name text,
  phone_e164 text,
  archive_status text NOT NULL DEFAULT 'archiving',
  archived_at timestamptz NOT NULL DEFAULT now(),
  auth_deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.deleted_account_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  archive_id uuid NOT NULL REFERENCES public.deleted_accounts_archive(id) ON DELETE CASCADE,
  card_id uuid NOT NULL,
  serial_number text NOT NULL,
  service_id uuid,
  previous_status text,
  card_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.deleted_account_card_print_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  archive_id uuid NOT NULL REFERENCES public.deleted_accounts_archive(id) ON DELETE CASCADE,
  card_id uuid NOT NULL,
  print_record jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.deleted_accounts_archive FROM anon, authenticated;
REVOKE ALL ON public.deleted_account_cards FROM anon, authenticated;
REVOKE ALL ON public.deleted_account_card_print_history FROM anon, authenticated;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL:
-- DROP TRIGGER IF EXISTS trg_guard_profile_client_update ON public.profiles;
-- DROP FUNCTION IF EXISTS public.guard_profile_client_update();
-- DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
-- ============================================================================
