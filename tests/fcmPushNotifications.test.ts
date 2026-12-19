import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildSafeFcmMessagePayload,
  classifyFcmSendError,
  clearFcmAccessTokenCacheForTests,
  constantTimeEqual,
  disablePushDevicesForDeletedUser,
  dispatchFcmForOwnerNotification,
  getFcmDispatchHttpStatus,
  isInvalidFcmTokenError,
  type FcmDeliveryTracker,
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

test('FCM retry & classification: partial success returns 503, retries skip already-succeeded devices, and permanent/config errors are distinct', async () => {
  clearFcmAccessTokenCacheForTests();
  const { json: serviceAccountJson } = createFakeTestServiceAccountJson();
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const notificationId = '44444444-4444-4444-8444-444444444444';

  // Error classifier unit checks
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
      error: {
        status: 'NOT_FOUND',
        details: [{ errorCode: 'UNREGISTERED' }],
      },
    }),
    'permanent_token_invalid'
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

  const succeededKeys = new Set<string>();
  const tracker: FcmDeliveryTracker = {
    async hasSucceeded(nId, token) {
      return succeededKeys.has(`${nId}:${token}`);
    },
    async markSucceeded(nId, token) {
      succeededKeys.add(`${nId}:${token}`);
    },
  };

  const disabledTokens: string[] = [];
  const store: PushDevicesAdminStore = {
    async listEnabledAndroidTokens() {
      return { ok: true, tokens: ['tok-a', 'tok-b'] };
    },
    async disableToken(_uid, token) {
      disabledTokens.push(token);
      return true;
    },
  };

  let attempt = 0;
  const sendsPerToken: Record<string, number> = { 'tok-a': 0, 'tok-b': 0 };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(
        JSON.stringify({ access_token: 'fake-access', expires_in: 3600 }),
        { status: 200 }
      );
    }
    const parsed = JSON.parse(String(init?.body ?? '{}')) as {
      message: { token: string };
    };
    sendsPerToken[parsed.message.token] = (sendsPerToken[parsed.message.token] ?? 0) + 1;

    if (parsed.message.token === 'tok-a') {
      return new Response(JSON.stringify({ name: 'msg-a' }), { status: 200 });
    }
    if (attempt === 1) {
      return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), {
        status: 503,
      });
    }
    return new Response(JSON.stringify({ name: 'msg-b' }), { status: 200 });
  };

  try {
    // Attempt 1: tok-a succeeds, tok-b fails transiently -> MUST NOT return HTTP 200
    attempt = 1;
    const first = await dispatchFcmForOwnerNotification(
      {
        store,
        getServiceAccountJson: () => serviceAccountJson,
        deliveryTracker: tracker,
        fetchImpl: fakeFetch,
      },
      { ownerUserId: ownerId, notificationId }
    );

    assert.equal(first.outcome, 'partial_retryable');
    assert.equal(getFcmDispatchHttpStatus(first), 503);
    assert.equal(first.sent, 1);
    assert.equal(first.retryableFailed, 1);
    assert.equal(first.permanentFailed, 0);
    assert.deepEqual(disabledTokens, []);

    // Attempt 2 (retry): tok-a MUST be skipped, only tok-b is sent
    attempt = 2;
    const second = await dispatchFcmForOwnerNotification(
      {
        store,
        getServiceAccountJson: () => serviceAccountJson,
        deliveryTracker: tracker,
        fetchImpl: fakeFetch,
      },
      { ownerUserId: ownerId, notificationId }
    );

    assert.equal(second.outcome, 'sent');
    assert.equal(getFcmDispatchHttpStatus(second), 200);
    assert.equal(second.skippedAlreadySent, 1);
    assert.equal(second.attempted, 1);
    assert.equal(second.sent, 1);
    assert.equal(sendsPerToken['tok-a'], 1, 'already-succeeded device must never get duplicate send');
    assert.equal(sendsPerToken['tok-b'], 2, 'failed device should be retried once');

    // Permanent-only failure -> HTTP 200 (no retry storm)
    const permOnlyStore: PushDevicesAdminStore = {
      async listEnabledAndroidTokens() {
        return { ok: true, tokens: ['tok-gone'] };
      },
      async disableToken() {
        return true;
      },
    };
    const permSummary = await dispatchFcmForOwnerNotification(
      {
        store: permOnlyStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: async (input) => {
          if (String(input) === 'https://oauth2.googleapis.com/token') {
            return new Response(
              JSON.stringify({ access_token: 'fake-access', expires_in: 3600 }),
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
      { ownerUserId: ownerId }
    );
    assert.equal(permSummary.outcome, 'permanent_failure');
    assert.equal(getFcmDispatchHttpStatus(permSummary), 200);
    assert.equal(permSummary.disabledCount, 1);

    // Config-only failure (SENDER_ID_MISMATCH) -> HTTP 500, NOT 200, NOT disabled
    const cfgSummary = await dispatchFcmForOwnerNotification(
      {
        store: permOnlyStore,
        getServiceAccountJson: () => serviceAccountJson,
        fetchImpl: async (input) => {
          if (String(input) === 'https://oauth2.googleapis.com/token') {
            return new Response(
              JSON.stringify({ access_token: 'fake-access', expires_in: 3600 }),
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
      { ownerUserId: ownerId }
    );
    assert.equal(cfgSummary.outcome, 'config_error');
    assert.equal(getFcmDispatchHttpStatus(cfgSummary), 500);
    assert.equal(cfgSummary.disabledCount, 0);

    // OAuth / device lookup failures -> retryable HTTP 503
    const lookupFailSummary = await dispatchFcmForOwnerNotification(
      {
        store: {
          async listEnabledAndroidTokens() {
            return { ok: false };
          },
          async disableToken() {
            return false;
          },
        },
        getServiceAccountJson: () => serviceAccountJson,
      },
      { ownerUserId: ownerId }
    );
    assert.equal(lookupFailSummary.outcome, 'retryable_failure');
    assert.equal(getFcmDispatchHttpStatus(lookupFailSummary), 503);
  } finally {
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

