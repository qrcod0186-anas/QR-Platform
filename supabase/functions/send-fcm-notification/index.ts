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
  DEFAULT_FCM_DISPATCH_BUDGET_MS,
  DEFAULT_FCM_LEASE_SECONDS,
  DEFAULT_FCM_MAX_DEVICES_PER_RUN,
  DEFAULT_FCM_RETRY_BATCH_LIMIT,
  DEFAULT_FCM_RETRY_BUDGET_MS,
  DEFAULT_FCM_RETRY_MAX_ATTEMPTS,
  DEFAULT_FCM_SEND_TIMEOUT_MS,
  dispatchFcmForOwnerNotification,
  dispatchPendingFcmRetries,
  getFcmDispatchHttpStatus,
  type FcmDeliveryAttemptStatus,
  type FcmDeliveryAttemptStore,
  type FcmNotificationDispatchStatus,
  type FcmNotificationDispatchStore,
  type FcmPendingRetryStore,
  type PushDevicesAdminStore,
} from '../_shared/fcm.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_UNPROCESSED_LOOKBACK_HOURS = 24;

function parseOptionalIsoCutoff(rawValue: string | undefined): string | null {
  const trimmed = rawValue?.trim() ?? '';
  if (!trimmed) {
    return null;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return new Date(ms).toISOString();
}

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

function createAdminStores(supabaseAdmin: ReturnType<typeof createClient>) {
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
    async claimAttempt({
      notificationId,
      deviceTokenHash,
      leaseSeconds,
      nowIso,
      allowConfigErrorRetry,
    }) {
      const { data, error } = await supabaseAdmin.rpc('claim_fcm_delivery_attempt', {
        p_notification_id: notificationId,
        p_device_token_hash: deviceTokenHash,
        p_lease_seconds: leaseSeconds,
        p_now: nowIso,
        p_allow_config_error_retry: Boolean(allowConfigErrorRetry),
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

  const notificationDispatchStore: FcmNotificationDispatchStore = {
    async claimDispatch({
      notificationId,
      leaseSeconds,
      maxAttempts,
      nowIso,
      allowConfigErrorRetry,
      allowExhaustedRetry,
    }) {
      const { data, error } = await supabaseAdmin.rpc('claim_fcm_notification_dispatch', {
        p_notification_id: notificationId,
        p_lease_seconds: leaseSeconds,
        p_max_attempts: maxAttempts,
        p_now: nowIso,
        p_allow_config_error_retry: Boolean(allowConfigErrorRetry),
        p_allow_exhausted_retry: Boolean(allowExhaustedRetry),
      });

      if (error || typeof data !== 'object' || data === null) {
        return { ok: false, errorCode: 'DISPATCH_CLAIM_RPC_FAILED' };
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
          return { ok: false, errorCode: 'INVALID_DISPATCH_LEASE_TOKEN' };
        }
        return {
          ok: true,
          claimed: true,
          status: 'processing',
          attemptCount,
          leaseToken: rec.lease_token,
          leaseExpiresAt:
            typeof rec.lease_expires_at === 'string' ? rec.lease_expires_at : nowIso,
        };
      }

      const existingStatus =
        typeof rec.status === 'string'
          ? (rec.status as FcmNotificationDispatchStatus | 'conflict')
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

    async completeDispatch({
      notificationId,
      leaseToken,
      status,
      errorCode,
      maxAttempts,
      nowIso,
    }) {
      const { data, error } = await supabaseAdmin.rpc(
        'complete_fcm_notification_dispatch',
        {
          p_notification_id: notificationId,
          p_lease_token: leaseToken,
          p_status: status,
          p_error_code: errorCode,
          p_max_attempts: maxAttempts,
          p_now: nowIso,
        }
      );

      if (error || typeof data !== 'object' || data === null) {
        return { ok: false, errorCode: 'DISPATCH_COMPLETE_RPC_FAILED' };
      }

      const rec = data as {
        updated?: unknown;
        status?: unknown;
        attempt_count?: unknown;
      };
      return {
        ok: true,
        updated: rec.updated === true,
        status:
          typeof rec.status === 'string'
            ? (rec.status as FcmNotificationDispatchStatus | 'missing')
            : 'missing',
        attemptCount:
          typeof rec.attempt_count === 'number' && Number.isFinite(rec.attempt_count)
            ? rec.attempt_count
            : undefined,
      };
    },
  };

  const optionalCutoffIso = parseOptionalIsoCutoff(
    Deno.env.get('FCM_DISPATCH_ENABLED_SINCE')
  );

  const retryStore: FcmPendingRetryStore = {
    async listPendingNotificationIds({
      limit,
      maxAttempts,
      nowIso,
      includeConfigErrors,
      includeExhausted,
    }) {
      const perQueryLimit = Math.max(limit * 3, 20);

      // 1. Notification-level retries & expired processing leases (covers DB failures before first device row)
      const notifRetryablePromise = supabaseAdmin
        .from('fcm_notification_dispatches')
        .select('notification_id')
        .eq('status', 'retryable_failed')
        .lt('attempt_count', maxAttempts)
        .order('updated_at', { ascending: true })
        .limit(perQueryLimit);

      const notifExpiredPromise = supabaseAdmin
        .from('fcm_notification_dispatches')
        .select('notification_id')
        .eq('status', 'processing')
        .lte('lease_expires_at', nowIso)
        .lt('attempt_count', maxAttempts)
        .order('lease_expires_at', { ascending: true })
        .limit(perQueryLimit);

      // 2. Device-level retries & expired sending leases (backwards-compatible with pre-000700 rows)
      const deviceRetryablePromise = supabaseAdmin
        .from('fcm_delivery_attempts')
        .select('notification_id')
        .eq('status', 'retryable_failed')
        .lt('attempt_count', maxAttempts)
        .order('updated_at', { ascending: true })
        .limit(perQueryLimit);

      const deviceExpiredPromise = supabaseAdmin
        .from('fcm_delivery_attempts')
        .select('notification_id')
        .eq('status', 'sending')
        .lte('lease_expires_at', nowIso)
        .lt('attempt_count', maxAttempts)
        .order('lease_expires_at', { ascending: true })
        .limit(perQueryLimit);

      // 3. Unprocessed owner_notifications created after migration watermark (missed Webhook / failed pre-claim)
      const unprocessedPromise = supabaseAdmin.rpc('list_unprocessed_fcm_notifications', {
        p_limit: perQueryLimit,
        p_now: nowIso,
        p_lookback_hours: DEFAULT_UNPROCESSED_LOOKBACK_HOURS,
        p_since: optionalCutoffIso,
      });

      // 4. Optional config_error recovery (manual workflow_dispatch only)
      const notifConfigErrorPromise = includeConfigErrors
        ? supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id')
            .eq('status', 'config_error')
            .order('updated_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const deviceConfigErrorPromise = includeConfigErrors
        ? supabaseAdmin
            .from('fcm_delivery_attempts')
            .select('notification_id')
            .eq('status', 'config_error')
            .order('updated_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      // 5. Optional exhausted recovery (manual workflow_dispatch only; never on cron schedule)
      // Includes rows already marked 'exhausted' AND rows that hit maxAttempts while still
      // 'retryable_failed' or expired 'processing' so one manual run recovers them immediately.
      const notifExhaustedPromise = includeExhausted
        ? supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id')
            .eq('status', 'exhausted')
            .order('updated_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const notifExhaustedRetryablePromise = includeExhausted
        ? supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id')
            .eq('status', 'retryable_failed')
            .gte('attempt_count', maxAttempts)
            .order('updated_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const notifExhaustedExpiredPromise = includeExhausted
        ? supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id')
            .eq('status', 'processing')
            .lte('lease_expires_at', nowIso)
            .gte('attempt_count', maxAttempts)
            .order('lease_expires_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const deviceExhaustedRetryablePromise = includeExhausted
        ? supabaseAdmin
            .from('fcm_delivery_attempts')
            .select('notification_id')
            .eq('status', 'retryable_failed')
            .gte('attempt_count', maxAttempts)
            .order('updated_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const deviceExhaustedExpiredPromise = includeExhausted
        ? supabaseAdmin
            .from('fcm_delivery_attempts')
            .select('notification_id')
            .eq('status', 'sending')
            .lte('lease_expires_at', nowIso)
            .gte('attempt_count', maxAttempts)
            .order('lease_expires_at', { ascending: true })
            .limit(perQueryLimit)
        : Promise.resolve({ data: [] as Array<{ notification_id?: unknown }>, error: null });

      const [
        notifRetryableRes,
        notifExpiredRes,
        deviceRetryableRes,
        deviceExpiredRes,
        unprocessedRes,
        notifConfigRes,
        deviceConfigRes,
        notifExhaustedRes,
        notifExhaustedRetryableRes,
        notifExhaustedExpiredRes,
        deviceExhaustedRetryableRes,
        deviceExhaustedExpiredRes,
      ] = await Promise.all([
        notifRetryablePromise,
        notifExpiredPromise,
        deviceRetryablePromise,
        deviceExpiredPromise,
        unprocessedPromise,
        notifConfigErrorPromise,
        deviceConfigErrorPromise,
        notifExhaustedPromise,
        notifExhaustedRetryablePromise,
        notifExhaustedExpiredPromise,
        deviceExhaustedRetryablePromise,
        deviceExhaustedExpiredPromise,
      ]);

      if (
        notifRetryableRes.error ||
        notifExpiredRes.error ||
        deviceRetryableRes.error ||
        deviceExpiredRes.error ||
        unprocessedRes.error ||
        notifConfigRes.error ||
        deviceConfigRes.error ||
        notifExhaustedRes.error ||
        notifExhaustedRetryableRes.error ||
        notifExhaustedExpiredRes.error ||
        deviceExhaustedRetryableRes.error ||
        deviceExhaustedExpiredRes.error
      ) {
        return { ok: false };
      }

      const unprocessedRows = Array.isArray(unprocessedRes.data)
        ? (unprocessedRes.data as Array<{ notification_id?: unknown }>)
        : [];

      const ids = new Set<string>();
      for (const row of [
        ...(notifExpiredRes.data ?? []),
        ...(deviceExpiredRes.data ?? []),
        ...(notifRetryableRes.data ?? []),
        ...(deviceRetryableRes.data ?? []),
        ...unprocessedRows,
        ...(notifConfigRes.data ?? []),
        ...(deviceConfigRes.data ?? []),
        ...(notifExhaustedRes.data ?? []),
        ...(notifExhaustedRetryableRes.data ?? []),
        ...(notifExhaustedExpiredRes.data ?? []),
        ...(deviceExhaustedRetryableRes.data ?? []),
        ...(deviceExhaustedExpiredRes.data ?? []),
      ]) {
        if (typeof row.notification_id === 'string') {
          const id = row.notification_id.trim();
          if (UUID_REGEX.test(id)) {
            ids.add(id);
            if (ids.size >= limit) {
              break;
            }
          }
        }
      }

      return { ok: true, notificationIds: Array.from(ids) };
    },

    async countExhausted({ maxAttempts }) {
      const nowIso = new Date().toISOString();
      const [notifExhaustedRes, notifAtLimitRes, notifExpiredAtLimitRes, deviceRes] =
        await Promise.all([
          supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id', { count: 'exact', head: true })
            .eq('status', 'exhausted'),
          supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id', { count: 'exact', head: true })
            .eq('status', 'retryable_failed')
            .gte('attempt_count', maxAttempts),
          supabaseAdmin
            .from('fcm_notification_dispatches')
            .select('notification_id', { count: 'exact', head: true })
            .eq('status', 'processing')
            .lte('lease_expires_at', nowIso)
            .gte('attempt_count', maxAttempts),
          supabaseAdmin
            .from('fcm_delivery_attempts')
            .select('id', { count: 'exact', head: true })
            .in('status', ['retryable_failed', 'sending'])
            .gte('attempt_count', maxAttempts),
        ]);

      if (
        notifExhaustedRes.error ||
        notifAtLimitRes.error ||
        notifExpiredAtLimitRes.error ||
        deviceRes.error
      ) {
        return { ok: false };
      }

      return {
        ok: true,
        notifications:
          (notifExhaustedRes.count ?? 0) +
          (notifAtLimitRes.count ?? 0) +
          (notifExpiredAtLimitRes.count ?? 0),
        deviceAttempts: deviceRes.count ?? 0,
      };
    },

    async getNotificationById(notificationId: string) {
      const { data, error } = await supabaseAdmin
        .from('owner_notifications')
        .select('id, owner_user_id, card_id, notification_type, title, body')
        .eq('id', notificationId)
        .maybeSingle();

      if (error) {
        return { ok: false };
      }
      if (!data) {
        return { ok: true, notification: null };
      }

      const ownerUserId =
        typeof data.owner_user_id === 'string' ? data.owner_user_id.trim() : '';
      if (!UUID_REGEX.test(ownerUserId)) {
        return { ok: true, notification: null };
      }

      return {
        ok: true,
        notification: {
          ownerUserId,
          notificationId: data.id,
          cardId: data.card_id ?? null,
          notificationType: data.notification_type ?? 'visitor_alert',
          title: data.title ?? null,
          body: data.body ?? null,
        },
      };
    },
  };

  return { store, notificationDispatchStore, attemptStore, retryStore };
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
    action?: unknown;
    limit?: unknown;
    include_config_errors?: unknown;
    include_exhausted?: unknown;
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

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { store, notificationDispatchStore, attemptStore, retryStore } =
    createAdminStores(supabaseAdmin);

  // Automatic scheduled retry mode (used by .github/workflows/fcm-retry.yml)
  if (body.action !== undefined) {
    if (body.action !== 'retry_pending') {
      return jsonResponse({ ok: false, error: 'unsupported_action' }, 400);
    }

    const rawLimit =
      typeof body.limit === 'number' && Number.isFinite(body.limit)
        ? Math.floor(body.limit)
        : DEFAULT_FCM_RETRY_BATCH_LIMIT;
    const limit = Math.max(1, Math.min(rawLimit, 50));
    const includeConfigErrors = body.include_config_errors === true;
    const includeExhausted = body.include_exhausted === true;

    const batch = await dispatchPendingFcmRetries(
      {
        store,
        notificationDispatchStore,
        attemptStore,
        retryStore,
        leaseSeconds: DEFAULT_FCM_LEASE_SECONDS,
        maxAttempts: DEFAULT_FCM_RETRY_MAX_ATTEMPTS,
        maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
        maxExecutionMs: DEFAULT_FCM_RETRY_BUDGET_MS,
        sendTimeoutMs: DEFAULT_FCM_SEND_TIMEOUT_MS,
        getServiceAccountJson: () => Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON'),
      },
      {
        limit,
        maxAttempts: DEFAULT_FCM_RETRY_MAX_ATTEMPTS,
        maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
        maxExecutionMs: DEFAULT_FCM_RETRY_BUDGET_MS,
        includeConfigErrors,
        includeExhausted,
      }
    );

    return jsonResponse(
      {
        ok: batch.ok,
        action: 'retry_pending',
        include_config_errors: batch.includeConfigErrors,
        include_exhausted: batch.includeExhausted,
        scanned: batch.scanned,
        processed: batch.processed,
        succeeded: batch.succeeded,
        retryable: batch.retryable,
        config_errors: batch.configErrors,
        exhausted: batch.exhausted,
        exhausted_notifications: batch.exhaustedNotifications,
        exhausted_device_attempts: batch.exhaustedDeviceAttempts,
        deferred_notifications: batch.deferredNotifications,
        budget_exhausted: batch.budgetExhausted,
        permanent_only: batch.permanentOnly,
        skipped: batch.skipped,
        missing_notifications: batch.missingNotifications,
        lookup_failed: batch.lookupFailed,
      },
      batch.httpStatus
    );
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

  // Persistent atomic lease dispatch: never throws and never deletes/modifies owner_notifications
  const summary = await dispatchFcmForOwnerNotification(
    {
      store,
      notificationDispatchStore,
      attemptStore,
      leaseSeconds: DEFAULT_FCM_LEASE_SECONDS,
      maxAttempts: DEFAULT_FCM_RETRY_MAX_ATTEMPTS,
      maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
      maxExecutionMs: DEFAULT_FCM_DISPATCH_BUDGET_MS,
      sendTimeoutMs: DEFAULT_FCM_SEND_TIMEOUT_MS,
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
      deferred_devices: summary.deferredDevices,
      budget_exhausted: summary.budgetExhausted,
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
