import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRealtimePayloadToNotificationList,
  subscribeToOwnerNotificationsRealtime,
  type OwnerNotificationRealtimePayload,
  type RealtimeChannelLike,
  type RealtimeClientLike,
  type RealtimeConnectionStatus,
} from '../src/hooks/useNotifications';
import {
  executeCompleteCarCardActivation,
  executeFetchCardNotificationPreferences,
  executeSaveCardNotificationPreferences,
  mapRpcRowToQrCard,
  type CardNotificationPreferencesClientLike,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';
import {
  dedupeAndSortNotifications,
  executeFetchOwnerNotifications,
  type NotificationsClientLike,
} from '../src/services/notifications/notificationsService';
import type { OwnerNotification } from '../src/types/service.types';

test('Phase 3.1: mapRpcRowToQrCard reads preference fields instead of hardcoding notifyOnScan=false', () => {
  const withFlatPrefs = mapRpcRowToQrCard({
    card_id: 'card-1',
    serial_number: 'CAR-001',
    status: 'active',
    service_id: 'svc-car',
    service_code: 'car',
    notify_on_visitor_alert: false,
    notify_on_qr_scan: true,
    owner_user_id: 'user-a',
  });
  assert.ok(withFlatPrefs);
  assert.equal(withFlatPrefs.settings.notifyOnScan, true);
  assert.equal(withFlatPrefs.settings.notifyOnVisitorAlert, false);
  assert.equal(withFlatPrefs.settings.preferencesSyncedFromDb, true);
  assert.equal(withFlatPrefs.notificationPreferences?.notifyOnVisitorAlert, false);
  assert.equal(withFlatPrefs.notificationPreferences?.notifyOnQrScan, true);
  assert.equal(withFlatPrefs.notificationPreferences?.hasSavedRecord, true);

  const withNestedPrefs = mapRpcRowToQrCard({
    card_id: 'card-2',
    serial_number: 'CAR-002',
    status: 'active',
    service_id: 'svc-car',
    service_code: 'car',
    notification_preferences: {
      owner_user_id: 'user-a',
      notify_on_visitor_alert: true,
      notify_on_qr_scan: true,
    },
  });
  assert.ok(withNestedPrefs);
  assert.equal(withNestedPrefs.settings.notifyOnScan, true);
  assert.equal(withNestedPrefs.settings.notifyOnVisitorAlert, true);
  assert.equal(withNestedPrefs.notificationPreferences?.hasSavedRecord, true);
});

test('Phase 3.2: executeFetchCardNotificationPreferences returns DB values or safe defaults when row missing', async () => {
  let eqArgs: [string, string] | null = null;
  let inArgs: [string, string[]] | null = null;

  const client: CardNotificationPreferencesClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: (table) => {
      assert.equal(table, 'qr_card_notification_preferences');
      return {
        select: () => ({
          eq: (col, val) => {
            eqArgs = [col, val];
            return {
              in: async (inCol, inVals) => {
                inArgs = [inCol, inVals];
                return {
                  data: [
                    {
                      id: 'pref-1',
                      card_id: 'card-saved',
                      owner_user_id: 'user-1',
                      notify_on_visitor_alert: false,
                      notify_on_qr_scan: true,
                      created_at: '2026-12-18T01:00:00.000Z',
                      updated_at: '2026-12-18T02:00:00.000Z',
                    },
                  ],
                  error: null,
                };
              },
            };
          },
        }),
        upsert: () => {
          throw new Error('upsert not expected during fetch');
        },
      };
    },
  };

  const res = await executeFetchCardNotificationPreferences(client, [
    'card-saved',
    'card-missing-row',
  ]);

  assert.equal(res.ok, true);
  assert.deepEqual(eqArgs, ['owner_user_id', 'user-1']);
  assert.deepEqual(inArgs, ['card_id', ['card-saved', 'card-missing-row']]);

  assert.equal(res.data?.['card-saved'].notifyOnVisitorAlert, false);
  assert.equal(res.data?.['card-saved'].notifyOnQrScan, true);
  assert.equal(res.data?.['card-saved'].hasSavedRecord, true);

  assert.equal(res.data?.['card-missing-row'].notifyOnVisitorAlert, true);
  assert.equal(res.data?.['card-missing-row'].notifyOnQrScan, false);
  assert.equal(res.data?.['card-missing-row'].hasSavedRecord, false);
});

test('Phase 3.3: Post-activation preference save does not alter complete_card_activation_car params and reports errors cleanly', async () => {
  let activationParams: Record<string, unknown> | undefined;
  let activationCallCount = 0;

  const rpcClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      if (fn === 'complete_card_activation_car') {
        activationCallCount += 1;
        activationParams = params;
        return {
          data: {
            ok: true,
            card_id: 'card-new-1',
            serial_number: 'CAR-1001',
            status: 'active',
            service_id: 'svc-car',
            service_code: 'car',
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  const activationRes = await executeCompleteCarCardActivation(
    rpcClient,
    'card-new-1',
    'res-new-1',
    {
      vehicleLabel: 'لكزس ES',
      vehicleColor: 'أسود',
      plateHint: '5511',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: true,
      showPlateHint: true,
      showPhone: false,
    },
    async () => ({ ok: true, data: [], message: 'ok' })
  );

  assert.equal(activationRes.ok, true);
  assert.equal(activationCallCount, 1);
  assert.deepEqual(Object.keys(activationParams ?? {}).sort(), [
    'p_card_id',
    'p_plate_hint',
    'p_reservation_id',
    'p_show_owner_name',
    'p_show_phone',
    'p_show_plate_hint',
    'p_show_vehicle_color',
    'p_show_vehicle_label',
    'p_vehicle_color',
    'p_vehicle_label',
  ]);

  // Simulate post-activation preference save failure (activation already succeeded & does not re-run)
  const failingPrefsClient: CardNotificationPreferencesClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: () => ({
      select: () => {
        throw new Error('not expected');
      },
      upsert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { code: '08006', message: 'Failed to fetch' },
          }),
        }),
      }),
    }),
  };

  const failedPrefSave = await executeSaveCardNotificationPreferences(
    failingPrefsClient,
    activationRes.data!.id,
    { notifyOnVisitorAlert: true, notifyOnQrScan: false },
    async () => ({ ok: true, data: true, message: 'ok' })
  );

  assert.equal(failedPrefSave.ok, false);
  assert.equal(failedPrefSave.errorCode, 'NETWORK_ERROR');
  assert.equal(activationCallCount, 1);
});

test('Phase 3.4: Updating one card preferences does not affect another card (isolated per card_id)', async () => {
  const dbStore = new Map<
    string,
    {
      card_id: string;
      owner_user_id: string;
      notify_on_visitor_alert: boolean;
      notify_on_qr_scan: boolean;
      updated_at: string;
    }
  >([
    [
      'card-A',
      {
        card_id: 'card-A',
        owner_user_id: 'user-1',
        notify_on_visitor_alert: true,
        notify_on_qr_scan: false,
        updated_at: '2026-12-18T00:00:00.000Z',
      },
    ],
    [
      'card-B',
      {
        card_id: 'card-B',
        owner_user_id: 'user-1',
        notify_on_visitor_alert: true,
        notify_on_qr_scan: false,
        updated_at: '2026-12-18T00:00:00.000Z',
      },
    ],
  ]);

  let upsertConflictOption: string | undefined;

  const client: CardNotificationPreferencesClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: (_col, ownerId) => ({
          in: async (_inCol, cardIds) => ({
            data: cardIds
              .map((id) => dbStore.get(id))
              .filter((r) => r && r.owner_user_id === ownerId),
            error: null,
          }),
        }),
      }),
      upsert: (values, options) => {
        upsertConflictOption = options?.onConflict;
        const cid = String(values.card_id);
        const record = {
          card_id: cid,
          owner_user_id: String(values.owner_user_id),
          notify_on_visitor_alert: Boolean(values.notify_on_visitor_alert),
          notify_on_qr_scan: Boolean(values.notify_on_qr_scan),
          updated_at: String(values.updated_at),
        };
        dbStore.set(cid, record);
        return {
          select: () => ({
            single: async () => ({ data: record, error: null }),
          }),
        };
      },
    }),
  };

  const saveRes = await executeSaveCardNotificationPreferences(
    client,
    'card-A',
    { notifyOnVisitorAlert: false, notifyOnQrScan: true },
    async (cardId) => ({ ok: true, data: cardId === 'card-A', message: 'ok' })
  );

  assert.equal(saveRes.ok, true);
  assert.equal(upsertConflictOption, 'card_id');

  const fetchBoth = await executeFetchCardNotificationPreferences(client, [
    'card-A',
    'card-B',
  ]);
  assert.equal(fetchBoth.ok, true);
  assert.equal(fetchBoth.data?.['card-A'].notifyOnVisitorAlert, false);
  assert.equal(fetchBoth.data?.['card-A'].notifyOnQrScan, true);
  assert.equal(fetchBoth.data?.['card-B'].notifyOnVisitorAlert, true);
  assert.equal(fetchBoth.data?.['card-B'].notifyOnQrScan, false);
});

test('Phase 3.5: Rejects reading or modifying card notification preferences belonging to another user', async () => {
  let upsertCalled = false;

  const client: CardNotificationPreferencesClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-A' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async () => ({
            data: [
              {
                card_id: 'foreign-card',
                owner_user_id: 'user-B',
                notify_on_visitor_alert: true,
                notify_on_qr_scan: true,
              },
            ],
            error: null,
          }),
        }),
      }),
      upsert: () => {
        upsertCalled = true;
        return {
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: '42501', message: 'row-level security policy violated' },
            }),
          }),
        };
      },
    }),
  };

  const foreignRead = await executeFetchCardNotificationPreferences(client, [
    'foreign-card',
  ]);
  assert.equal(foreignRead.ok, false);
  assert.equal(foreignRead.errorCode, 'RPC_ACCESS_DENIED');

  const foreignWriteBlockedByOwnership = await executeSaveCardNotificationPreferences(
    client,
    'foreign-card',
    { notifyOnVisitorAlert: false, notifyOnQrScan: false },
    async () => ({ ok: true, data: false, message: 'not owner' })
  );
  assert.equal(foreignWriteBlockedByOwnership.ok, false);
  assert.equal(foreignWriteBlockedByOwnership.errorCode, 'RPC_ACCESS_DENIED');
  assert.equal(upsertCalled, false);

  const foreignWriteBlockedByRls = await executeSaveCardNotificationPreferences(
    client,
    'foreign-card',
    { notifyOnVisitorAlert: false, notifyOnQrScan: false }
  );
  assert.equal(foreignWriteBlockedByRls.ok, false);
  assert.equal(foreignWriteBlockedByRls.errorCode, 'RPC_ACCESS_DENIED');
});

test('Phase 3.6 & 3.7: Scoped Realtime subscribes ONLY to owner_notifications with owner_user_id filter and cleans up cleanly', () => {
  const subscribedConfigs: Array<{
    channelName: string;
    event: string;
    schema: string;
    table: string;
    filter: string;
  }> = [];
  const removedChannels: RealtimeChannelLike[] = [];
  const statuses: RealtimeConnectionStatus[] = [];
  let capturedOnChange:
    | ((payload: OwnerNotificationRealtimePayload) => void)
    | undefined;
  let capturedOnStatus: ((status: string) => void) | undefined;

  const mockClient: RealtimeClientLike = {
    channel: (name) => {
      let currentTable = '';
      let currentFilter = '';
      let currentSchema = '';
      let currentEvent = '';

      const channelObj: RealtimeChannelLike = {
        on: (_type, cfg, cb) => {
          currentEvent = cfg.event;
          currentSchema = cfg.schema;
          currentTable = cfg.table;
          currentFilter = cfg.filter;
          capturedOnChange = cb;
          return channelObj;
        },
        subscribe: (cb) => {
          subscribedConfigs.push({
            channelName: name,
            event: currentEvent,
            schema: currentSchema,
            table: currentTable,
            filter: currentFilter,
          });
          capturedOnStatus = cb;
          return channelObj;
        },
      };
      return channelObj;
    },
    removeChannel: (ch) => {
      removedChannels.push(ch);
    },
  };

  let receivedEvents = 0;
  const cleanup = subscribeToOwnerNotificationsRealtime(mockClient, 'user-uuid-42', {
    onChange: () => {
      receivedEvents += 1;
    },
    onStatusChange: (status) => statuses.push(status),
  });

  assert.equal(subscribedConfigs.length, 1);
  assert.deepEqual(subscribedConfigs[0], {
    channelName: 'owner_notifications_user-uuid-42',
    event: '*',
    schema: 'public',
    table: 'owner_notifications',
    filter: 'owner_user_id=eq.user-uuid-42',
  });

  capturedOnStatus?.('SUBSCRIBED');
  assert.equal(statuses.at(-1), 'subscribed');

  capturedOnChange?.({ eventType: 'INSERT', new: { id: 'n1' } });
  assert.equal(receivedEvents, 1);

  // Cleanup removes channel once and ignores late events / repeated cleanups
  cleanup();
  cleanup();
  assert.equal(removedChannels.length, 1);
  capturedOnChange?.({ eventType: 'INSERT', new: { id: 'n2' } });
  assert.equal(receivedEvents, 1);
});

test('Phase 3.8: Realtime INSERT/UPDATE/DELETE deduplicate notifications, preserve descending created_at sort, and ignore foreign rows', () => {
  const initial: OwnerNotification[] = [
    {
      id: 'n-old',
      type: 'visitor_alert',
      title: 'تنبيه قديم',
      body: 'تفاصيل قديمة',
      isRead: false,
      createdAt: '2026-12-18T01:00:00.000Z',
    },
  ];

  // INSERT newer notification
  const afterInsert = applyRealtimePayloadToNotificationList(
    initial,
    {
      eventType: 'INSERT',
      new: {
        id: 'n-new',
        owner_user_id: 'user-1',
        notification_type: 'scan_alert',
        title: 'مسح جديد',
        body: 'تم مسح كارتك',
        is_read: false,
        created_at: '2026-12-18T03:00:00.000Z',
      },
    },
    'user-1'
  );
  assert.deepEqual(
    afterInsert.map((n) => n.id),
    ['n-new', 'n-old']
  );

  // Foreign user payload must be ignored
  const afterForeign = applyRealtimePayloadToNotificationList(
    afterInsert,
    {
      eventType: 'INSERT',
      new: {
        id: 'n-foreign',
        owner_user_id: 'user-2',
        title: 'إشعار مستخدم آخر',
        created_at: '2026-12-18T04:00:00.000Z',
      },
    },
    'user-1'
  );
  assert.equal(afterForeign.length, 2);

  // UPDATE existing row does not duplicate and updates read state
  const afterUpdate = applyRealtimePayloadToNotificationList(
    afterForeign,
    {
      eventType: 'UPDATE',
      new: {
        id: 'n-new',
        owner_user_id: 'user-1',
        notification_type: 'scan_alert',
        title: 'مسح جديد',
        body: 'تم مسح كارتك',
        is_read: true,
        read_at: '2026-12-18T03:05:00.000Z',
        created_at: '2026-12-18T03:00:00.000Z',
      },
    },
    'user-1'
  );
  assert.equal(afterUpdate.length, 2);
  assert.equal(afterUpdate[0].isRead, true);

  // DELETE removes item cleanly
  const afterDelete = applyRealtimePayloadToNotificationList(
    afterUpdate,
    { eventType: 'DELETE', old: { id: 'n-old' } },
    'user-1'
  );
  assert.deepEqual(
    afterDelete.map((n) => n.id),
    ['n-new']
  );

  // Deduplication helper preserves newest-first order
  const deduped = dedupeAndSortNotifications([
    {
      id: 'dup-1',
      type: 'system',
      title: 'أول',
      body: '',
      isRead: false,
      createdAt: '2026-12-18T01:00:00.000Z',
    },
    {
      id: 'latest-1',
      type: 'system',
      title: 'الأحدث',
      body: '',
      isRead: false,
      createdAt: '2026-12-18T05:00:00.000Z',
    },
    {
      id: 'dup-1',
      type: 'system',
      title: 'أول محدث',
      body: '',
      isRead: true,
      createdAt: '2026-12-18T01:00:00.000Z',
    },
  ]);
  assert.deepEqual(
    deduped.map((n) => n.id),
    ['latest-1', 'dup-1']
  );
  assert.equal(deduped[1].isRead, true);
});

test('Phase 3.9: Initial/fallback fetch still loads deduplicated sorted notifications even if Realtime fails', async () => {
  const statuses: RealtimeConnectionStatus[] = [];
  let statusTrigger: ((s: string) => void) | undefined;

  const erroringRealtimeClient: RealtimeClientLike = {
    channel: () => {
      const ch: RealtimeChannelLike = {
        on: () => ch,
        subscribe: (cb) => {
          statusTrigger = cb;
          return ch;
        },
      };
      return ch;
    },
    removeChannel: () => {},
  };

  const cleanup = subscribeToOwnerNotificationsRealtime(
    erroringRealtimeClient,
    'user-1',
    {
      onChange: () => {},
      onStatusChange: (s) => statuses.push(s),
    }
  );
  statusTrigger?.('CHANNEL_ERROR');
  assert.equal(statuses.at(-1), 'error');

  const fetchClient: NotificationsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: 'a',
                  owner_user_id: 'user-1',
                  title: 'أقدم',
                  created_at: '2026-12-18T01:00:00.000Z',
                },
                {
                  id: 'b',
                  owner_user_id: 'user-1',
                  title: 'أحدث',
                  created_at: '2026-12-18T06:00:00.000Z',
                },
                {
                  id: 'a',
                  owner_user_id: 'user-1',
                  title: 'مكرر',
                  created_at: '2026-12-18T01:00:00.000Z',
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }),
  };

  const fetchRes = await executeFetchOwnerNotifications(fetchClient);
  assert.equal(fetchRes.ok, true);
  assert.deepEqual(
    fetchRes.data?.map((n) => n.id),
    ['b', 'a']
  );
  cleanup();
});
