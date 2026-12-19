// Supabase Edge Function: send-fcm-notification
// PREPARED ONLY — DO NOT DEPLOY AUTOMATICALLY.
//
// Gateway JWT verification:
//   - Configured in supabase/config.toml with `verify_jwt = false`
//     (or deploy later with `--no-verify-jwt`).
//   - Why: Supabase Database Webhooks do NOT attach a Supabase JWT by default;
//     leaving `verify_jwt = true` causes the gateway to reject webhook calls
//     with HTTP 401 before `x-qreza-webhook-secret` is ever inspected.
//   - Protection: Fail-closed internal auth inside this handler strictly requires:
//       `x-qreza-webhook-secret` matching `FCM_INTERNAL_WEBHOOK_SECRET`
//       (minimum 16 chars, constant-time comparison).
//     `SUPABASE_SERVICE_ROLE_KEY` is intentionally NOT accepted as a Bearer fallback
//     to uphold least privilege (single-purpose, independently rotatable secret).
//     All anon/user/unauthenticated requests are rejected with HTTP 401.
//     This endpoint is NEVER open for public sending.
//
// Required Supabase Secrets (set via Dashboard / CLI — never commit values):
//   - SUPABASE_URL (provided automatically by Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (provided automatically by Supabase)
//   - FIREBASE_SERVICE_ACCOUNT_JSON (full Service Account JSON from Firebase Console)
//   - FCM_INTERNAL_WEBHOOK_SECRET (random high-entropy secret, >= 16 chars)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  constantTimeEqual,
  DEFAULT_FCM_LEASE_SECONDS,
  dispatchFcmForOwnerNotification,
  getFcmDispatchHttpStatus,
  type FcmDeliveryAttemptStatus,
  type FcmDeliveryAttemptStore,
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
  webhookSecret: string | undefined
): boolean {
  const expectedSecret = webhookSecret?.trim() ?? '';
  if (expectedSecret.length < 16) {
    // Fail closed when dedicated internal secret is missing or too weak
    return false;
  }

  const providedWebhookSecret = req.headers.get('x-qreza-webhook-secret')?.trim() ?? '';
  if (providedWebhookSecret.length === 0) {
    return false;
  }

  return constantTimeEqual(providedWebhookSecret, expectedSecret);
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

  if (!isAuthorizedInternalRequest(req, webhookSecret)) {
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

  if (
    typeof body.type === 'string' &&
    body.type.trim().length > 0 &&
    body.type.trim() !== 'INSERT'
  ) {
    return jsonResponse({ ok: false, error: 'unsupported_event_type' }, 400);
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

  if (notifErr) {
    return jsonResponse({ ok: false, error: 'notification_lookup_failed' }, 503);
  }

  if (!notificationRow) {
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

  const attemptStore: FcmDeliveryAttemptStore = {
    async claimAttempt({ notificationId, deviceTokenHash, leaseSeconds, nowIso }) {
      const { data, error } = await supabaseAdmin.rpc('claim_fcm_delivery_attempt', {
        p_notification_id: notificationId,
        p_device_token_hash: deviceTokenHash,
        p_lease_seconds: leaseSeconds,
        p_now: nowIso,
      });

      if (error || typeof data !== 'object' || data === null) {
        return { ok: false, errorCode: 'CLAIM_RPC_FAILED' };
      }

      const rec = data as {
        claimed?: unknown;
        status?: unknown;
        attempt_count?: unknown;
        lease_token?: unknown;
        lease_expires_at?: unknown;
      };
      const attemptCount =
        typeof rec.attempt_count === 'number' && Number.isFinite(rec.attempt_count)
          ? rec.attempt_count
          : 0;

      if (rec.claimed === true) {
        if (typeof rec.lease_token !== 'string' || !UUID_REGEX.test(rec.lease_token)) {
          return { ok: false, errorCode: 'INVALID_LEASE_TOKEN' };
        }
        return {
          ok: true,
          claimed: true,
          status: 'sending',
          attemptCount,
          leaseToken: rec.lease_token,
          leaseExpiresAt:
            typeof rec.lease_expires_at === 'string' ? rec.lease_expires_at : nowIso,
        };
      }

      const existingStatus =
        typeof rec.status === 'string'
          ? (rec.status as FcmDeliveryAttemptStatus | 'conflict')
          : 'conflict';
      return {
        ok: true,
        claimed: false,
        status: existingStatus,
        attemptCount,
        leaseExpiresAt:
          typeof rec.lease_expires_at === 'string' ? rec.lease_expires_at : null,
      };
    },

    async completeAttempt({
      notificationId,
      deviceTokenHash,
      leaseToken,
      status,
      errorCode,
      nowIso,
    }) {
      const { data, error } = await supabaseAdmin.rpc('complete_fcm_delivery_attempt', {
        p_notification_id: notificationId,
        p_device_token_hash: deviceTokenHash,
        p_lease_token: leaseToken,
        p_status: status,
        p_error_code: errorCode,
        p_now: nowIso,
      });

      if (error || typeof data !== 'object' || data === null) {
        return { ok: false, errorCode: 'COMPLETE_RPC_FAILED' };
      }

      const rec = data as { updated?: unknown; status?: unknown };
      return {
        ok: true,
        updated: rec.updated === true,
        status:
          typeof rec.status === 'string'
            ? (rec.status as FcmDeliveryAttemptStatus | 'missing')
            : 'missing',
      };
    },
  };

  // Persistent atomic lease dispatch: never throws and never deletes/modifies owner_notifications
  const summary = await dispatchFcmForOwnerNotification(
    {
      store,
      attemptStore,
      leaseSeconds: DEFAULT_FCM_LEASE_SECONDS,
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

  const httpStatus = getFcmDispatchHttpStatus(summary);
  const retryable =
    summary.outcome === 'partial_retryable' ||
    summary.outcome === 'retryable_failure';

  return jsonResponse(
    {
      ok: httpStatus === 200,
      outcome: summary.outcome,
      retryable,
      attempted: summary.attempted,
      sent: summary.sent,
      skipped_already_sent: summary.skippedAlreadySent,
      skipped_in_flight: summary.skippedInFlight,
      skipped_permanent_failed: summary.skippedPermanentFailed,
      failed: summary.failed,
      retryable_failed: summary.retryableFailed,
      permanent_failed: summary.permanentFailed,
      config_failed: summary.configFailed,
      state_write_failures: summary.stateWriteFailures,
      token_disable_failures: summary.tokenDisableFailures,
      disabled_count: summary.disabledCount,
      ...(summary.skippedReason ? { skipped_reason: summary.skippedReason } : {}),
    },
    httpStatus
  );
});
