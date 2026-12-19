// Supabase Edge Function: send-fcm-notification
// PREPARED ONLY — DO NOT DEPLOY AUTOMATICALLY.
//
// Trigger options (server-to-server ONLY — never called directly by mobile/web clients):
//   1. Supabase Database Webhook on INSERT into public.owner_notifications
//      with header: x-qreza-webhook-secret: <FCM_INTERNAL_WEBHOOK_SECRET>
//   2. Internal call from submit-car-visitor-alert after inserting owner_notifications
//      using either Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY> or
//      x-qreza-webhook-secret: <FCM_INTERNAL_WEBHOOK_SECRET>.
//
// Required Supabase Secrets (set via Dashboard / CLI — never commit values):
//   - SUPABASE_URL (provided automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (provided automatically by Supabase)
//   - FIREBASE_SERVICE_ACCOUNT_JSON (full Service Account JSON from Firebase Console)
//   - FCM_INTERNAL_WEBHOOK_SECRET (random high-entropy secret for internal calls/webhooks)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  constantTimeEqual,
  dispatchFcmForOwnerNotification,
  type PushDevicesAdminStore,
} from '../_shared/fcm.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function isAuthorizedInternalRequest(
  req: Request,
  serviceRoleKey: string,
  webhookSecret: string | undefined
): boolean {
  const providedWebhookSecret = req.headers.get('x-qreza-webhook-secret')?.trim() ?? '';
  if (
    webhookSecret &&
    webhookSecret.trim().length >= 16 &&
    providedWebhookSecret.length > 0 &&
    constantTimeEqual(providedWebhookSecret, webhookSecret.trim())
  ) {
    return true;
  }

  const authHeader = req.headers.get('Authorization')?.trim() ?? '';
  if (authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice('Bearer '.length).trim();
    if (bearerToken.length > 0 && constantTimeEqual(bearerToken, serviceRoleKey)) {
      return true;
    }
  }

  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const webhookSecret = Deno.env.get('FCM_INTERNAL_WEBHOOK_SECRET');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'server_env_missing' }, 500);
  }

  if (!isAuthorizedInternalRequest(req, serviceRoleKey, webhookSecret)) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  let body: {
    notification_id?: unknown;
    type?: unknown;
    table?: unknown;
    schema?: unknown;
    record?: { id?: unknown } | null;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const rawNotificationId =
    typeof body.notification_id === 'string'
      ? body.notification_id.trim()
      : body.schema === 'public' &&
          body.table === 'owner_notifications' &&
          body.type === 'INSERT' &&
          typeof body.record?.id === 'string'
        ? body.record.id.trim()
        : '';

  if (!UUID_REGEX.test(rawNotificationId)) {
    return jsonResponse({ ok: false, error: 'invalid_notification_id' }, 400);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Always load the authoritative notification row from DB instead of trusting payload text
  const { data: notificationRow, error: notifErr } = await supabaseAdmin
    .from('owner_notifications')
    .select('id, owner_user_id, card_id, notification_type, title, body')
    .eq('id', rawNotificationId)
    .maybeSingle();

  if (notifErr || !notificationRow) {
    return jsonResponse({ ok: false, error: 'notification_not_found' }, 404);
  }

  const ownerUserId =
    typeof notificationRow.owner_user_id === 'string'
      ? notificationRow.owner_user_id.trim()
      : '';
  if (!UUID_REGEX.test(ownerUserId)) {
    return jsonResponse({ ok: false, error: 'invalid_notification_owner' }, 422);
  }

  const store: PushDevicesAdminStore = {
    async listEnabledAndroidTokens(targetOwnerUserId: string) {
      const { data, error } = await supabaseAdmin
        .from('user_push_devices')
        .select('device_token')
        .eq('owner_user_id', targetOwnerUserId)
        .eq('platform', 'android')
        .eq('is_enabled', true);

      if (error) {
        return { ok: false };
      }

      const tokens = (data ?? [])
        .map((row) =>
          typeof row.device_token === 'string' ? row.device_token.trim() : ''
        )
        .filter((token) => token.length > 0);
      return { ok: true, tokens };
    },

    async disableToken(targetOwnerUserId: string, deviceToken: string, nowIso: string) {
      const { error } = await supabaseAdmin
        .from('user_push_devices')
        .update({
          is_enabled: false,
          updated_at: nowIso,
        })
        .eq('owner_user_id', targetOwnerUserId)
        .eq('device_token', deviceToken);

      return !error;
    },
  };

  // Best-effort dispatch: never throws and never deletes/modifies owner_notifications
  const summary = await dispatchFcmForOwnerNotification(
    {
      store,
      getServiceAccountJson: () => Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON'),
    },
    {
      ownerUserId,
      notificationId: notificationRow.id,
      cardId: notificationRow.card_id ?? null,
      notificationType: notificationRow.notification_type ?? 'visitor_alert',
      title: notificationRow.title ?? null,
      body: notificationRow.body ?? null,
    }
  );

  return jsonResponse({
    ok: true,
    attempted: summary.attempted,
    sent: summary.sent,
    failed: summary.failed,
    disabled_count: summary.disabledCount,
    ...(summary.skippedReason ? { skipped_reason: summary.skippedReason } : {}),
  });
});
