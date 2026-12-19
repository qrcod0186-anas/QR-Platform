import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildSafeFcmMessagePayload,
  classifyFcmSendError,
  clearFcmAccessTokenCacheForTests,
  constantTimeEqual,
  DEFAULT_FCM_DISPATCH_BUDGET_MS,
  DEFAULT_FCM_MAX_DEVICES_PER_RUN,
  DEFAULT_FCM_RETRY_BUDGET_MS,
  DEFAULT_FCM_SEND_TIMEOUT_MS,
  disablePushDevicesForDeletedUser,
  dispatchFcmForOwnerNotification,
  dispatchPendingFcmRetries,
  getFcmDispatchHttpStatus,
  getSafeFcmErrorCode,
  hashDeviceTokenSha256,
  isInvalidFcmTokenError,
  type FcmDeliveryAttemptStatus,
  type FcmDeliveryAttemptStore,
  type FcmNotificationDispatchStatus,
  type FcmNotificationDispatchStore,
  type FcmNotificationInput,
  type FcmPendingRetryStore,
  type PushDevicesAdminStore,
} from '../supabase/functions/_shared/fcm';
import { performSignOutWithPushDisable } from '../src/hooks/useAuth';
import { resolveAuthorizedPushNavigation } from '../src/hooks/usePushNotifications';
import {
  createPushNotificationManager,
  executeDisablePushDeviceToken,
  executeRegisterPushDeviceToken,
  parsePushNotificationTarget,
  PUSH_DISABLE_TIMEOUT_MS,
  QREZA_PUSH_CHANNEL_ID,
  type PushDevicesClientLike,
  type PushNotificationsPluginLike,
} from '../src/services/notifications/pushNotificationsService';

interface PushRow {
  id: string;
  owner_user_id: string;
  device_token: string;
  platform: string;
  is_enabled: boolean;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

function createInMemoryPushClient(initialRows: PushRow[] = []) {
  const rows: PushRow[] = initialRows.map((row) => ({ ...row }));
  let seq = initialRows.length + 1;

  const client: PushDevicesClientLike = {
    from(table: string) {
      assert.equal(table, 'user_push_devices');
      return {
        select() {
          const filters: Array<[string, string]> = [];
          const chain = {
            eq(col: string, val: string) {
              filters.push([col, val]);
              return chain;
            },
            async maybeSingle() {
              const found = rows.find((r) =>
                filters.every(([k, v]) => r[k as keyof PushRow] === v)
              );
              return { data: found ? { id: found.id } : null, error: null };
            },
          };
          return chain;
        },
        async insert(values) {
          const duplicate = rows.find((r) => r.device_token === values.device_token);
          if (duplicate) {
            return {
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint',
              },
            };
          }
          rows.push({
            id: `dev-${seq++}`,
            owner_user_id: values.owner_user_id,
            device_token: values.device_token,
            platform: values.platform,
            is_enabled: values.is_enabled,
            last_seen_at: values.last_seen_at,
            created_at: values.updated_at,
            updated_at: values.updated_at,
          });
          return { error: null };
        },
        update(values) {
          const filters: Array<[string, string]> = [];
          const applyUpdate = () => {
            const matched: Array<{ id: string }> = [];
            for (const row of rows) {
              if (filters.every(([k, v]) => row[k as keyof PushRow] === v)) {
                if (values.platform !== undefined) row.platform = values.platform;
                row.is_enabled = values.is_enabled;
                if (values.last_seen_at !== undefined) {
                  row.last_seen_at = values.last_seen_at;
                }
                row.updated_at = values.updated_at;
                matched.push({ id: row.id });
              }
            }
            return { data: matched, error: null };
          };

          const chain = {
            eq(col: string, val: string) {
              filters.push([col, val]);
              return chain;
            },
            select() {
              return Promise.resolve(applyUpdate());
            },
            then<TResult1 = { data: Array<{ id: string }>; error: null }>(
              onfulfilled?: ((value: { data: Array<{ id: string }>; error: null }) => TResult1 | PromiseLike<TResult1>) | null
            ) {
              return Promise.resolve(applyUpdate()).then(onfulfilled ?? undefined);
            },
          };
          return chain;
        },
      };
    },
  };

  return { client, rows };
}

function createFakeTestServiceAccountJson(projectId = 'qreza-test-project') {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return {
    json: JSON.stringify({
      project_id: projectId,
      client_email: `firebase-adminsdk@${projectId}.iam.gserviceaccount.com`,
      private_key: privateKey,
    }),
    privateKey,
  };
}

test('FCM 1 & 4: Registers device for authenticated user and prevents duplicate rows on repeat registration', async () => {
  const { client, rows } = createInMemoryPushClient();

  const first = await executeRegisterPushDeviceToken(
    client,
    '11111111-1111-4111-8111-111111111111',
    'fcm-token-device-a',
    { nowIso: '2026-12-19T10:00:00.000Z' }
  );
  assert.equal(first.ok, true);
  assert.equal(first.data?.action, 'inserted');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].platform, 'android');
  assert.equal(rows[0].is_enabled, true);
  assert.equal(rows[0].last_seen_at, '2026-12-19T10:00:00.000Z');

  const second = await executeRegisterPushDeviceToken(
    client,
    '11111111-1111-4111-8111-111111111111',
    'fcm-token-device-a',
    { nowIso: '2026-12-19T11:30:00.000Z' }
  );
  assert.equal(second.ok, true);
  assert.equal(second.data?.action, 'updated');
  assert.equal(rows.length, 1, 'must never insert duplicate rows for same token');
  assert.equal(rows[0].last_seen_at, '2026-12-19T11:30:00.000Z');
  assert.equal(rows[0].updated_at, '2026-12-19T11:30:00.000Z');
});

test('FCM 2: Rejects device registration when no user is signed in', async () => {
  const { client, rows } = createInMemoryPushClient();

  const resNull = await executeRegisterPushDeviceToken(client, null, 'fcm-token-anon');
  assert.equal(resNull.ok, false);
  assert.equal(resNull.errorCode, 'UNAUTHENTICATED');

  const resEmpty = await executeRegisterPushDeviceToken(client, '   ', 'fcm-token-anon');
  assert.equal(resEmpty.ok, false);
  assert.equal(resEmpty.errorCode, 'UNAUTHENTICATED');
  assert.equal(rows.length, 0);
});

test('FCM 3: Token rotation disables old token for same user and enables new token without duplicates', async () => {
  const { client, rows } = createInMemoryPushClient([
    {
      id: 'dev-1',
      owner_user_id: 'owner-1',
      device_token: 'old-token-1',
      platform: 'android',
      is_enabled: true,
      last_seen_at: '2026-12-19T08:00:00.000Z',
      created_at: '2026-12-19T08:00:00.000Z',
      updated_at: '2026-12-19T08:00:00.000Z',
    },
  ]);

  const res = await executeRegisterPushDeviceToken(client, 'owner-1', 'new-token-2', {
    previousToken: 'old-token-1',
    nowIso: '2026-12-19T12:00:00.000Z',
  });

  assert.equal(res.ok, true);
  assert.equal(res.data?.previousTokenDisabled, true);
  assert.equal(rows.length, 2);

  const oldRow = rows.find((r) => r.device_token === 'old-token-1');
  const newRow = rows.find((r) => r.device_token === 'new-token-2');
  assert.equal(oldRow?.is_enabled, false);
  assert.equal(oldRow?.updated_at, '2026-12-19T12:00:00.000Z');
  assert.equal(newRow?.is_enabled, true);
  assert.equal(newRow?.last_seen_at, '2026-12-19T12:00:00.000Z');
});

test('FCM 4 (race / shared device): Handles 23505 unique conflict cleanly for same owner and denies foreign token takeover', async () => {
  const { client, rows } = createInMemoryPushClient([
    {
      id: 'dev-foreign',
      owner_user_id: 'owner-other',
      device_token: 'shared-phone-token',
      platform: 'android',
      is_enabled: true,
      last_seen_at: '2026-12-19T08:00:00.000Z',
      created_at: '2026-12-19T08:00:00.000Z',
      updated_at: '2026-12-19T08:00:00.000Z',
    },
  ]);

  const res = await executeRegisterPushDeviceToken(
    client,
    'owner-current',
    'shared-phone-token'
  );
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'RPC_ACCESS_DENIED');
  assert.equal(rows[0].owner_user_id, 'owner-other', 'must not steal foreign row under RLS');
});

test('FCM 5 & 6: Disables only current device on sign-out without deleting or affecting other devices of the account', async () => {
  const { client, rows } = createInMemoryPushClient([
    {
      id: 'dev-a',
      owner_user_id: 'owner-1',
      device_token: 'token-phone-a',
      platform: 'android',
      is_enabled: true,
      last_seen_at: '2026-12-19T09:00:00.000Z',
      created_at: '2026-12-19T09:00:00.000Z',
      updated_at: '2026-12-19T09:00:00.000Z',
    },
    {
      id: 'dev-b',
      owner_user_id: 'owner-1',
      device_token: 'token-phone-b',
      platform: 'android',
      is_enabled: true,
      last_seen_at: '2026-12-19T09:30:00.000Z',
      created_at: '2026-12-19T09:30:00.000Z',
      updated_at: '2026-12-19T09:30:00.000Z',
    },
  ]);

  const res = await executeDisablePushDeviceToken(client, 'owner-1', 'token-phone-a', {
    nowIso: '2026-12-19T14:00:00.000Z',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data?.disabled, true);
  assert.equal(rows.length, 2, 'must disable, not delete');
  assert.equal(rows.find((r) => r.id === 'dev-a')?.is_enabled, false);
  assert.equal(rows.find((r) => r.id === 'dev-a')?.updated_at, '2026-12-19T14:00:00.000Z');
  assert.equal(rows.find((r) => r.id === 'dev-b')?.is_enabled, true);
});

test('FCM 7 & 8: Server dispatcher sends sanitized FCM HTTP v1, disables only invalid tokens, survives failures, and leaks zero secrets/tokens', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson, privateKey } = createFakeTestServiceAccountJson();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const cardId = '22222222-2222-4222-8222-222222222222';
  const notificationId = '33333333-3333-4333-8333-333333333333';

  const disabledTokens: Array<{ ownerUserId: string; token: string }> = [];
  const store: PushDevicesAdminStore = {
    async listEnabledAndroidTokens(uid) {
      assert.equal(uid, ownerId);
      return {
        ok: true,
        tokens: ['valid-token-1', 'unregistered-token-2', 'transient-fail-token-3'],
      };
    },
    async disableToken(uid, token) {
      disabledTokens.push({ ownerUserId: uid, token });
      return true;
    },
  };

  const sentBodies: Array<Record<string, unknown>> = [];
  const loggedLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.warn = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.error = (...args: unknown[]) => loggedLines.push(args.join(' '));

  try {
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({ access_token: 'secret-oauth-access-token', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      assert.equal(
        url,
        'https://fcm.googleapis.com/v1/projects/qreza-test-project/messages:send'
      );
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        message: { token: string; data: Record<string, string> };
      };
      sentBodies.push(parsed as unknown as Record<string, unknown>);

      if (parsed.message.token === 'valid-token-1') {
        return new Response(JSON.stringify({ name: 'projects/qreza-test-project/messages/1' }), {
          status: 200,
        });
      }
      if (parsed.message.token === 'unregistered-token-2') {
        return new Response(
          JSON.stringify({
            error: {
              code: 404,
              status: 'NOT_FOUND',
              message: 'Requested entity was not found.',
              details: [{ errorCode: 'UNREGISTERED' }],
            },
          }),
          { status: 404 }
        );
      }
      return new Response(
        JSON.stringify({
          error: { code: 503, status: 'UNAVAILABLE', message: 'Temporary outage' },
        }),
        { status: 503 }
      );
    };

    const summary = await dispatchFcmForOwnerNotification(
      {
        store,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
      },
      {
        ownerUserId: ownerId,
        notificationId,
        cardId,
        notificationType: 'visitor_alert',
        title: 'تنبيه جديد على سيارتك',
        body: 'تم إرسال تنبيه جديد عبر كارت QREZA.',
      }
    );

    assert.equal(summary.attempted, 3);
    assert.equal(summary.sent, 1);
    assert.equal(summary.failed, 2);
    assert.equal(summary.disabledCount, 1);
    assert.deepEqual(disabledTokens, [
      { ownerUserId: ownerId, token: 'unregistered-token-2' },
    ]);

    // Verify sanitized FCM payload contains only safe routing fields and QREZA channel
    const serializedPayloads = JSON.stringify(sentBodies);
    assert.equal(serializedPayloads.includes(QREZA_PUSH_CHANNEL_ID), true);
    assert.equal(serializedPayloads.includes('visitor_key_hash'), false);
    assert.equal(serializedPayloads.includes('visitor_device_id'), false);
    assert.equal(serializedPayloads.includes('network_hash'), false);
    assert.equal(serializedPayloads.includes('secret-oauth-access-token'), false);
    assert.equal(serializedPayloads.includes('PRIVATE KEY'), false);

    // Summary & logs must never expose secrets or device tokens
    const summaryText = JSON.stringify(summary);
    const allLogs = loggedLines.join('\n');
    for (const secret of [
      'valid-token-1',
      'unregistered-token-2',
      'transient-fail-token-3',
      'secret-oauth-access-token',
      privateKey.slice(0, 40),
    ]) {
      assert.equal(summaryText.includes(secret), false);
      assert.equal(allLogs.includes(secret), false);
    }

    // Missing Firebase secret skips cleanly without throwing
    const skipped = await dispatchFcmForOwnerNotification(
      {
        store,
        getServiceAccountJson: () => undefined,
        fetchImpl: fakeFetch,
      },
      { ownerUserId: ownerId, notificationId }
    );
    assert.equal(skipped.skippedReason, 'firebase_env_missing');
    assert.equal(skipped.attempted, 0);

    // Verify invalid-token detector does NOT flag 503/429
    assert.equal(isInvalidFcmTokenError(503, { error: { status: 'UNAVAILABLE' } }), false);
    assert.equal(isInvalidFcmTokenError(429, { error: { status: 'RESOURCE_EXHAUSTED' } }), false);
    assert.equal(
      isInvalidFcmTokenError(400, {
        error: { status: 'INVALID_ARGUMENT', message: 'Invalid registration token' },
      }),
      true
    );
    assert.equal(constantTimeEqual('abc123', 'abc123'), true);
    assert.equal(constantTimeEqual('abc123', 'abc124'), false);
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    clearFcmAccessTokenCacheForTests();
  }
});

test('FCM 9: Parses push notification tap safely, refreshes foreground, and never grants access to foreign/invalid card IDs', async () => {
  const ownedCardId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const foreignCardId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const notificationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  assert.deepEqual(
    parsePushNotificationTarget({
      route: 'card_details',
      card_id: ownedCardId,
      notification_id: notificationId,
      notification_type: 'visitor_alert',
      visitor_key_hash: 'MUST_BE_IGNORED',
      device_token: 'MUST_BE_IGNORED',
    }),
    {
      route: 'card_details',
      cardId: ownedCardId,
      notificationId,
      notificationType: 'visitor_alert',
    }
  );

  // Invalid route / non-UUID card_id falls back to notifications center
  assert.deepEqual(
    parsePushNotificationTarget({
      route: 'admin_panel',
      card_id: 'not-a-uuid',
    }),
    { route: 'notifications' }
  );

  // Authorization check relies strictly on owner's loaded cards
  assert.deepEqual(
    resolveAuthorizedPushNavigation(
      { route: 'card_details', cardId: ownedCardId },
      [{ id: ownedCardId }]
    ),
    { action: 'card_details', cardId: ownedCardId }
  );
  assert.deepEqual(
    resolveAuthorizedPushNavigation(
      { route: 'card_details', cardId: foreignCardId },
      [{ id: ownedCardId }]
    ),
    { action: 'notifications' }
  );

  // End-to-end manager test: permission -> channel -> register -> receive -> tap -> sign-out disable
  const { client, rows } = createInMemoryPushClient();
  const listeners = new Map<string, (payload: unknown) => void>();
  let channelCreated: string | null = null;
  let registerCalled = false;

  const fakePlugin: PushNotificationsPluginLike = {
    async checkPermissions() {
      return { receive: 'prompt' };
    },
    async requestPermissions() {
      return { receive: 'granted' };
    },
    async createChannel(channel) {
      channelCreated = channel.id;
    },
    async register() {
      registerCalled = true;
    },
    addListener: ((eventName: string, fn: (payload: unknown) => void) => {
      listeners.set(eventName, fn);
      return Promise.resolve({
        remove() {
          listeners.delete(eventName);
        },
      });
    }) as PushNotificationsPluginLike['addListener'],
    async removeAllListeners() {
      listeners.clear();
    },
  };

  const foregroundCalls: string[] = [];
  const openedTargets: Array<{ route: string; cardId?: string }> = [];

  const manager = createPushNotificationManager({
    getRuntime: () => 'capacitor_android',
    getClient: () => client,
    getPlugin: () => fakePlugin,
  });

  await manager.start('owner-android-1', {
    onForegroundNotification: (target) => foregroundCalls.push(target.route),
    onNotificationOpened: (target) => openedTargets.push(target),
  });

  assert.equal(channelCreated, QREZA_PUSH_CHANNEL_ID);
  assert.equal(registerCalled, true);

  // Simulate native registration callback
  listeners.get('registration')?.({ value: 'native-fcm-token-xyz' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].owner_user_id, 'owner-android-1');
  assert.equal(rows[0].is_enabled, true);

  // Foreground notification event
  listeners.get('pushNotificationReceived')?.({
    title: 'تنبيه',
    body: 'محتوى',
    data: { card_id: ownedCardId },
  });
  assert.deepEqual(foregroundCalls, ['card_details']);

  // Notification tap event
  listeners.get('pushNotificationActionPerformed')?.({
    actionId: 'tap',
    notification: {
      data: { route: 'card_details', card_id: ownedCardId },
    },
  });
  assert.equal(openedTargets.length, 1);
  assert.equal(openedTargets[0].cardId, ownedCardId);

  // Logout disables only current device token
  await manager.disableCurrentDevice('owner-android-1');
  assert.equal(rows[0].is_enabled, false);
});

test('FCM static checks: Android config, no fake google-services.json, no client secret leakage, and narrow service_role migration', () => {
  const root = process.cwd();
  const manifest = readFileSync(
    path.join(root, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.equal(manifest.includes('android.permission.POST_NOTIFICATIONS'), true);
  assert.equal(
    manifest.includes('com.google.firebase.messaging.default_notification_channel_id'),
    true
  );
  assert.equal(manifest.includes('qreza_alerts'), true);

  // Must NOT create a fake google-services.json
  assert.equal(existsSync(path.join(root, 'android/app/google-services.json')), false);

  // Google Services plugin remains conditional & non-duplicated
  const rootGradle = readFileSync(path.join(root, 'android/build.gradle'), 'utf8');
  assert.equal(
    (rootGradle.match(/com\.google\.gms:google-services/g) ?? []).length,
    1
  );
  const appGradle = readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  assert.equal(
    (appGradle.match(/apply plugin:\s*'com\.google\.gms\.google-services'/g) ?? []).length,
    1
  );

  // Client push service must never log tokens or reference service_role
  const clientService = readFileSync(
    path.join(root, 'src/services/notifications/pushNotificationsService.ts'),
    'utf8'
  );
  assert.equal(clientService.includes('console.'), false);
  assert.equal(clientService.includes('service_role'), false);
  assert.equal(clientService.includes('PRIVATE KEY'), false);

  // Migration grants minimal privileges to service_role only, revokes anon, keeps RLS enabled
  const migrationSql = readFileSync(
    path.join(
      root,
      'supabase/migrations/20261219000500_grant_user_push_devices_service_role.sql'
    ),
    'utf8'
  );
  assert.equal(
    migrationSql.includes('REVOKE ALL ON TABLE public.user_push_devices FROM anon;'),
    true
  );
  assert.equal(
    migrationSql.includes('GRANT SELECT ON TABLE public.user_push_devices TO service_role;'),
    true
  );
  assert.equal(
    migrationSql.includes(
      'GRANT UPDATE (is_enabled, updated_at) ON TABLE public.user_push_devices TO service_role;'
    ),
    true
  );
  assert.equal(migrationSql.includes('GRANT ALL'), false);
  assert.equal(migrationSql.includes('PRIVATE KEY'), false);
  assert.equal(migrationSql.includes('service_account'), false);
  assert.equal(migrationSql.includes('DROP POLICY'), false);

  // verify_jwt config for Database Webhook compatibility + fail-closed auth
  const configToml = readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
  assert.equal(configToml.includes('[functions.send-fcm-notification]'), true);
  assert.equal(configToml.includes('verify_jwt = false'), true);

  const senderFn = readFileSync(
    path.join(root, 'supabase/functions/send-fcm-notification/index.ts'),
    'utf8'
  );
  assert.equal(senderFn.includes('constantTimeEqual'), true);
  assert.equal(senderFn.includes('x-qreza-webhook-secret'), true);
  assert.equal(senderFn.includes('FCM_INTERNAL_WEBHOOK_SECRET'), true);
  assert.equal(senderFn.includes('getFcmDispatchHttpStatus'), true);
  assert.equal(senderFn.includes('claim_fcm_delivery_attempt'), true);
  assert.equal(senderFn.includes('complete_fcm_delivery_attempt'), true);
  assert.equal(senderFn.includes('notification_lookup_failed'), true);
  assert.equal(senderFn.includes('unsupported_event_type'), true);
  assert.equal(senderFn.includes("body.action !== 'retry_pending'"), true);
  assert.equal(senderFn.includes('dispatchPendingFcmRetries'), true);
  assert.equal(senderFn.includes('p_allow_config_error_retry'), true);
  assert.equal(senderFn.includes('DEFAULT_FCM_SEND_TIMEOUT_MS'), true);
  assert.equal(senderFn.includes('console.'), false);
  assert.equal(senderFn.includes('Access-Control-Allow-Origin'), false);
  // Least privilege: SUPABASE_SERVICE_ROLE_KEY must NOT be accepted as a Bearer fallback
  assert.equal(
    senderFn.includes("authHeader.startsWith('Bearer ')"),
    false,
    'send-fcm-notification must not accept SUPABASE_SERVICE_ROLE_KEY as Bearer fallback'
  );
  assert.equal(
    senderFn.includes('constantTimeEqual(bearerToken, serviceRoleKey)'),
    false
  );

  // Persistent deduplication migration static security checks
  const attemptsMigrationSql = readFileSync(
    path.join(
      root,
      'supabase/migrations/20261219000600_create_fcm_delivery_attempts.sql'
    ),
    'utf8'
  );
  assert.equal(
    attemptsMigrationSql.includes('UNIQUE (notification_id, device_token_hash)'),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes("device_token_hash OPERATOR(pg_catalog.~) '^[0-9a-f]{64}$'"),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes("OPERATOR(pg_catalog.!~) '^[0-9a-f]{64}$'"),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes(
      "status IN ('sending', 'sent', 'retryable_failed', 'permanent_failed', 'config_error')"
    ),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes("SET search_path = ''"),
    true,
    'SECURITY DEFINER functions must enforce empty search_path'
  );
  assert.equal(
    attemptsMigrationSql.includes('SET search_path = public, pg_temp'),
    false,
    'legacy public, pg_temp search_path must be replaced with empty search_path'
  );
  assert.equal(
    attemptsMigrationSql.includes('p_allow_config_error_retry boolean DEFAULT false'),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes(
      'public.claim_fcm_delivery_attempt(uuid, text, integer, timestamptz, boolean)'
    ),
    true
  );
  assert.equal(attemptsMigrationSql.includes('v_proc.prosecdef'), true);
  assert.equal(attemptsMigrationSql.includes('search_path=""'), true);
  assert.equal(
    attemptsMigrationSql.includes(
      'ALTER TABLE public.fcm_delivery_attempts ENABLE ROW LEVEL SECURITY;'
    ),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes(
      'REVOKE ALL ON TABLE public.fcm_delivery_attempts FROM anon;'
    ),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes(
      'REVOKE ALL ON TABLE public.fcm_delivery_attempts FROM authenticated;'
    ),
    true
  );
  assert.equal(
    attemptsMigrationSql.includes(
      'GRANT SELECT, INSERT, UPDATE ON TABLE public.fcm_delivery_attempts TO service_role;'
    ),
    true
  );
  assert.equal(attemptsMigrationSql.includes('lease_token'), true);
  assert.equal(attemptsMigrationSql.includes('lease_expires_at'), true);
  assert.equal(attemptsMigrationSql.includes('ROLLBACK SQL'), true);
  assert.equal(attemptsMigrationSql.includes('CREATE POLICY'), false);
  assert.equal(attemptsMigrationSql.includes('GRANT ALL'), false);

  // Notification-level dispatch tracking migration static security checks
  const dispatchMigrationSql = readFileSync(
    path.join(
      root,
      'supabase/migrations/20261219000700_create_fcm_notification_dispatches.sql'
    ),
    'utf8'
  );
  assert.equal(dispatchMigrationSql.includes("SET search_path = ''"), true);
  assert.equal(dispatchMigrationSql.includes('SET search_path = public'), false);
  assert.equal(dispatchMigrationSql.includes('CREATE TRIGGER'), false);
  assert.equal(dispatchMigrationSql.includes('CREATE POLICY'), false);
  assert.equal(dispatchMigrationSql.includes('GRANT ALL'), false);
  assert.equal(
    dispatchMigrationSql.includes('public.fcm_dispatch_state'),
    true
  );
  assert.equal(
    dispatchMigrationSql.includes('public.fcm_notification_dispatches'),
    true
  );
  assert.equal(
    dispatchMigrationSql.includes('public.list_unprocessed_fcm_notifications'),
    true
  );
  assert.equal(
    dispatchMigrationSql.includes('public.claim_fcm_notification_dispatch'),
    true
  );
  assert.equal(
    dispatchMigrationSql.includes('public.complete_fcm_notification_dispatch'),
    true
  );
  assert.equal(
    dispatchMigrationSql.includes('no_enabled_devices') &&
      dispatchMigrationSql.includes('exhausted'),
    true
  );
  assert.equal(dispatchMigrationSql.includes('ROLLBACK SQL'), true);
  assert.equal(
    dispatchMigrationSql.includes("d.status = 'exhausted'") &&
      dispatchMigrationSql.includes("d.status = 'retryable_failed'") &&
      dispatchMigrationSql.includes("d.status = 'processing' AND d.lease_expires_at <= v_now"),
    true,
    'claim_fcm_notification_dispatch must reclaim exhausted, retryable_failed, and expired processing at max attempts in a single manual recovery run'
  );
  assert.equal(senderFn.includes('claim_fcm_notification_dispatch'), true);
  assert.equal(senderFn.includes('complete_fcm_notification_dispatch'), true);
  assert.equal(senderFn.includes('list_unprocessed_fcm_notifications'), true);
  assert.equal(senderFn.includes('include_exhausted'), true);
  assert.equal(senderFn.includes('exhausted_notifications'), true);
  assert.equal(senderFn.includes('exhausted_device_attempts'), true);
  assert.equal(senderFn.includes('DEFAULT_FCM_MAX_DEVICES_PER_RUN'), true);
  assert.equal(senderFn.includes('DEFAULT_FCM_DISPATCH_BUDGET_MS'), true);
  assert.equal(senderFn.includes('DEFAULT_FCM_RETRY_BUDGET_MS'), true);
  assert.equal(senderFn.includes('deferred_devices'), true);
  assert.equal(senderFn.includes('deferred_notifications'), true);
  assert.equal(senderFn.includes('budget_exhausted'), true);
  assert.equal(DEFAULT_FCM_MAX_DEVICES_PER_RUN, 5);
  assert.equal(DEFAULT_FCM_DISPATCH_BUDGET_MS, 35_000);
  assert.equal(DEFAULT_FCM_RETRY_BUDGET_MS, 35_000);
  const fcmSharedSrc = readFileSync(
    path.join(root, 'supabase/functions/_shared/fcm.ts'),
    'utf8'
  );
  assert.equal(fcmSharedSrc.includes('BATCH_BUDGET_REACHED'), true);

  // Scheduled automatic retry workflow static checks
  const retryWorkflow = readFileSync(
    path.join(root, '.github/workflows/fcm-retry.yml'),
    'utf8'
  );
  assert.equal(retryWorkflow.includes("cron: '*/5 * * * *'"), true);
  assert.equal(retryWorkflow.includes('permissions: {}'), true);
  assert.equal(retryWorkflow.includes('x-qreza-webhook-secret'), true);
  assert.equal(retryWorkflow.includes('include_config_errors'), true);
  assert.equal(retryWorkflow.includes('include_exhausted'), true);
  assert.equal(retryWorkflow.includes('deferred_notifications'), true);
  assert.equal(retryWorkflow.includes('budget_exhausted'), true);
  assert.equal(retryWorkflow.includes('--max-time 50'), true);
  assert.equal(retryWorkflow.includes('SUPABASE_URL: ${{ secrets.SUPABASE_URL }}'), true);
  assert.equal(
    retryWorkflow.includes(
      'FCM_INTERNAL_WEBHOOK_SECRET: ${{ secrets.FCM_INTERNAL_WEBHOOK_SECRET }}'
    ),
    true
  );
  // Secrets must be bound via env: only, never interpolated directly in shell run script
  const runBlock = retryWorkflow.split('run: |')[1] ?? '';
  assert.equal(runBlock.includes('${{ secrets.'), false);
  assert.equal(runBlock.includes('service_role'), false);
  assert.equal(runBlock.includes('PRIVATE KEY'), false);

  // Logout timeout unification check between useAuth.ts and pushNotificationsService.ts
  const useAuthSrc = readFileSync(path.join(root, 'src/hooks/useAuth.ts'), 'utf8');
  assert.equal(useAuthSrc.includes('PUSH_DISABLE_TIMEOUT_MS'), true);
  assert.equal(useAuthSrc.includes('performSignOutWithPushDisable'), true);
  assert.equal(
    useAuthSrc.includes('window.setTimeout(resolve, 2500)'),
    false,
    'useAuth.ts must not duplicate a hardcoded 2500ms timeout'
  );

  // Account deletion must explicitly disable push devices before auth.admin.deleteUser
  const deleteAccountSrc = readFileSync(
    path.join(root, 'supabase/functions/delete-account/index.ts'),
    'utf8'
  );
  const disableCallIdx = deleteAccountSrc.indexOf('disablePushDevicesForDeletedUser(');
  const deleteUserCallIdx = deleteAccountSrc.indexOf('supabaseAdmin.auth.admin.deleteUser(');
  assert.equal(disableCallIdx > -1, true);
  assert.equal(deleteUserCallIdx > disableCallIdx, true);
});

test('FCM error classification: does NOT disable tokens on bare 404, generic NOT_FOUND, SENDER_ID_MISMATCH, auth/config, or transient errors', async () => {
  // Must NOT disable
  assert.equal(isInvalidFcmTokenError(404, null), false);
  assert.equal(isInvalidFcmTokenError(404, {}), false);
  assert.equal(
    isInvalidFcmTokenError(404, {
      error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.' },
    }),
    false
  );
  assert.equal(
    isInvalidFcmTokenError(404, {
      error: { code: 404, status: 'NOT_FOUND', message: 'Project not found.' },
    }),
    false
  );
  assert.equal(
    isInvalidFcmTokenError(403, {
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'SenderId mismatch',
        details: [{ errorCode: 'SENDER_ID_MISMATCH' }],
      },
    }),
    false
  );
  assert.equal(
    isInvalidFcmTokenError(404, {
      error: {
        code: 404,
        status: 'NOT_FOUND',
        details: [{ errorCode: 'SENDER_ID_MISMATCH' }],
      },
    }),
    false
  );
  assert.equal(
    isInvalidFcmTokenError(401, {
      error: {
        code: 401,
        status: 'UNAUTHENTICATED',
        details: [{ errorCode: 'THIRD_PARTY_AUTH_ERROR' }],
      },
    }),
    false
  );
  assert.equal(
    isInvalidFcmTokenError(429, {
      error: { status: 'RESOURCE_EXHAUSTED', details: [{ errorCode: 'QUOTA_EXCEEDED' }] },
    }),
    false
  );
  assert.equal(isInvalidFcmTokenError(500, { error: { status: 'INTERNAL' } }), false);
  assert.equal(isInvalidFcmTokenError(503, { error: { status: 'UNAVAILABLE' } }), false);
  assert.equal(
    isInvalidFcmTokenError(400, {
      error: { status: 'INVALID_ARGUMENT', message: 'Payload contains invalid field' },
    }),
    false
  );

  // MUST disable only with explicit registration-token evidence
  assert.equal(
    isInvalidFcmTokenError(404, {
      error: {
        code: 404,
        status: 'NOT_FOUND',
        message: 'Requested entity was not found.',
        details: [{ errorCode: 'UNREGISTERED' }],
      },
    }),
    true
  );
  assert.equal(
    isInvalidFcmTokenError(404, {
      error: {
        code: 404,
        status: 'NOT_FOUND',
        message: 'The registration token is not registered.',
      },
    }),
    true
  );
  assert.equal(
    isInvalidFcmTokenError(400, {
      error: {
        code: 400,
        status: 'INVALID_ARGUMENT',
        message: 'The registration token is not a valid FCM registration token',
      },
    }),
    true
  );

  // Dispatcher end-to-end: SENDER_ID_MISMATCH & bare 404 must NOT call disableToken
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson } = createFakeTestServiceAccountJson();
  const disabled: string[] = [];
  const store: PushDevicesAdminStore = {
    async listEnabledAndroidTokens() {
      return {
        ok: true,
        tokens: ['tok-bare-404', 'tok-sender-mismatch', 'tok-unregistered'],
      };
    },
    async disableToken(_uid, token) {
      disabled.push(token);
      return true;
    },
  };

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(
        JSON.stringify({ access_token: 'fake-access-token', expires_in: 3600 }),
        { status: 200 }
      );
    }
    const parsed = JSON.parse(String(init?.body ?? '{}')) as {
      message: { token: string };
    };
    if (parsed.message.token === 'tok-bare-404') {
      return new Response(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }), {
        status: 404,
      });
    }
    if (parsed.message.token === 'tok-sender-mismatch') {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            details: [{ errorCode: 'SENDER_ID_MISMATCH' }],
          },
        }),
        { status: 403 }
      );
    }
    return new Response(
      JSON.stringify({
        error: {
          code: 404,
          status: 'NOT_FOUND',
          details: [{ errorCode: 'UNREGISTERED' }],
        },
      }),
      { status: 404 }
    );
  };

  try {
    const summary = await dispatchFcmForOwnerNotification(
      {
        store,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
      },
      { ownerUserId: '11111111-1111-4111-8111-111111111111' }
    );
    assert.equal(summary.attempted, 3);
    assert.equal(summary.sent, 0);
    assert.equal(summary.failed, 3);
    assert.equal(summary.disabledCount, 1);
    assert.deepEqual(disabled, ['tok-unregistered']);
  } finally {
    clearFcmAccessTokenCacheForTests();
  }
});

test('FCM concurrency: rapid sign-out during in-flight insert, post-timeout compensation, account switch, token rotation, and disable error safety', async () => {
  const createDelayedPluginAndListeners = () => {
    const listeners = new Map<string, (payload: unknown) => void>();
    const plugin: PushNotificationsPluginLike = {
      async checkPermissions() {
        return { receive: 'granted' };
      },
      async requestPermissions() {
        return { receive: 'granted' };
      },
      async createChannel() {},
      async register() {},
      addListener: ((eventName: string, fn: (payload: unknown) => void) => {
        listeners.set(eventName, fn);
        return Promise.resolve({
          remove() {
            listeners.delete(eventName);
          },
        });
      }) as PushNotificationsPluginLike['addListener'],
      async removeAllListeners() {
        listeners.clear();
      },
    };
    return { plugin, listeners };
  };

  // Case A: Insert delayed -> user signs out immediately before insert finishes
  {
    const { client: baseClient, rows } = createInMemoryPushClient();
    let releaseInsert!: () => void;
    let insertStarted!: () => void;
    const insertStartedPromise = new Promise<void>((resolve) => {
      insertStarted = resolve;
    });
    const insertGate = new Promise<void>((resolve) => {
      releaseInsert = resolve;
    });

    const delayedClient: PushDevicesClientLike = {
      from(table) {
        const tableApi = baseClient.from(table);
        return {
          ...tableApi,
          async insert(values) {
            insertStarted();
            await insertGate;
            return tableApi.insert(values);
          },
        };
      },
    };

    const { plugin, listeners } = createDelayedPluginAndListeners();
    const manager = createPushNotificationManager({
      getRuntime: () => 'capacitor_android',
      getClient: () => delayedClient,
      getPlugin: () => plugin,
      disableTimeoutMs: 500,
    });

    await manager.start('user-a');
    listeners.get('registration')?.({ value: 'tok-race-a' });
    await insertStartedPromise;

    const logoutPromise = manager.disableCurrentDevice('user-a');
    // Allow delayed insert to finish while logout is waiting
    releaseInsert();
    await logoutPromise;

    assert.equal(rows.length, 1);
    assert.equal(rows[0].owner_user_id, 'user-a');
    assert.equal(
      rows[0].is_enabled,
      false,
      'late registration must NOT leave token enabled after sign-out'
    );
  }

  // Case B: Logout bounded wait times out BEFORE slow insert completes -> compensating disable runs afterward
  {
    const { client: baseClient, rows } = createInMemoryPushClient();
    let releaseInsert!: () => void;
    let insertStarted!: () => void;
    const insertStartedPromise = new Promise<void>((resolve) => {
      insertStarted = resolve;
    });
    const insertGate = new Promise<void>((resolve) => {
      releaseInsert = resolve;
    });

    const slowClient: PushDevicesClientLike = {
      from(table) {
        const tableApi = baseClient.from(table);
        return {
          ...tableApi,
          async insert(values) {
            insertStarted();
            await insertGate;
            return tableApi.insert(values);
          },
        };
      },
    };

    const { plugin, listeners } = createDelayedPluginAndListeners();
    const manager = createPushNotificationManager({
      getRuntime: () => 'capacitor_android',
      getClient: () => slowClient,
      getPlugin: () => plugin,
      disableTimeoutMs: 30,
    });

    await manager.start('user-timeout');
    listeners.get('registration')?.({ value: 'tok-timeout-1' });
    await insertStartedPromise;

    // Logout must complete promptly despite hung insert
    await manager.disableCurrentDevice('user-timeout');

    // Now the stale insert finally lands on the server
    releaseInsert();
    await manager.waitForPendingRegistrations();
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(rows.length, 1);
    assert.equal(
      rows[0].is_enabled,
      false,
      'stale insert completing after logout timeout must self-compensate and disable token'
    );
  }

  // Case C: Account switches A -> B while A's registration is in flight
  {
    const { client: baseClient, rows } = createInMemoryPushClient();
    let releaseUserAInsert!: () => void;
    let userAInsertStarted!: () => void;
    const userAStartedPromise = new Promise<void>((resolve) => {
      userAInsertStarted = resolve;
    });
    const userAGate = new Promise<void>((resolve) => {
      releaseUserAInsert = resolve;
    });

    const client: PushDevicesClientLike = {
      from(table) {
        const tableApi = baseClient.from(table);
        return {
          ...tableApi,
          async insert(values) {
            if (values.owner_user_id === 'user-a') {
              userAInsertStarted();
              await userAGate;
            }
            return tableApi.insert(values);
          },
        };
      },
    };

    const { plugin, listeners } = createDelayedPluginAndListeners();
    const manager = createPushNotificationManager({
      getRuntime: () => 'capacitor_android',
      getClient: () => client,
      getPlugin: () => plugin,
      disableTimeoutMs: 500,
    });

    await manager.start('user-a');
    listeners.get('registration')?.({ value: 'tok-user-a' });
    await userAStartedPromise;

    const switchPromise = manager.start('user-b');
    releaseUserAInsert();
    await switchPromise;

    listeners.get('registration')?.({ value: 'tok-user-b' });
    await manager.waitForPendingRegistrations();

    const rowA = rows.find((r) => r.owner_user_id === 'user-a');
    const rowB = rows.find((r) => r.owner_user_id === 'user-b');
    assert.equal(rowA?.is_enabled, false, 'user A token must be disabled after switching to B');
    assert.equal(rowB?.is_enabled, true, 'user B token must be enabled');
    assert.equal(manager.getActiveUserId(), 'user-b');
    assert.equal(manager.getActiveToken(), 'tok-user-b');
  }

  // Case D: Rapid token rotation tok-1 -> tok-2 serializes cleanly
  {
    const { client, rows } = createInMemoryPushClient();
    const { plugin, listeners } = createDelayedPluginAndListeners();
    const manager = createPushNotificationManager({
      getRuntime: () => 'capacitor_android',
      getClient: () => client,
      getPlugin: () => plugin,
    });

    await manager.start('user-rotate');
    listeners.get('registration')?.({ value: 'tok-rot-1' });
    listeners.get('registration')?.({ value: 'tok-rot-2' });
    await manager.waitForPendingRegistrations();

    assert.equal(rows.find((r) => r.device_token === 'tok-rot-1')?.is_enabled, false);
    assert.equal(rows.find((r) => r.device_token === 'tok-rot-2')?.is_enabled, true);
    assert.equal(manager.getActiveToken(), 'tok-rot-2');
  }

  // Case E: Disable failure during logout must NEVER throw or block sign-out
  {
    const failingClient: PushDevicesClientLike = {
      from() {
        return {
          select() {
            const chain = {
              eq() {
                return chain;
              },
              async maybeSingle() {
                return { data: { id: 'dev-1' }, error: null };
              },
            };
            return chain;
          },
          async insert() {
            return { error: null };
          },
          update() {
            const chain = {
              eq() {
                return chain;
              },
              select() {
                return Promise.reject(new Error('network down'));
              },
              then<
                TResult1 = { data?: unknown[] | null; error: { code?: string; message?: string } | null },
                TResult2 = never,
              >(
                onfulfilled?:
                  | ((value: { data?: unknown[] | null; error: { code?: string; message?: string } | null }) => TResult1 | PromiseLike<TResult1>)
                  | null,
                onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
              ) {
                return Promise.reject(new Error('network down')).then(
                  onfulfilled ?? undefined,
                  onrejected ?? undefined
                );
              },
            };
            return chain;
          },
        };
      },
    };

    const { plugin, listeners } = createDelayedPluginAndListeners();
    const manager = createPushNotificationManager({
      getRuntime: () => 'capacitor_android',
      getClient: () => failingClient,
      getPlugin: () => plugin,
      disableTimeoutMs: 200,
    });

    await manager.start('user-offline');
    listeners.get('registration')?.({ value: 'tok-offline' });
    await manager.waitForPendingRegistrations();

    // Must resolve without throwing
    await manager.disableCurrentDevice('user-offline');
    assert.equal(manager.getActiveUserId(), null);
    assert.equal(manager.getActiveToken(), null);
  }
});

interface SimulatedAttemptRow {
  notification_id: string;
  device_token_hash: string;
  status: FcmDeliveryAttemptStatus;
  attempt_count: number;
  last_attempt_at: string;
  lease_expires_at: string | null;
  lease_token: string | null;
  sent_at: string | null;
  last_error_code: string | null;
}

function createInMemoryAttemptStore() {
  const rows = new Map<string, SimulatedAttemptRow>();
  const keyOf = (notificationId: string, tokenHash: string) =>
    `${notificationId}:${tokenHash}`;

  const store: FcmDeliveryAttemptStore = {
    async claimAttempt({
      notificationId,
      deviceTokenHash,
      leaseSeconds,
      nowIso,
      allowConfigErrorRetry,
    }) {
      assert.match(deviceTokenHash, /^[0-9a-f]{64}$/);
      const nowMs = Date.parse(nowIso);
      const leaseSecs = Math.max(10, Math.min(leaseSeconds, 300));
      const leaseExpiresAt = new Date(nowMs + leaseSecs * 1000).toISOString();
      const k = keyOf(notificationId, deviceTokenHash);
      const existing = rows.get(k);

      if (!existing) {
        const leaseToken = randomUUID();
        rows.set(k, {
          notification_id: notificationId,
          device_token_hash: deviceTokenHash,
          status: 'sending',
          attempt_count: 1,
          last_attempt_at: nowIso,
          lease_expires_at: leaseExpiresAt,
          lease_token: leaseToken,
          sent_at: null,
          last_error_code: null,
        });
        return {
          ok: true,
          claimed: true,
          status: 'sending',
          attemptCount: 1,
          leaseToken,
          leaseExpiresAt,
        };
      }

      const leaseExpired =
        existing.status === 'sending' &&
        existing.lease_expires_at !== null &&
        Date.parse(existing.lease_expires_at) <= nowMs;

      if (
        existing.status === 'retryable_failed' ||
        leaseExpired ||
        (allowConfigErrorRetry === true && existing.status === 'config_error')
      ) {
        const leaseToken = randomUUID();
        existing.status = 'sending';
        existing.attempt_count += 1;
        existing.last_attempt_at = nowIso;
        existing.lease_expires_at = leaseExpiresAt;
        existing.lease_token = leaseToken;
        return {
          ok: true,
          claimed: true,
          status: 'sending',
          attemptCount: existing.attempt_count,
          leaseToken,
          leaseExpiresAt,
        };
      }

      return {
        ok: true,
        claimed: false,
        status: existing.status,
        attemptCount: existing.attempt_count,
        leaseExpiresAt: existing.lease_expires_at,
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
      assert.match(deviceTokenHash, /^[0-9a-f]{64}$/);
      if (errorCode !== null) {
        assert.match(errorCode, /^[A-Z0-9_:-]{1,64}$/);
      }
      const existing = rows.get(keyOf(notificationId, deviceTokenHash));
      if (!existing) {
        return { ok: true, updated: false, status: 'missing' };
      }
      if (existing.status !== 'sending' || existing.lease_token !== leaseToken) {
        return { ok: true, updated: false, status: existing.status };
      }

      existing.status = status;
      if (status === 'sent') {
        existing.sent_at = existing.sent_at ?? nowIso;
        existing.last_error_code = null;
      } else {
        existing.last_error_code = errorCode;
      }
      existing.lease_expires_at = null;
      existing.lease_token = null;
      return { ok: true, updated: true, status };
    },
  };

  return { store, rows };
}

test('FCM persistent deduplication: duplicate webhook, concurrent claims, partial retry, stale lease recovery, DB/disable failures, config errors, no devices, and zero secret leakage', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson, privateKey } = createFakeTestServiceAccountJson();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const notificationId = '44444444-4444-4444-8444-444444444444';

  // Error classifier & safe error code unit checks
  assert.equal(
    classifyFcmSendError(503, { error: { status: 'UNAVAILABLE' } }),
    'retryable'
  );
  assert.equal(
    classifyFcmSendError(429, {
      error: { status: 'RESOURCE_EXHAUSTED', details: [{ errorCode: 'QUOTA_EXCEEDED' }] },
    }),
    'retryable'
  );
  assert.equal(
    classifyFcmSendError(403, {
      error: { status: 'PERMISSION_DENIED', details: [{ errorCode: 'SENDER_ID_MISMATCH' }] },
    }),
    'config_error'
  );
  assert.equal(
    classifyFcmSendError(404, {
      error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] },
    }),
    'permanent_token_invalid'
  );
  assert.equal(
    getSafeFcmErrorCode(
      404,
      {
        error: {
          status: 'NOT_FOUND',
          message: 'raw secret token fcm-secret-xyz',
          details: [{ errorCode: 'UNREGISTERED' }],
        },
      },
      'permanent_token_invalid'
    ),
    'UNREGISTERED'
  );

  // Android payload tag / collapse_key defense-in-depth
  const payload = buildSafeFcmMessagePayload('tok-a', {
    ownerUserId: ownerId,
    notificationId,
    title: 'تحديث',
    body: 'محتوى',
  }) as {
    message: {
      android: { collapse_key?: string; notification: { tag?: string } };
    };
  };
  assert.equal(payload.message.android.collapse_key, notificationId);
  assert.equal(payload.message.android.notification.tag, notificationId);

  const loggedLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.warn = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.error = (...args: unknown[]) => loggedLines.push(args.join(' '));

  try {
    // 1. Partial success (tok-a sent, tok-b 503) -> retry skips tok-a -> duplicate webhook skips both
    {
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const disabledTokens: string[] = [];
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-a-secret', 'tok-b-secret'] };
        },
        async disableToken(_uid, token) {
          disabledTokens.push(token);
          return true;
        },
      };

      let attempt = 1;
      const sendsPerToken: Record<string, number> = {};
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          message: { token: string };
        };
        const tok = parsed.message.token;
        sendsPerToken[tok] = (sendsPerToken[tok] ?? 0) + 1;
        if (tok === 'tok-a-secret') {
          return new Response(JSON.stringify({ name: 'msg-a' }), { status: 200 });
        }
        if (attempt === 1) {
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), {
            status: 503,
          });
        }
        return new Response(JSON.stringify({ name: 'msg-b' }), { status: 200 });
      };

      const first = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T10:00:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(first.outcome, 'partial_retryable');
      assert.equal(getFcmDispatchHttpStatus(first), 503);
      assert.equal(first.sent, 1);
      assert.equal(first.retryableFailed, 1);
      assert.deepEqual(disabledTokens, []);

      // Verify NO raw device tokens are stored in fcm_delivery_attempts rows
      const serializedRows = JSON.stringify(Array.from(attemptRows.values()));
      assert.equal(serializedRows.includes('tok-a-secret'), false);
      assert.equal(serializedRows.includes('tok-b-secret'), false);
      assert.equal(
        serializedRows.includes(await hashDeviceTokenSha256('tok-a-secret')),
        true
      );

      // Retry: tok-a skipped, only tok-b retried and succeeds -> 200
      attempt = 2;
      const second = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T10:00:15.000Z'),
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(second.outcome, 'sent');
      assert.equal(getFcmDispatchHttpStatus(second), 200);
      assert.equal(second.skippedAlreadySent, 1);
      assert.equal(second.attempted, 1);
      assert.equal(second.sent, 1);
      assert.equal(sendsPerToken['tok-a-secret'], 1);
      assert.equal(sendsPerToken['tok-b-secret'], 2);

      // Duplicate webhook delivery after completion -> 200, 0 sends
      const dup = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T10:01:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(dup.outcome, 'sent');
      assert.equal(getFcmDispatchHttpStatus(dup), 200);
      assert.equal(dup.attempted, 0);
      assert.equal(dup.skippedAlreadySent, 2);
      assert.equal(sendsPerToken['tok-a-secret'], 1);
      assert.equal(sendsPerToken['tok-b-secret'], 2);
    }

    // 2. Two simultaneous concurrent requests for the same device -> strictly 1 sends
    {
      const { store: attemptStore } = createInMemoryAttemptStore();
      const notifConcurrent = '55555555-5555-4555-8555-555555555555';
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-concurrent'] };
        },
        async disableToken() {
          return true;
        },
      };

      let sendCount = 0;
      let releaseSend!: () => void;
      const sendGate = new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
      let sendStarted!: () => void;
      const sendStartedPromise = new Promise<void>((resolve) => {
        sendStarted = resolve;
      });

      const fakeFetch: typeof fetch = async (input) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
            { status: 200 }
          );
        }
        sendCount += 1;
        sendStarted();
        await sendGate;
        return new Response(JSON.stringify({ name: 'msg-1' }), { status: 200 });
      };

      const req1Promise = dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T11:00:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifConcurrent }
      );
      await sendStartedPromise;

      // Second request arrives WHILE first request holds active 'sending' lease
      const req2 = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T11:00:10.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifConcurrent }
      );
      assert.equal(sendCount, 1, 'concurrent request must NOT send duplicate');
      assert.equal(req2.attempted, 0);
      assert.equal(req2.skippedInFlight, 1);
      assert.equal(getFcmDispatchHttpStatus(req2), 503);

      releaseSend();
      const req1 = await req1Promise;
      assert.equal(req1.outcome, 'sent');
      assert.equal(getFcmDispatchHttpStatus(req1), 200);
      assert.equal(sendCount, 1);
    }

    // 3. Expired lease recovery + stale worker fencing check
    {
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const notifLease = '66666666-6666-4666-8666-666666666666';
      const tokenHash = await hashDeviceTokenSha256('tok-lease');

      // Worker 1 claims at t=0 with 60s lease and stalls
      const claim1 = await attemptStore.claimAttempt({
        notificationId: notifLease,
        deviceTokenHash: tokenHash,
        leaseSeconds: 60,
        nowIso: '2026-12-19T12:00:00.000Z',
      });
      assert.equal(claim1.ok && claim1.claimed, true);
      if (!claim1.ok || !claim1.claimed) return;

      // Worker 2 retries after lease expiry (t=61s) and succeeds
      const recovered = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-lease'] };
            },
            async disableToken() {
              return true;
            },
          },
          attemptStore,
          leaseSeconds: 60,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: async (input) => {
            if (String(input) === 'https://oauth2.googleapis.com/token') {
              return new Response(
                JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
                { status: 200 }
              );
            }
            return new Response(JSON.stringify({ name: 'msg-recovered' }), {
              status: 200,
            });
          },
          now: () => new Date('2026-12-19T12:01:01.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifLease }
      );
      assert.equal(recovered.outcome, 'sent');
      assert.equal(getFcmDispatchHttpStatus(recovered), 200);
      assert.equal(rows.get(`${notifLease}:${tokenHash}`)?.attempt_count, 2);

      // Stalled Worker 1 tries to overwrite 'sent' with 'retryable_failed' using stale leaseToken
      const staleComplete = await attemptStore.completeAttempt({
        notificationId: notifLease,
        deviceTokenHash: tokenHash,
        leaseToken: claim1.leaseToken,
        status: 'retryable_failed',
        errorCode: 'NETWORK_ERROR',
        nowIso: '2026-12-19T12:01:05.000Z',
      });
      assert.deepEqual(staleComplete, { ok: true, updated: false, status: 'sent' });
      assert.equal(rows.get(`${notifLease}:${tokenHash}`)?.status, 'sent');
    }

    // 4. DB state-write failure (completeAttempt fails) MUST NOT return HTTP 200
    {
      const notifWriteFail = '77777777-7777-4777-8777-777777777777';
      const base = createInMemoryAttemptStore();
      const summary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-db-fail'] };
            },
            async disableToken() {
              return true;
            },
          },
          attemptStore: {
            claimAttempt: base.store.claimAttempt,
            async completeAttempt() {
              return { ok: false, errorCode: 'COMPLETE_RPC_FAILED' };
            },
          },
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: async (input) => {
            if (String(input) === 'https://oauth2.googleapis.com/token') {
              return new Response(
                JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
                { status: 200 }
              );
            }
            return new Response(JSON.stringify({ name: 'msg-ok' }), { status: 200 });
          },
        },
        { ownerUserId: ownerId, notificationId: notifWriteFail }
      );
      assert.equal(summary.sent, 1);
      assert.equal(summary.stateWriteFailures, 1);
      assert.equal(getFcmDispatchHttpStatus(summary), 503);
    }

    // 5. Invalid token where disableToken FAILS MUST NOT return HTTP 200 and records permanent_failed
    {
      const notifDisableFail = '88888888-8888-4888-8888-888888888888';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const tokenHash = await hashDeviceTokenSha256('tok-unreg-fail-disable');
      const summary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-unreg-fail-disable'] };
            },
            async disableToken() {
              return false;
            },
          },
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: async (input) => {
            if (String(input) === 'https://oauth2.googleapis.com/token') {
              return new Response(
                JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
                { status: 200 }
              );
            }
            return new Response(
              JSON.stringify({
                error: {
                  code: 404,
                  status: 'NOT_FOUND',
                  details: [{ errorCode: 'UNREGISTERED' }],
                },
              }),
              { status: 404 }
            );
          },
        },
        { ownerUserId: ownerId, notificationId: notifDisableFail }
      );
      assert.equal(summary.permanentFailed, 1);
      assert.equal(summary.tokenDisableFailures, 1);
      assert.equal(getFcmDispatchHttpStatus(summary), 503);
      assert.equal(
        rows.get(`${notifDisableFail}:${tokenHash}`)?.status,
        'permanent_failed'
      );
      assert.equal(
        rows.get(`${notifDisableFail}:${tokenHash}`)?.last_error_code,
        'TOKEN_DISABLE_FAILED'
      );
    }

    // 6. Firebase config / permission error -> HTTP 500 (missing env & SENDER_ID_MISMATCH)
    {
      const missingEnvSummary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-x'] };
            },
            async disableToken() {
              return true;
            },
          },
          getServiceAccountJson: () => undefined,
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(missingEnvSummary.outcome, 'config_error');
      assert.equal(missingEnvSummary.skippedReason, 'firebase_env_missing');
      assert.equal(getFcmDispatchHttpStatus(missingEnvSummary), 500);

      const { store: attemptStore } = createInMemoryAttemptStore();
      const cfgSummary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-cfg'] };
            },
            async disableToken() {
              return true;
            },
          },
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: async (input) => {
            if (String(input) === 'https://oauth2.googleapis.com/token') {
              return new Response(
                JSON.stringify({ access_token: 'oauth-secret-abc', expires_in: 3600 }),
                { status: 200 }
              );
            }
            return new Response(
              JSON.stringify({
                error: {
                  code: 403,
                  status: 'PERMISSION_DENIED',
                  details: [{ errorCode: 'SENDER_ID_MISMATCH' }],
                },
              }),
              { status: 403 }
            );
          },
        },
        { ownerUserId: ownerId, notificationId: '99999999-9999-4999-8999-999999999999' }
      );
      assert.equal(cfgSummary.outcome, 'config_error');
      assert.equal(getFcmDispatchHttpStatus(cfgSummary), 500);
      assert.equal(cfgSummary.disabledCount, 0);
    }

    // 7. No enabled devices -> HTTP 200, zero OAuth/FCM calls
    {
      let fetchCalled = false;
      const noDevSummary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: [] };
            },
            async disableToken() {
              return true;
            },
          },
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: async () => {
            fetchCalled = true;
            return new Response('{}', { status: 200 });
          },
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(noDevSummary.outcome, 'skipped');
      assert.equal(noDevSummary.skippedReason, 'no_enabled_devices');
      assert.equal(getFcmDispatchHttpStatus(noDevSummary), 200);
      assert.equal(fetchCalled, false);
    }

    // 8. In-app notification remains untouched when FCM completely fails (never throws)
    {
      const savedNotifications = [{ id: notificationId, title: 'تنبيه داخلي', is_read: false }];
      const crashSummary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              throw new Error('db timeout');
            },
            async disableToken() {
              return false;
            },
          },
          getServiceAccountJson: () => serviceAccountJson,
        },
        { ownerUserId: ownerId, notificationId }
      );
      assert.equal(getFcmDispatchHttpStatus(crashSummary), 503);
      assert.equal(savedNotifications.length, 1);
      assert.equal(savedNotifications[0].is_read, false);
    }

    // 9. Zero token/secret/private-key leakage in logs
    const allLogs = loggedLines.join('\n');
    for (const secret of [
      'tok-a-secret',
      'tok-b-secret',
      'tok-concurrent',
      'oauth-secret-abc',
      privateKey.slice(0, 40),
    ]) {
      assert.equal(allLogs.includes(secret), false);
    }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    clearFcmAccessTokenCacheForTests();
  }
});

test('FCM logout coordination: single shared deadline, sign-out order, error resilience, and session-guarded delayed compensation', async () => {
  // 1. performSignOutWithPushDisable finishes disable BEFORE auth signOut
  const events: string[] = [];
  await performSignOutWithPushDisable(
    async () => {
      events.push('disable:start');
      await new Promise((r) => setTimeout(r, 20));
      events.push('disable:end');
    },
    async () => {
      events.push('signOut');
    },
    PUSH_DISABLE_TIMEOUT_MS
  );
  assert.deepEqual(events, ['disable:start', 'disable:end', 'signOut']);

  // 2. If disable throws, signOut STILL completes normally
  let signedOutAfterError = false;
  await performSignOutWithPushDisable(
    async () => {
      throw new Error('offline');
    },
    async () => {
      signedOutAfterError = true;
    },
    100
  );
  assert.equal(signedOutAfterError, true);

  // 3. Single shared deadline inside manager: hung pending + disable does NOT double timeout
  const { client: baseClient } = createInMemoryPushClient();
  let releaseInsert!: () => void;
  const insertGate = new Promise<void>((resolve) => {
    releaseInsert = resolve;
  });
  let insertStarted!: () => void;
  const insertStartedPromise = new Promise<void>((resolve) => {
    insertStarted = resolve;
  });
  let updateCallsAfterSignOut = 0;
  let sessionStillActive = true;

  const client: PushDevicesClientLike = {
    from(table) {
      const api = baseClient.from(table);
      return {
        ...api,
        async insert(values) {
          insertStarted();
          await insertGate;
          return api.insert(values);
        },
        update(values) {
          if (!sessionStillActive) {
            updateCallsAfterSignOut += 1;
          }
          return api.update(values);
        },
      };
    },
  };

  const listeners = new Map<string, (payload: unknown) => void>();
  const plugin: PushNotificationsPluginLike = {
    async checkPermissions() {
      return { receive: 'granted' };
    },
    async requestPermissions() {
      return { receive: 'granted' };
    },
    async createChannel() {},
    async register() {},
    addListener: ((eventName: string, fn: (payload: unknown) => void) => {
      listeners.set(eventName, fn);
      return Promise.resolve({
        remove() {
          listeners.delete(eventName);
        },
      });
    }) as PushNotificationsPluginLike['addListener'],
    async removeAllListeners() {
      listeners.clear();
    },
  };

  const manager = createPushNotificationManager({
    getRuntime: () => 'capacitor_android',
    getClient: () => client,
    getPlugin: () => plugin,
    disableTimeoutMs: 60,
    canDisableToken: () => sessionStillActive,
  });

  await manager.start('user-deadline');
  listeners.get('registration')?.({ value: 'tok-deadline' });
  await insertStartedPromise;

  const startedAt = Date.now();
  await manager.disableCurrentDevice('user-deadline');
  const elapsedMs = Date.now() - startedAt;
  assert.equal(
    elapsedMs < 110,
    true,
    `expected single shared ~60ms deadline, got ${elapsedMs}ms`
  );

  // Now simulate Supabase session already signed out BEFORE late insert finishes:
  // delayed compensation must NOT blindly issue an unauthenticated RLS UPDATE.
  sessionStillActive = false;
  releaseInsert();
  await manager.waitForPendingRegistrations();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    updateCallsAfterSignOut,
    0,
    'delayed compensation must not blindly update DB after session has ended'
  );
});

test('Account deletion: disables all enabled user_push_devices tokens without assuming CASCADE and never blocks deletion on failure', async () => {
  const rows = [
    { owner_user_id: 'user-del', device_token: 'tok-1', is_enabled: true, updated_at: '' },
    { owner_user_id: 'user-del', device_token: 'tok-2', is_enabled: true, updated_at: '' },
    { owner_user_id: 'user-keep', device_token: 'tok-3', is_enabled: true, updated_at: '' },
  ];

  const res = await disablePushDevicesForDeletedUser(
    {
      async disableAllEnabledForUser(uid, nowIso) {
        for (const r of rows) {
          if (r.owner_user_id === uid && r.is_enabled) {
            r.is_enabled = false;
            r.updated_at = nowIso;
          }
        }
        return { ok: true };
      },
    },
    'user-del',
    '2026-12-19T15:00:00.000Z'
  );

  assert.deepEqual(res, { attempted: true, disabled: true });
  assert.equal(rows[0].is_enabled, false);
  assert.equal(rows[0].updated_at, '2026-12-19T15:00:00.000Z');
  assert.equal(rows[1].is_enabled, false);
  assert.equal(rows[2].is_enabled, true, 'must never affect other users');

  // If DB update throws (e.g., missing service_role grant), deletion continues cleanly
  const failedRes = await disablePushDevicesForDeletedUser(
    {
      async disableAllEnabledForUser() {
        throw new Error('permission denied for table user_push_devices');
      },
    },
    'user-del'
  );
  assert.deepEqual(failedRes, { attempted: true, disabled: false });
});

function createInMemoryRetryStore(
  rows: Map<string, SimulatedAttemptRow>,
  notifications: Map<string, FcmNotificationInput>
): FcmPendingRetryStore {
  return {
    async listPendingNotificationIds({ limit, maxAttempts, nowIso, includeConfigErrors }) {
      const nowMs = Date.parse(nowIso);
      const ids = new Set<string>();
      for (const row of rows.values()) {
        const isRetryable =
          row.status === 'retryable_failed' && row.attempt_count < maxAttempts;
        const isExpiredLease =
          row.status === 'sending' &&
          row.attempt_count < maxAttempts &&
          row.lease_expires_at !== null &&
          Date.parse(row.lease_expires_at) <= nowMs;
        const isConfigRetry = includeConfigErrors && row.status === 'config_error';
        if (isRetryable || isExpiredLease || isConfigRetry) {
          ids.add(row.notification_id);
          if (ids.size >= limit) {
            break;
          }
        }
      }
      return { ok: true, notificationIds: Array.from(ids) };
    },
    async getNotificationById(notificationId) {
      return { ok: true, notification: notifications.get(notificationId) ?? null };
    },
  };
}

test('FCM automatic retry worker: webhook failure recovery, expired lease, zero duplicates, mid-batch crash, config_error recovery, concurrency, per-send timeout, and zero secret leakage', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson, privateKey } = createFakeTestServiceAccountJson();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const loggedLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.warn = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.error = (...args: unknown[]) => loggedLines.push(args.join(' '));

  try {
    // 1. Retry after Webhook failure + zero duplicate sends to already-sent devices
    {
      const notifId = 'aaaaaaaa-1111-4111-8111-111111111111';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const notifications = new Map<string, FcmNotificationInput>([
        [notifId, { ownerUserId: ownerId, notificationId: notifId }],
      ]);
      const retryStore = createInMemoryRetryStore(rows, notifications);
      const sends: Record<string, number> = {};
      let mode: 'fail_b' | 'ok' = 'fail_b';

      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-retry-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        if (tok === 'tok-retry-b' && mode === 'fail_b') {
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), {
            status: 503,
          });
        }
        return new Response(JSON.stringify({ name: 'msg-ok' }), { status: 200 });
      };

      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-retry-a', 'tok-retry-b'] };
        },
        async disableToken() {
          return true;
        },
      };

      const webhookAttempt = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T10:00:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifId }
      );
      assert.equal(getFcmDispatchHttpStatus(webhookAttempt), 503);
      assert.equal(sends['tok-retry-a'], 1);
      assert.equal(sends['tok-retry-b'], 1);

      // Scheduled retry worker recovers tok-retry-b and NEVER resends tok-retry-a
      mode = 'ok';
      const batch = await dispatchPendingFcmRetries({
        store: deviceStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T10:05:00.000Z'),
      });
      assert.equal(batch.httpStatus, 200);
      assert.equal(batch.ok, true);
      assert.equal(batch.scanned, 1);
      assert.equal(batch.succeeded, 1);
      assert.equal(sends['tok-retry-a'], 1);
      assert.equal(sends['tok-retry-b'], 2);

      // Subsequent sweep finds nothing left to retry
      const secondBatch = await dispatchPendingFcmRetries({
        store: deviceStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T10:10:00.000Z'),
      });
      assert.equal(secondBatch.scanned, 0);
      assert.equal(secondBatch.httpStatus, 200);
      assert.equal(sends['tok-retry-a'], 1);
      assert.equal(sends['tok-retry-b'], 2);

      // Zero secret/token leakage in summary
      const batchText = JSON.stringify(batch);
      for (const secret of [
        'tok-retry-a',
        'tok-retry-b',
        'oauth-retry-secret',
        privateKey.slice(0, 40),
      ]) {
        assert.equal(batchText.includes(secret), false);
      }
    }

    // 2. Multi-device mid-batch crash: D1 sent, D2 stuck in 'sending' (60s lease),
    //    D3 untouched thanks to claim-just-before-send -> retry BEFORE D2 expiry sends D3 immediately,
    //    then retry AFTER D2 expiry reclaims & sends D2 without duplicating D1 or D3!
    {
      const notifCrash = 'bbbbbbbb-2222-4222-8222-222222222222';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const notifications = new Map<string, FcmNotificationInput>([
        [notifCrash, { ownerUserId: ownerId, notificationId: notifCrash }],
      ]);
      const retryStore = createInMemoryRetryStore(rows, notifications);
      const d1Hash = await hashDeviceTokenSha256('tok-crash-d1');
      const d2Hash = await hashDeviceTokenSha256('tok-crash-d2');
      const d3Hash = await hashDeviceTokenSha256('tok-crash-d3');

      // Seed mid-batch crash state at t=12:00:00Z
      rows.set(`${notifCrash}:${d1Hash}`, {
        notification_id: notifCrash,
        device_token_hash: d1Hash,
        status: 'sent',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T12:00:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: '2026-12-19T12:00:01.000Z',
        last_error_code: null,
      });
      const staleLeaseToken = randomUUID();
      rows.set(`${notifCrash}:${d2Hash}`, {
        notification_id: notifCrash,
        device_token_hash: d2Hash,
        status: 'sending',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T12:00:02.000Z',
        lease_expires_at: '2026-12-19T12:01:02.000Z',
        lease_token: staleLeaseToken,
        sent_at: null,
        last_error_code: null,
      });
      // D3 has NO row because worker uses claim-just-before-send!

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-crash-d1', 'tok-crash-d2', 'tok-crash-d3'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-crash-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        return new Response(JSON.stringify({ name: 'msg-ok' }), { status: 200 });
      };

      // At t=12:00:15Z (D2 lease still active): D3 is claimed & delivered immediately; D1 & D2 skipped
      const earlyPass = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          leaseSeconds: 60,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T12:00:15.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifCrash }
      );
      assert.equal(getFcmDispatchHttpStatus(earlyPass), 503);
      assert.equal(earlyPass.skippedAlreadySent, 1);
      assert.equal(earlyPass.skippedInFlight, 1);
      assert.equal(earlyPass.sent, 1);
      assert.equal(sends['tok-crash-d1'] ?? 0, 0);
      assert.equal(sends['tok-crash-d2'] ?? 0, 0);
      assert.equal(sends['tok-crash-d3'], 1);
      assert.equal(rows.has(`${notifCrash}:${d3Hash}`), true);

      // At t=12:01:05Z (D2 lease expired): retry worker reclaims ONLY D2 and finishes with 200
      const recoveryBatch = await dispatchPendingFcmRetries({
        store: deviceStore,
        attemptStore,
        retryStore,
        leaseSeconds: 60,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T12:01:05.000Z'),
      });
      assert.equal(recoveryBatch.httpStatus, 200);
      assert.equal(recoveryBatch.succeeded, 1);
      assert.equal(sends['tok-crash-d1'] ?? 0, 0);
      assert.equal(sends['tok-crash-d2'], 1);
      assert.equal(sends['tok-crash-d3'], 1);

      // Stale lease_token from crashed worker MUST be rejected
      const staleResult = await attemptStore.completeAttempt({
        notificationId: notifCrash,
        deviceTokenHash: d2Hash,
        leaseToken: staleLeaseToken,
        status: 'retryable_failed',
        errorCode: 'NETWORK_ERROR',
        nowIso: '2026-12-19T12:01:10.000Z',
      });
      assert.deepEqual(staleResult, { ok: true, updated: false, status: 'sent' });
      assert.equal(rows.get(`${notifCrash}:${d2Hash}`)?.status, 'sent');
    }

    // 3. config_error recovery after fixing Firebase config:
    //    default sweep (includeConfigErrors=false) does NOT retry-storm;
    //    manual recovery sweep (includeConfigErrors=true) retries ONLY config_error and skips sent/permanent_failed.
    {
      const notifCfg = 'cccccccc-3333-4333-8333-333333333333';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const notifications = new Map<string, FcmNotificationInput>([
        [notifCfg, { ownerUserId: ownerId, notificationId: notifCfg }],
      ]);
      const retryStore = createInMemoryRetryStore(rows, notifications);
      const sentHash = await hashDeviceTokenSha256('tok-cfg-sent');
      const permHash = await hashDeviceTokenSha256('tok-cfg-perm');
      const cfgHash = await hashDeviceTokenSha256('tok-cfg-broken');

      rows.set(`${notifCfg}:${sentHash}`, {
        notification_id: notifCfg,
        device_token_hash: sentHash,
        status: 'sent',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T13:00:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: '2026-12-19T13:00:01.000Z',
        last_error_code: null,
      });
      rows.set(`${notifCfg}:${permHash}`, {
        notification_id: notifCfg,
        device_token_hash: permHash,
        status: 'permanent_failed',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T13:00:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: null,
        last_error_code: 'UNREGISTERED',
      });
      rows.set(`${notifCfg}:${cfgHash}`, {
        notification_id: notifCfg,
        device_token_hash: cfgHash,
        status: 'config_error',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T13:00:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: null,
        last_error_code: 'SENDER_ID_MISMATCH',
      });

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return {
            ok: true,
            tokens: ['tok-cfg-sent', 'tok-cfg-perm', 'tok-cfg-broken'],
          };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-cfg-fixed', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        return new Response(JSON.stringify({ name: 'msg-fixed' }), { status: 200 });
      };

      // Automatic sweep (default includeConfigErrors: false) must NOT retry config_error
      const autoSweep = await dispatchPendingFcmRetries(
        {
          store: deviceStore,
          attemptStore,
          retryStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:05:00.000Z'),
        },
        { includeConfigErrors: false }
      );
      assert.equal(autoSweep.scanned, 0);
      assert.equal(sends['tok-cfg-broken'] ?? 0, 0);

      // Recovery sweep after fixing Firebase config retries ONLY config_error
      const recoverySweep = await dispatchPendingFcmRetries(
        {
          store: deviceStore,
          attemptStore,
          retryStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:10:00.000Z'),
        },
        { includeConfigErrors: true }
      );
      assert.equal(recoverySweep.httpStatus, 200);
      assert.equal(recoverySweep.succeeded, 1);
      assert.equal(sends['tok-cfg-sent'] ?? 0, 0);
      assert.equal(sends['tok-cfg-perm'] ?? 0, 0);
      assert.equal(sends['tok-cfg-broken'], 1);
      assert.equal(rows.get(`${notifCfg}:${cfgHash}`)?.status, 'sent');
    }

    // 4. Concurrent retry worker + new Webhook call on the same notification -> strictly 1 send
    {
      const notifRace = 'dddddddd-4444-4444-8444-444444444444';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const notifications = new Map<string, FcmNotificationInput>([
        [notifRace, { ownerUserId: ownerId, notificationId: notifRace }],
      ]);
      const retryStore = createInMemoryRetryStore(rows, notifications);
      const tokHash = await hashDeviceTokenSha256('tok-race-retry');

      // Seed retryable_failed row so retry worker picks it up
      rows.set(`${notifRace}:${tokHash}`, {
        notification_id: notifRace,
        device_token_hash: tokHash,
        status: 'retryable_failed',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T14:00:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: null,
        last_error_code: 'UNAVAILABLE',
      });

      let sendCount = 0;
      let releaseSend!: () => void;
      const sendGate = new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
      let sendStarted!: () => void;
      const sendStartedPromise = new Promise<void>((resolve) => {
        sendStarted = resolve;
      });

      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-race-retry'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-race-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        sendCount += 1;
        sendStarted();
        await sendGate;
        return new Response(JSON.stringify({ name: 'msg-once' }), { status: 200 });
      };

      const retryWorkerPromise = dispatchPendingFcmRetries({
        store: deviceStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T14:05:00.000Z'),
      });
      await sendStartedPromise;

      const concurrentWebhook = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T14:05:01.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifRace }
      );
      assert.equal(sendCount, 1);
      assert.equal(concurrentWebhook.skippedInFlight, 1);
      assert.equal(getFcmDispatchHttpStatus(concurrentWebhook), 503);

      releaseSend();
      const workerResult = await retryWorkerPromise;
      assert.equal(workerResult.httpStatus, 200);
      assert.equal(workerResult.succeeded, 1);
      assert.equal(sendCount, 1);
    }

    // 5. Per-send AbortController timeout cancels hung FCM fetch and records retryable_failed
    {
      assert.equal(DEFAULT_FCM_SEND_TIMEOUT_MS, 10_000);
      const notifTimeout = 'eeeeeeee-5555-4555-8555-555555555555';
      const { store: attemptStore, rows } = createInMemoryAttemptStore();
      const tokHash = await hashDeviceTokenSha256('tok-hung-fcm');

      const hungFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-timeout-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      };

      const timeoutSummary = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: ['tok-hung-fcm'] };
            },
            async disableToken() {
              return true;
            },
          },
          attemptStore,
          sendTimeoutMs: 40,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: hungFetch,
          now: () => new Date('2026-12-19T15:00:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifTimeout }
      );
      assert.equal(timeoutSummary.retryableFailed, 1);
      assert.equal(getFcmDispatchHttpStatus(timeoutSummary), 503);
      assert.equal(rows.get(`${notifTimeout}:${tokHash}`)?.status, 'retryable_failed');
      assert.equal(rows.get(`${notifTimeout}:${tokHash}`)?.last_error_code, 'NETWORK_ERROR');
    }

    // 6. Zero leakage across logs and raw rows
    const allLogs = loggedLines.join('\n');
    for (const secret of [
      'tok-retry-a',
      'tok-retry-b',
      'tok-crash-d1',
      'tok-crash-d2',
      'tok-crash-d3',
      'tok-cfg-broken',
      'tok-race-retry',
      'tok-hung-fcm',
      'oauth-retry-secret',
      'oauth-crash-secret',
      privateKey.slice(0, 40),
    ]) {
      assert.equal(allLogs.includes(secret), false);
    }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    clearFcmAccessTokenCacheForTests();
  }
});

interface SimulatedDispatchRow {
  notification_id: string;
  status: FcmNotificationDispatchStatus;
  attempt_count: number;
  last_attempt_at: string | null;
  lease_expires_at: string | null;
  lease_token: string | null;
  completed_at: string | null;
  last_error_code: string | null;
}

function createInMemoryNotificationDispatchStore() {
  const rows = new Map<string, SimulatedDispatchRow>();

  const store: FcmNotificationDispatchStore = {
    async claimDispatch({
      notificationId,
      leaseSeconds,
      maxAttempts,
      nowIso,
      allowConfigErrorRetry,
      allowExhaustedRetry,
    }) {
      const nowMs = Date.parse(nowIso);
      const leaseSecs = Math.max(10, Math.min(leaseSeconds, 300));
      const leaseExpiresAt = new Date(nowMs + leaseSecs * 1000).toISOString();
      const existing = rows.get(notificationId);

      if (!existing) {
        const leaseToken = randomUUID();
        rows.set(notificationId, {
          notification_id: notificationId,
          status: 'processing',
          attempt_count: 1,
          last_attempt_at: nowIso,
          lease_expires_at: leaseExpiresAt,
          lease_token: leaseToken,
          completed_at: null,
          last_error_code: null,
        });
        return {
          ok: true,
          claimed: true,
          status: 'processing',
          attemptCount: 1,
          leaseToken,
          leaseExpiresAt,
        };
      }

      const leaseExpired =
        existing.status === 'processing' &&
        existing.lease_expires_at !== null &&
        Date.parse(existing.lease_expires_at) <= nowMs;

      if (
        !allowExhaustedRetry &&
        existing.attempt_count >= maxAttempts &&
        (existing.status === 'retryable_failed' || leaseExpired)
      ) {
        existing.status = 'exhausted';
        existing.lease_expires_at = null;
        existing.lease_token = null;
        existing.last_error_code = existing.last_error_code ?? 'MAX_ATTEMPTS_REACHED';
        return {
          ok: true,
          claimed: false,
          status: 'exhausted',
          attemptCount: existing.attempt_count,
          leaseExpiresAt: null,
        };
      }

      const atOrOverMax = existing.attempt_count >= maxAttempts;
      const canReclaim =
        (!atOrOverMax &&
          (existing.status === 'retryable_failed' || leaseExpired)) ||
        (allowConfigErrorRetry === true && existing.status === 'config_error') ||
        (allowExhaustedRetry === true &&
          (existing.status === 'exhausted' ||
            (atOrOverMax && (existing.status === 'retryable_failed' || leaseExpired))));

      if (canReclaim) {
        const leaseToken = randomUUID();
        existing.status = 'processing';
        existing.attempt_count += 1;
        existing.last_attempt_at = nowIso;
        existing.lease_expires_at = leaseExpiresAt;
        existing.lease_token = leaseToken;
        return {
          ok: true,
          claimed: true,
          status: 'processing',
          attemptCount: existing.attempt_count,
          leaseToken,
          leaseExpiresAt,
        };
      }

      return {
        ok: true,
        claimed: false,
        status: existing.status,
        attemptCount: existing.attempt_count,
        leaseExpiresAt: existing.lease_expires_at,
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
      if (errorCode !== null) {
        assert.match(errorCode, /^[A-Z0-9_:-]{1,64}$/);
      }
      const existing = rows.get(notificationId);
      if (!existing) {
        return { ok: true, updated: false, status: 'missing' };
      }
      if (existing.status !== 'processing' || existing.lease_token !== leaseToken) {
        return { ok: true, updated: false, status: existing.status };
      }

      const nextStatus: FcmNotificationDispatchStatus =
        status === 'retryable_failed' && existing.attempt_count >= maxAttempts
          ? 'exhausted'
          : status;

      existing.status = nextStatus;
      if (nextStatus === 'completed' || nextStatus === 'no_enabled_devices') {
        existing.completed_at = existing.completed_at ?? nowIso;
        existing.last_error_code = null;
      } else {
        existing.last_error_code =
          nextStatus === 'exhausted'
            ? (errorCode ?? 'MAX_ATTEMPTS_REACHED')
            : errorCode;
      }
      existing.lease_expires_at = null;
      existing.lease_token = null;
      return {
        ok: true,
        updated: true,
        status: nextStatus,
        attemptCount: existing.attempt_count,
      };
    },
  };

  return { store, rows };
}

function createFullRetryStore(params: {
  enabledSinceIso: string;
  ownerNotifications: Map<string, FcmNotificationInput & { createdAt: string }>;
  dispatchRows: Map<string, SimulatedDispatchRow>;
  attemptRows: Map<string, SimulatedAttemptRow>;
}): FcmPendingRetryStore {
  return {
    async listPendingNotificationIds({
      limit,
      maxAttempts,
      nowIso,
      includeConfigErrors,
      includeExhausted,
    }) {
      const nowMs = Date.parse(nowIso);
      const lookbackMs = 24 * 60 * 60 * 1000;
      const cutoffMs = Math.max(Date.parse(params.enabledSinceIso), nowMs - lookbackMs);
      const ids = new Set<string>();

      for (const row of params.dispatchRows.values()) {
        const isExpired =
          row.status === 'processing' &&
          row.attempt_count < maxAttempts &&
          row.lease_expires_at !== null &&
          Date.parse(row.lease_expires_at) <= nowMs;
        const isRetryable =
          row.status === 'retryable_failed' && row.attempt_count < maxAttempts;
        const isConfig = includeConfigErrors && row.status === 'config_error';
        const isExhausted =
          includeExhausted &&
          (row.status === 'exhausted' ||
            (row.attempt_count >= maxAttempts &&
              (row.status === 'retryable_failed' ||
                (row.status === 'processing' &&
                  row.lease_expires_at !== null &&
                  Date.parse(row.lease_expires_at) <= nowMs))));
        if (isExpired || isRetryable || isConfig || isExhausted) {
          ids.add(row.notification_id);
        }
      }

      for (const row of params.attemptRows.values()) {
        const isExpired =
          row.status === 'sending' &&
          row.attempt_count < maxAttempts &&
          row.lease_expires_at !== null &&
          Date.parse(row.lease_expires_at) <= nowMs;
        const isRetryable =
          row.status === 'retryable_failed' && row.attempt_count < maxAttempts;
        const isConfig = includeConfigErrors && row.status === 'config_error';
        const isExhausted =
          includeExhausted &&
          row.attempt_count >= maxAttempts &&
          (row.status === 'retryable_failed' ||
            (row.status === 'sending' &&
              row.lease_expires_at !== null &&
              Date.parse(row.lease_expires_at) <= nowMs));
        if (isExpired || isRetryable || isConfig || isExhausted) {
          ids.add(row.notification_id);
        }
      }

      for (const [id, notif] of params.ownerNotifications.entries()) {
        const createdMs = Date.parse(notif.createdAt);
        const hasDispatch = params.dispatchRows.has(id);
        const hasAttempt = Array.from(params.attemptRows.values()).some(
          (a) => a.notification_id === id
        );
        if (createdMs >= cutoffMs && createdMs <= nowMs && !hasDispatch && !hasAttempt) {
          ids.add(id);
        }
      }

      return { ok: true, notificationIds: Array.from(ids).slice(0, limit) };
    },

    async countExhausted({ maxAttempts }) {
      const notifications = Array.from(params.dispatchRows.values()).filter(
        (r) =>
          r.status === 'exhausted' ||
          ((r.status === 'retryable_failed' || r.status === 'processing') &&
            r.attempt_count >= maxAttempts)
      ).length;
      const deviceAttempts = Array.from(params.attemptRows.values()).filter(
        (r) =>
          (r.status === 'retryable_failed' || r.status === 'sending') &&
          r.attempt_count >= maxAttempts
      ).length;
      return { ok: true, notifications, deviceAttempts };
    },

    async getNotificationById(notificationId) {
      const row = params.ownerNotifications.get(notificationId);
      return { ok: true, notification: row ?? null };
    },
  };
}

test('FCM gap closure: pre-claim DB failure recovery, unprocessed cutoff, no-device terminal state, webhook/workflow concurrency, dispatch claim DB failure, exhausted lifecycle, and zero secret leakage', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson, privateKey } = createFakeTestServiceAccountJson();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const enabledSinceIso = '2026-12-19T09:00:00.000Z';
  const loggedLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.warn = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.error = (...args: unknown[]) => loggedLines.push(args.join(' '));

  try {
    // 1. Pre-claim failure BEFORE creating any fcm_delivery_attempts row -> recovered by Workflow
    {
      const notifId = '11111111-aaaa-4aaa-8aaa-111111111111';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [notifId, { ownerUserId: ownerId, notificationId: notifId, createdAt: '2026-12-19T09:05:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      let failFirstClaim = true;
      const flakyAttemptStore: FcmDeliveryAttemptStore = {
        async claimAttempt(args) {
          if (failFirstClaim) {
            return { ok: false, errorCode: 'CLAIM_RPC_FAILED' };
          }
          return attemptStore.claimAttempt(args);
        },
        completeAttempt: attemptStore.completeAttempt,
      };

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-preclaim-secret'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-gap-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        return new Response(JSON.stringify({ name: 'msg-recovered' }), { status: 200 });
      };

      // First Webhook run fails inside claim_fcm_delivery_attempt -> 0 rows in fcm_delivery_attempts!
      const firstRun = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore: flakyAttemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T09:05:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: notifId }
      );
      assert.equal(getFcmDispatchHttpStatus(firstRun), 503);
      assert.equal(attemptRows.size, 0, 'no device attempt row was created');
      assert.equal(dispatchRows.get(notifId)?.status, 'retryable_failed');
      assert.equal(sends['tok-preclaim-secret'] ?? 0, 0);

      // Workflow recovers the notification even though fcm_delivery_attempts was empty!
      failFirstClaim = false;
      const recovery = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore: flakyAttemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T09:10:00.000Z'),
      });
      assert.equal(recovery.httpStatus, 200);
      assert.equal(recovery.succeeded, 1);
      assert.equal(sends['tok-preclaim-secret'], 1);
      assert.equal(dispatchRows.get(notifId)?.status, 'completed');

      // Re-running Workflow never duplicates or re-queries completed notification
      const nextSweep = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore: flakyAttemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T09:15:00.000Z'),
      });
      assert.equal(nextSweep.scanned, 0);
      assert.equal(sends['tok-preclaim-secret'], 1);
    }

    // 2. DB failure DURING claimDispatch (no row created anywhere) + historical cutoff exclusion
    {
      const oldNotifId = '22222222-aaaa-4aaa-8aaa-222222222222';
      const newNotifId = '33333333-aaaa-4aaa-8aaa-333333333333';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [oldNotifId, { ownerUserId: ownerId, notificationId: oldNotifId, createdAt: '2026-12-19T08:00:00.000Z' }],
        [newNotifId, { ownerUserId: ownerId, notificationId: newNotifId, createdAt: '2026-12-19T09:30:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-unprocessed-secret'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-gap-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        return new Response(JSON.stringify({ name: 'msg-ok' }), { status: 200 });
      };

      // Webhook fails during claim_fcm_notification_dispatch -> must fail closed (503, 0 sends, 0 rows)
      const failedClaim = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: {
            async claimDispatch() {
              return { ok: false, errorCode: 'DISPATCH_CLAIM_RPC_FAILED' };
            },
            completeDispatch: dispatchStore.completeDispatch,
          },
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T09:30:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: newNotifId }
      );
      assert.equal(getFcmDispatchHttpStatus(failedClaim), 503);
      assert.equal(failedClaim.skippedReason, 'notification_dispatch_claim_failed');
      assert.equal(dispatchRows.size, 0);
      assert.equal(attemptRows.size, 0);
      assert.equal(sends['tok-unprocessed-secret'] ?? 0, 0);

      // Once DB recovers, Workflow discovers ONLY newNotifId (>= enabledSince) and NEVER sends oldNotifId!
      const sweep = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T09:35:00.000Z'),
      });
      assert.equal(sweep.scanned, 1);
      assert.equal(sweep.succeeded, 1);
      assert.equal(dispatchRows.has(oldNotifId), false);
      assert.equal(dispatchRows.get(newNotifId)?.status, 'completed');
      assert.equal(sends['tok-unprocessed-secret'], 1);
    }

    // 3. Notification with 0 enabled devices -> marked 'no_enabled_devices' and never retried/re-queried
    {
      const noDevId = '44444444-aaaa-4aaa-8aaa-444444444444';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [noDevId, { ownerUserId: ownerId, notificationId: noDevId, createdAt: '2026-12-19T10:00:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      let deviceLookupCalls = 0;
      const emptyDeviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          deviceLookupCalls += 1;
          return { ok: true, tokens: [] };
        },
        async disableToken() {
          return true;
        },
      };

      const first = await dispatchFcmForOwnerNotification(
        {
          store: emptyDeviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          now: () => new Date('2026-12-19T10:00:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: noDevId }
      );
      assert.equal(getFcmDispatchHttpStatus(first), 200);
      assert.equal(first.skippedReason, 'no_enabled_devices');
      assert.equal(dispatchRows.get(noDevId)?.status, 'no_enabled_devices');
      assert.equal(deviceLookupCalls, 1);

      // Workflow sweep does NOT pick it up as unprocessed
      const sweep = await dispatchPendingFcmRetries({
        store: emptyDeviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        now: () => new Date('2026-12-19T10:05:00.000Z'),
      });
      assert.equal(sweep.scanned, 0);
      assert.equal(deviceLookupCalls, 1);

      // Duplicate Webhook does NOT even re-query devices
      const dup = await dispatchFcmForOwnerNotification(
        {
          store: emptyDeviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          now: () => new Date('2026-12-19T10:06:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: noDevId }
      );
      assert.equal(dup.skippedReason, 'notification_no_enabled_devices');
      assert.equal(deviceLookupCalls, 1);
    }

    // 4. Concurrent Webhook + Workflow on the same unprocessed notification -> strictly 1 run & 1 send
    {
      const raceId = '55555555-aaaa-4aaa-8aaa-555555555555';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [raceId, { ownerUserId: ownerId, notificationId: raceId, createdAt: '2026-12-19T11:00:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      let sendCount = 0;
      let releaseSend!: () => void;
      const sendGate = new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
      let sendStarted!: () => void;
      const sendStartedPromise = new Promise<void>((resolve) => {
        sendStarted = resolve;
      });
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-race-dispatch'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-gap-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        sendCount += 1;
        sendStarted();
        await sendGate;
        return new Response(JSON.stringify({ name: 'msg-once' }), { status: 200 });
      };

      const webhookPromise = dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T11:00:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: raceId }
      );
      await sendStartedPromise;

      const workflowResult = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T11:00:06.000Z'),
      });
      // Unprocessed scan skips it because dispatch row 'processing' exists
      assert.equal(workflowResult.scanned, 0);
      assert.equal(sendCount, 1);

      // Direct concurrent webhook call sees 'notification_in_flight' (503) and does NOT send
      const secondWebhook = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T11:00:07.000Z'),
        },
        { ownerUserId: ownerId, notificationId: raceId }
      );
      assert.equal(secondWebhook.skippedReason, 'notification_in_flight');
      assert.equal(getFcmDispatchHttpStatus(secondWebhook), 503);
      assert.equal(sendCount, 1);

      releaseSend();
      const firstWebhook = await webhookPromise;
      assert.equal(getFcmDispatchHttpStatus(firstWebhook), 200);
      assert.equal(dispatchRows.get(raceId)?.status, 'completed');
      assert.equal(sendCount, 1);
    }

    // 5. Exhausted retries (8 attempts): stops infinite retries, reports visibility counts,
    //    and supports controlled manual recovery (includeExhausted=true) without resending 'sent' devices
    {
      const exhaustId = '66666666-aaaa-4aaa-8aaa-666666666666';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [exhaustId, { ownerUserId: ownerId, notificationId: exhaustId, createdAt: '2026-12-19T12:00:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      let failDeviceB = true;
      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: ['tok-exh-a', 'tok-exh-b'] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: 'oauth-gap-secret', expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        if (tok === 'tok-exh-b' && failDeviceB) {
          return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), {
            status: 503,
          });
        }
        return new Response(JSON.stringify({ name: 'msg-ok' }), { status: 200 });
      };

      // Run 8 failing attempts
      for (let i = 0; i < 8; i += 1) {
        await dispatchFcmForOwnerNotification(
          {
            store: deviceStore,
            notificationDispatchStore: dispatchStore,
            attemptStore,
            maxAttempts: 8,
            getServiceAccountJson: () => serviceAccountJson,
            fetchImpl: fakeFetch,
            now: () => new Date(Date.parse('2026-12-19T12:00:00.000Z') + i * 60_000),
          },
          { ownerUserId: ownerId, notificationId: exhaustId }
        );
      }

      assert.equal(dispatchRows.get(exhaustId)?.status, 'exhausted');
      assert.equal(dispatchRows.get(exhaustId)?.attempt_count, 8);
      assert.equal(sends['tok-exh-a'], 1, 'device A sent only once across all 8 attempts');
      assert.equal(sends['tok-exh-b'], 8);

      // Automatic sweep stops retrying it AND surfaces exact exhausted counts
      const autoSweep = await dispatchPendingFcmRetries(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          retryStore,
          maxAttempts: 8,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T12:15:00.000Z'),
        },
        { includeExhausted: false }
      );
      assert.equal(autoSweep.scanned, 0);
      assert.equal(autoSweep.exhaustedNotifications, 1);
      assert.equal(autoSweep.exhaustedDeviceAttempts, 1);
      assert.equal(sends['tok-exh-b'], 8);

      // After fixing root cause, manual recovery (includeExhausted=true) recovers ONLY device B
      failDeviceB = false;
      const manualRecovery = await dispatchPendingFcmRetries(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          retryStore,
          maxAttempts: 8,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T12:20:00.000Z'),
        },
        { includeExhausted: true }
      );
      assert.equal(manualRecovery.httpStatus, 200);
      assert.equal(manualRecovery.succeeded, 1);
      assert.equal(manualRecovery.exhaustedNotifications, 0);
      assert.equal(manualRecovery.exhaustedDeviceAttempts, 0);
      assert.equal(dispatchRows.get(exhaustId)?.status, 'completed');
      assert.equal(sends['tok-exh-a'], 1, 'device A must NEVER be resent during manual recovery');
      assert.equal(sends['tok-exh-b'], 9);

      // Verify zero secret leakage in summary/rows/logs
      const combined = JSON.stringify({
        autoSweep,
        manualRecovery,
        dispatchRows: Array.from(dispatchRows.values()),
        attemptRows: Array.from(attemptRows.values()),
      });
      for (const secret of [
        'tok-preclaim-secret',
        'tok-unprocessed-secret',
        'tok-race-dispatch',
        'tok-exh-a',
        'tok-exh-b',
        'oauth-gap-secret',
        privateKey.slice(0, 40),
      ]) {
        assert.equal(combined.includes(secret), false);
        assert.equal(loggedLines.join('\n').includes(secret), false);
      }
    }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    clearFcmAccessTokenCacheForTests();
  }
});

test('FCM surgical fixes: single-run manual recovery at attempt 8, scheduled cap enforcement, 12-device batching across runs, no resend of sent devices, concurrency, execution budget timeout, and zero secret leakage', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson, privateKey } = createFakeTestServiceAccountJson();
  const ownerId = '77777777-7777-4777-8777-777777777777';
  const enabledSinceIso = '2026-12-19T13:00:00.000Z';
  const loggedLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.warn = (...args: unknown[]) => loggedLines.push(args.join(' '));
  console.error = (...args: unknown[]) => loggedLines.push(args.join(' '));

  const allTokens: string[] = [];
  const oauthSecret = 'oauth-surgical-secret-value';

  try {
    // 1. Expired 'processing' at attempt 8 reclaimed in ONE manual includeExhausted=true run
    //    (while active unexpired 'processing' at attempt 8 stays protected),
    //    and 2. Scheduled run (includeExhausted=false) CANNOT bypass attempt 8.
    {
      const expiredProcId = '88888888-aaaa-4aaa-8aaa-111111111111';
      const activeProcId = '88888888-aaaa-4aaa-8aaa-222222222222';
      const scheduledCapId = '88888888-aaaa-4aaa-8aaa-333333333333';
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();

      const tokSent = 'tok-att8-already-sent';
      const tokExpired = 'tok-att8-expired-dev';
      const tokActive = 'tok-att8-active-dev';
      const tokScheduled = 'tok-att8-sched-dev';
      allTokens.push(tokSent, tokExpired, tokActive, tokScheduled);

      const ownerNotifications = new Map([
        [expiredProcId, { ownerUserId: ownerId, notificationId: expiredProcId, createdAt: '2026-12-19T13:01:00.000Z' }],
        [activeProcId, { ownerUserId: ownerId, notificationId: activeProcId, createdAt: '2026-12-19T13:02:00.000Z' }],
        [scheduledCapId, { ownerUserId: ownerId, notificationId: scheduledCapId, createdAt: '2026-12-19T13:03:00.000Z' }],
      ]);

      // Seed expired 'processing' at attempt 8
      dispatchRows.set(expiredProcId, {
        notification_id: expiredProcId,
        status: 'processing',
        attempt_count: 8,
        last_attempt_at: '2026-12-19T13:05:00.000Z',
        lease_expires_at: '2026-12-19T13:06:00.000Z',
        lease_token: randomUUID(),
        completed_at: null,
        last_error_code: 'NETWORK_ERROR',
      });
      const tokSentHash = await hashDeviceTokenSha256(tokSent);
      const tokExpiredHash = await hashDeviceTokenSha256(tokExpired);
      attemptRows.set(`${expiredProcId}:${tokSentHash}`, {
        notification_id: expiredProcId,
        device_token_hash: tokSentHash,
        status: 'sent',
        attempt_count: 1,
        last_attempt_at: '2026-12-19T13:01:10.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: '2026-12-19T13:01:10.000Z',
        last_error_code: null,
      });
      attemptRows.set(`${expiredProcId}:${tokExpiredHash}`, {
        notification_id: expiredProcId,
        device_token_hash: tokExpiredHash,
        status: 'sending',
        attempt_count: 8,
        last_attempt_at: '2026-12-19T13:05:00.000Z',
        lease_expires_at: '2026-12-19T13:06:00.000Z',
        lease_token: randomUUID(),
        sent_at: null,
        last_error_code: 'NETWORK_ERROR',
      });

      // Seed active (unexpired) 'processing' at attempt 8 — must NOT be reclaimed even manually
      dispatchRows.set(activeProcId, {
        notification_id: activeProcId,
        status: 'processing',
        attempt_count: 8,
        last_attempt_at: '2026-12-19T13:09:40.000Z',
        lease_expires_at: '2026-12-19T13:10:40.000Z',
        lease_token: randomUUID(),
        completed_at: null,
        last_error_code: null,
      });

      // Seed expired 'processing' at attempt 8 for scheduled rejection check
      dispatchRows.set(scheduledCapId, {
        notification_id: scheduledCapId,
        status: 'processing',
        attempt_count: 8,
        last_attempt_at: '2026-12-19T13:05:00.000Z',
        lease_expires_at: '2026-12-19T13:06:00.000Z',
        lease_token: randomUUID(),
        completed_at: null,
        last_error_code: 'UNAVAILABLE',
      });
      const tokScheduledHash = await hashDeviceTokenSha256(tokScheduled);
      attemptRows.set(`${scheduledCapId}:${tokScheduledHash}`, {
        notification_id: scheduledCapId,
        device_token_hash: tokScheduledHash,
        status: 'retryable_failed',
        attempt_count: 8,
        last_attempt_at: '2026-12-19T13:05:00.000Z',
        lease_expires_at: null,
        lease_token: null,
        sent_at: null,
        last_error_code: 'UNAVAILABLE',
      });

      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens(uid) {
          assert.equal(uid, ownerId);
          return { ok: true, tokens: [tokSent, tokExpired] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: oauthSecret, expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        return new Response(JSON.stringify({ name: 'msg-recovered-once' }), { status: 200 });
      };

      // Scheduled sweep (includeExhausted: false) MUST NOT recover any of them
      const scheduledSweep = await dispatchPendingFcmRetries(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          retryStore,
          maxAttempts: 8,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:10:00.000Z'),
        },
        { includeExhausted: false }
      );
      assert.equal(scheduledSweep.scanned, 0);
      assert.equal(scheduledSweep.exhaustedNotifications, 3);
      assert.equal(sends[tokExpired] ?? 0, 0);
      assert.equal(sends[tokScheduled] ?? 0, 0);
      assert.equal(sends[tokSent] ?? 0, 0);

      // Direct scheduled claim on scheduledCapId transitions it to 'exhausted' without sending
      const scheduledDirect = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: [tokScheduled] };
            },
            async disableToken() {
              return true;
            },
          },
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxAttempts: 8,
          allowExhaustedRetry: false,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:10:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: scheduledCapId }
      );
      assert.equal(scheduledDirect.skippedReason, 'notification_exhausted');
      assert.equal(dispatchRows.get(scheduledCapId)?.status, 'exhausted');
      assert.equal(sends[tokScheduled] ?? 0, 0);

      // Active (unexpired) processing at attempt 8 stays protected even with allowExhaustedRetry=true
      const activeDirect = await dispatchFcmForOwnerNotification(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: [tokActive] };
            },
            async disableToken() {
              return true;
            },
          },
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxAttempts: 8,
          allowExhaustedRetry: true,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:10:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: activeProcId }
      );
      assert.equal(activeDirect.skippedReason, 'notification_in_flight');
      assert.equal(getFcmDispatchHttpStatus(activeDirect), 503);
      assert.equal(sends[tokActive] ?? 0, 0);

      // SINGLE manual run (includeExhausted: true) reclaims expiredProcId directly from expired 'processing'
      // without requiring a first run to mark it 'exhausted', and skips already-'sent' tokSent!
      const singleManual = await dispatchPendingFcmRetries(
        {
          store: {
            async listEnabledAndroidTokens() {
              return { ok: true, tokens: [tokSent, tokExpired] };
            },
            async disableToken() {
              return true;
            },
          },
          notificationDispatchStore: dispatchStore,
          attemptStore,
          retryStore: createFullRetryStore({
            enabledSinceIso,
            ownerNotifications: new Map([[expiredProcId, ownerNotifications.get(expiredProcId)!]]),
            dispatchRows: new Map([[expiredProcId, dispatchRows.get(expiredProcId)!]]),
            attemptRows: new Map(
              Array.from(attemptRows.entries()).filter(
                ([, row]) => row.notification_id === expiredProcId
              )
            ),
          }),
          maxAttempts: 8,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T13:10:00.000Z'),
        },
        { includeExhausted: true }
      );
      assert.equal(singleManual.scanned, 1);
      assert.equal(singleManual.succeeded, 1);
      assert.equal(singleManual.httpStatus, 200);
      assert.equal(dispatchRows.get(expiredProcId)?.status, 'completed');
      assert.equal(dispatchRows.get(expiredProcId)?.attempt_count, 9);
      assert.equal(sends[tokSent] ?? 0, 0, 'sent device must never be resent');
      assert.equal(sends[tokExpired], 1, 'expired processing device at attempt 8 recovered in ONE run');
    }

    // 3. & 4. 12 devices processed across 3 runs (maxDevicesPerRun = 5)
    //    Untouched devices are NOT pre-claimed, 0 lost, 'sent' and 'permanent_failed' never resent.
    {
      const batchNotifId = '99999999-aaaa-4aaa-8aaa-111111111111';
      const tokens12 = Array.from({ length: 12 }, (_, idx) => `tok-batch12-dev-${idx + 1}`);
      allTokens.push(...tokens12);
      const permFailToken = tokens12[2]; // device 3 permanent failure

      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [batchNotifId, { ownerUserId: ownerId, notificationId: batchNotifId, createdAt: '2026-12-19T14:00:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      const sends: Record<string, number> = {};
      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: tokens12 };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: oauthSecret, expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        sends[tok] = (sends[tok] ?? 0) + 1;
        if (tok === permFailToken) {
          return new Response(
            JSON.stringify({
              error: {
                code: 404,
                status: 'NOT_FOUND',
                details: [{ errorCode: 'UNREGISTERED' }],
              },
            }),
            { status: 404 }
          );
        }
        return new Response(JSON.stringify({ name: `msg-${tok}` }), { status: 200 });
      };

      // Run 1: attempts devices 1..5, leaves 6..12 untouched (NOT pre-claimed!)
      const run1 = await dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T14:00:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: batchNotifId }
      );
      assert.equal(getFcmDispatchHttpStatus(run1), 503);
      assert.equal(run1.attempted, 5);
      assert.equal(run1.sent, 4);
      assert.equal(run1.permanentFailed, 1);
      assert.equal(run1.deferredDevices, 7);
      assert.equal(attemptRows.size, 5, 'devices 6..12 must NOT be pre-claimed');
      assert.equal(dispatchRows.get(batchNotifId)?.status, 'retryable_failed');
      assert.equal(dispatchRows.get(batchNotifId)?.last_error_code, 'BATCH_BUDGET_REACHED');

      // Run 2: skips 1..5, attempts 6..10, leaves 11..12 untouched
      const run2 = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T14:05:00.000Z'),
      });
      assert.equal(run2.httpStatus, 503);
      assert.equal(run2.retryable, 1);
      assert.equal(run2.deferredNotifications, 0);
      assert.equal(dispatchRows.get(batchNotifId)?.last_error_code, 'BATCH_BUDGET_REACHED');
      assert.equal(attemptRows.size, 10, 'devices 11..12 must NOT be pre-claimed');

      // Run 3: skips 1..10, sends 11..12, marks notification 'completed'
      const run3 = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T14:10:00.000Z'),
      });
      assert.equal(run3.httpStatus, 200);
      assert.equal(run3.succeeded, 1);
      assert.equal(run3.deferredNotifications, 0);
      assert.equal(dispatchRows.get(batchNotifId)?.status, 'completed');
      for (const tok of tokens12) {
        assert.equal(sends[tok], 1, `token ${tok} must be sent exactly once`);
      }
    }

    // 5. Concurrent Webhook + Workflow on same notification -> strictly 1 run & 1 send
    {
      const concId = 'aaaaaaaa-bbbb-4bbb-8bbb-111111111111';
      const tokConc = 'tok-concurrent-surgical';
      allTokens.push(tokConc);

      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [concId, { ownerUserId: ownerId, notificationId: concId, createdAt: '2026-12-19T15:00:00.000Z' }],
      ]);
      const retryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows,
        attemptRows,
      });

      let sendCount = 0;
      let releaseSend!: () => void;
      const sendGate = new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
      let notifyStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });

      const deviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: [tokConc] };
        },
        async disableToken() {
          return true;
        },
      };
      const fakeFetch: typeof fetch = async (input) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: oauthSecret, expires_in: 3600 }),
            { status: 200 }
          );
        }
        sendCount += 1;
        notifyStarted();
        await sendGate;
        return new Response(JSON.stringify({ name: 'msg-conc-once' }), { status: 200 });
      };

      const webhookPromise = dispatchFcmForOwnerNotification(
        {
          store: deviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
          maxExecutionMs: DEFAULT_FCM_DISPATCH_BUDGET_MS,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: fakeFetch,
          now: () => new Date('2026-12-19T15:00:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: concId }
      );
      await started;

      const workflowResult = await dispatchPendingFcmRetries({
        store: deviceStore,
        notificationDispatchStore: dispatchStore,
        attemptStore,
        retryStore,
        maxDevicesPerRun: DEFAULT_FCM_MAX_DEVICES_PER_RUN,
        maxExecutionMs: DEFAULT_FCM_RETRY_BUDGET_MS,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: fakeFetch,
        now: () => new Date('2026-12-19T15:00:06.000Z'),
      });
      assert.equal(workflowResult.scanned, 0);
      assert.equal(sendCount, 1);

      releaseSend();
      const webhookResult = await webhookPromise;
      assert.equal(getFcmDispatchHttpStatus(webhookResult), 200);
      assert.equal(dispatchRows.get(concId)?.status, 'completed');
      assert.equal(sendCount, 1);
    }

    // 6. Execution budget exhaustion (both pre-claim and post-OAuth/pre-send, plus batch-level)
    //    never loses notifications and recovers cleanly in next run.
    {
      const budgetId = 'bbbbbbbb-cccc-4ccc-8ccc-111111111111';
      const batchBudgetId1 = 'bbbbbbbb-cccc-4ccc-8ccc-222222222222';
      const batchBudgetId2 = 'bbbbbbbb-cccc-4ccc-8ccc-333333333333';
      const tokBudA = 'tok-budget-a';
      const tokBudB = 'tok-budget-b';
      const tokBatch1 = 'tok-batch-bud-1';
      const tokBatch2 = 'tok-batch-bud-2';
      allTokens.push(tokBudA, tokBudB, tokBatch1, tokBatch2);

      // 6a. Post-OAuth budget expiry releases just-claimed device cleanly without sending
      const { store: dispatchStore, rows: dispatchRows } =
        createInMemoryNotificationDispatchStore();
      const { store: attemptStore, rows: attemptRows } = createInMemoryAttemptStore();
      let clockMs = 0;
      let sendCount = 0;
      clearFcmAccessTokenCacheForTests();
      const postOauthFetch: typeof fetch = async (input) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          // Simulate slow OAuth fetch consuming entire execution budget
          clockMs = 1500;
          return new Response(
            JSON.stringify({ access_token: oauthSecret, expires_in: 3600 }),
            { status: 200 }
          );
        }
        sendCount += 1;
        return new Response(JSON.stringify({ name: 'msg-bud-ok' }), { status: 200 });
      };
      const budDeviceStore: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: [tokBudA, tokBudB] };
        },
        async disableToken() {
          return true;
        },
      };

      const budgetHit = await dispatchFcmForOwnerNotification(
        {
          store: budDeviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxExecutionMs: 1200,
          monotonicNowMs: () => clockMs,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: postOauthFetch,
          now: () => new Date('2026-12-19T16:00:05.000Z'),
        },
        { ownerUserId: ownerId, notificationId: budgetId }
      );
      assert.equal(getFcmDispatchHttpStatus(budgetHit), 503);
      assert.equal(budgetHit.budgetExhausted, true);
      assert.equal(budgetHit.deferredDevices, 2);
      assert.equal(sendCount, 0, 'must NOT start FCM POST after budget expired during OAuth');
      const tokBudAHash = await hashDeviceTokenSha256(tokBudA);
      const tokBudBHash = await hashDeviceTokenSha256(tokBudB);
      assert.equal(
        attemptRows.get(`${budgetId}:${tokBudAHash}`)?.status,
        'retryable_failed'
      );
      assert.equal(
        attemptRows.get(`${budgetId}:${tokBudAHash}`)?.last_error_code,
        'BATCH_BUDGET_REACHED'
      );
      assert.equal(
        attemptRows.has(`${budgetId}:${tokBudBHash}`),
        false,
        'untouched device must remain unclaimed'
      );
      assert.equal(dispatchRows.get(budgetId)?.status, 'retryable_failed');
      assert.equal(dispatchRows.get(budgetId)?.last_error_code, 'BATCH_BUDGET_REACHED');

      // Recovery run sends both devices and completes
      clockMs = 0;
      const recovered = await dispatchFcmForOwnerNotification(
        {
          store: budDeviceStore,
          notificationDispatchStore: dispatchStore,
          attemptStore,
          maxExecutionMs: DEFAULT_FCM_DISPATCH_BUDGET_MS,
          monotonicNowMs: () => clockMs,
          getServiceAccountJson: () => serviceAccountJson,
          fetchImpl: postOauthFetch,
          now: () => new Date('2026-12-19T16:05:00.000Z'),
        },
        { ownerUserId: ownerId, notificationId: budgetId }
      );
      assert.equal(getFcmDispatchHttpStatus(recovered), 200);
      assert.equal(recovered.sent, 2);
      assert.equal(recovered.deferredDevices, 0);
      assert.equal(dispatchRows.get(budgetId)?.status, 'completed');

      // 6b. Batch-level budget exhaustion defers untouched notifications and recovers cleanly
      const batchStore = createInMemoryNotificationDispatchStore();
      const batchAttempts = createInMemoryAttemptStore();
      const ownerNotifications = new Map([
        [batchBudgetId1, { ownerUserId: ownerId, notificationId: batchBudgetId1, createdAt: '2026-12-19T16:10:00.000Z' }],
        [batchBudgetId2, { ownerUserId: ownerId, notificationId: batchBudgetId2, createdAt: '2026-12-19T16:10:01.000Z' }],
      ]);
      const batchRetryStore = createFullRetryStore({
        enabledSinceIso,
        ownerNotifications,
        dispatchRows: batchStore.rows,
        attemptRows: batchAttempts.rows,
      });

      let batchClock = 0;
      const batchSends: string[] = [];
      const batchFetch: typeof fetch = async (input, init) => {
        if (String(input) === 'https://oauth2.googleapis.com/token') {
          return new Response(
            JSON.stringify({ access_token: oauthSecret, expires_in: 3600 }),
            { status: 200 }
          );
        }
        const tok = (JSON.parse(String(init?.body ?? '{}')) as { message: { token: string } })
          .message.token;
        batchSends.push(tok);
        batchClock += 1500; // exceed 1200ms batch budget after first notification
        return new Response(JSON.stringify({ name: 'msg-batch' }), { status: 200 });
      };
      const twoNotifDevices: PushDevicesAdminStore = {
        async listEnabledAndroidTokens() {
          return { ok: true, tokens: [tokBatch1] };
        },
        async disableToken() {
          return true;
        },
      };

      const partialSweep = await dispatchPendingFcmRetries({
        store: twoNotifDevices,
        notificationDispatchStore: batchStore.store,
        attemptStore: batchAttempts.store,
        retryStore: batchRetryStore,
        maxExecutionMs: 1200,
        monotonicNowMs: () => batchClock,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: batchFetch,
        now: () => new Date('2026-12-19T16:10:05.000Z'),
      });
      assert.equal(partialSweep.httpStatus, 503);
      assert.equal(partialSweep.succeeded, 1);
      assert.equal(partialSweep.deferredNotifications, 1);
      assert.equal(partialSweep.budgetExhausted, true);
      assert.equal(batchStore.rows.get(batchBudgetId1)?.status, 'completed');
      assert.equal(batchStore.rows.has(batchBudgetId2), false, 'deferred notification untouched');

      const finishSweep = await dispatchPendingFcmRetries({
        store: twoNotifDevices,
        notificationDispatchStore: batchStore.store,
        attemptStore: batchAttempts.store,
        retryStore: batchRetryStore,
        maxExecutionMs: DEFAULT_FCM_RETRY_BUDGET_MS,
        monotonicNowMs: () => 0,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: batchFetch,
        now: () => new Date('2026-12-19T16:15:00.000Z'),
      });
      assert.equal(finishSweep.httpStatus, 200);
      assert.equal(finishSweep.succeeded, 1);
      assert.equal(finishSweep.deferredNotifications, 0);
      assert.equal(batchStore.rows.get(batchBudgetId2)?.status, 'completed');
      assert.equal(batchSends.length, 2);

      // 7. Zero leakage of FCM tokens, OAuth tokens, or private keys in summaries/rows/logs
      const serialized = JSON.stringify({
        budgetHit,
        recovered,
        partialSweep,
        finishSweep,
        dispatchRows: Array.from(dispatchRows.values()),
        attemptRows: Array.from(attemptRows.values()),
        batchDispatchRows: Array.from(batchStore.rows.values()),
        batchAttemptRows: Array.from(batchAttempts.rows.values()),
      });
      const allLogs = loggedLines.join('\n');
      for (const secret of [...allTokens, oauthSecret, privateKey.slice(0, 40)]) {
        assert.equal(serialized.includes(secret), false);
        assert.equal(allLogs.includes(secret), false);
      }
    }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
    clearFcmAccessTokenCacheForTests();
  }
});


