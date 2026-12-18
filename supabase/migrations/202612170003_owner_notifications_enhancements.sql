-- ============================================================================
-- Migration: 202612170003_owner_notifications_enhancements.sql
-- Purpose:
--   Ensure public.owner_notifications supports owner-scoped reading, read-state
--   updates (single & bulk), and Supabase Realtime subscriptions.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.owner_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  card_id uuid REFERENCES public.qr_cards(id) ON DELETE SET NULL,
  notification_type text NOT NULL DEFAULT 'system',
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.owner_notifications
  ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS notification_type text NOT NULL DEFAULT 'system',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_owner_notifications_owner_created
  ON public.owner_notifications (owner_user_id, created_at DESC);

ALTER TABLE public.owner_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owner_notifications_select_own" ON public.owner_notifications;
CREATE POLICY "owner_notifications_select_own"
  ON public.owner_notifications
  FOR SELECT
  TO authenticated
  USING (owner_user_id = auth.uid());

DROP POLICY IF EXISTS "owner_notifications_update_own" ON public.owner_notifications;
CREATE POLICY "owner_notifications_update_own"
  ON public.owner_notifications
  FOR UPDATE
  TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

GRANT SELECT ON public.owner_notifications TO authenticated;
GRANT UPDATE (is_read, read_at) ON public.owner_notifications TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_owner_notification_read(p_notification_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE public.owner_notifications
  SET is_read = true,
      read_at = COALESCE(read_at, now())
  WHERE id = p_notification_id
    AND owner_user_id = v_uid;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_owner_notifications_read()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE public.owner_notifications
  SET is_read = true,
      read_at = COALESCE(read_at, now())
  WHERE owner_user_id = v_uid
    AND is_read = false;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_owner_notification_read(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_all_owner_notifications_read() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_owner_notification_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_all_owner_notifications_read() TO authenticated;

-- Enable Realtime updates on owner_notifications
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'owner_notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.owner_notifications;
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK SQL:
-- DROP FUNCTION IF EXISTS public.mark_all_owner_notifications_read();
-- DROP FUNCTION IF EXISTS public.mark_owner_notification_read(uuid);
-- DROP POLICY IF EXISTS "owner_notifications_update_own" ON public.owner_notifications;
-- DROP POLICY IF EXISTS "owner_notifications_select_own" ON public.owner_notifications;
-- ============================================================================
