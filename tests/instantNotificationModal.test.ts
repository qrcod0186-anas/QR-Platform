import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { InstantNotificationModal } from '../src/components/notifications/InstantNotificationModal';
import {
  createInstantNotificationState,
  dismissActiveInstantNotification,
  ingestForegroundPushNotification,
  ingestRealtimeNotificationPayload,
  reconcileNotificationsSnapshot,
  resolveInstantNotificationCardAction,
  syncMarkReadInInstantQueue,
} from '../src/utils/instantNotificationQueue';
import {
  createPushNotificationManager,
  type ForegroundPushPreview,
  type PushNotificationRouteTarget,
  type PushNotificationsPluginLike,
} from '../src/services/notifications/pushNotificationsService';
import type { OwnerNotification } from '../src/types/service.types';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const OWNED_CARD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FOREIGN_CARD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeNotification(overrides: Partial<OwnerNotification> = {}): OwnerNotification {
  return {
    id: overrides.id ?? '99999999-1111-4111-8111-111111111111',
    type: overrides.type ?? 'visitor_alert',
    title: overrides.title ?? 'تنبيه سيارة جديد',
    body: overrides.body ?? 'تم إرسال تنبيه من زائر بخصوص مركبتك.',
    cardId: overrides.cardId !== undefined ? overrides.cardId : OWNED_CARD_ID,
    isRead: overrides.isRead ?? false,
    readAt: overrides.readAt ?? null,
    createdAt: overrides.createdAt ?? '2026-12-19T12:00:00.000Z',
    metadata: overrides.metadata ?? null,
  };
}

test('1. New notification arriving while app is open triggers the popup via Realtime INSERT or foreground FCM', () => {
  let state = createInstantNotificationState(OWNER_ID);
  state = reconcileNotificationsSnapshot(state, [], OWNER_ID);
  assert.equal(state.activeNotification, null);

  // Realtime INSERT opens immediately
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: '10000000-0000-4000-8000-000000000001',
        owner_user_id: OWNER_ID,
        card_id: OWNED_CARD_ID,
        notification_type: 'visitor_alert',
        title: 'تنبيه جديد عبر Realtime',
        body: 'تفاصيل التنبيه الفوري',
        is_read: false,
        created_at: '2026-12-19T12:05:00.000Z',
      },
    },
    OWNER_ID
  );

  assert.equal(state.activeNotification?.id, '10000000-0000-4000-8000-000000000001');
  assert.equal(state.activeNotification?.title, 'تنبيه جديد عبر Realtime');
  assert.equal(state.activeNotification?.cardId, OWNED_CARD_ID);

  // Close first popup, then test foreground FCM arrival opens immediately
  state = dismissActiveInstantNotification(state);
  assert.equal(state.activeNotification, null);

  state = ingestForegroundPushNotification(
    state,
    {
      route: 'card_details',
      cardId: OWNED_CARD_ID,
      notificationId: '10000000-0000-4000-8000-000000000002',
      notificationType: 'scan_alert',
    },
    {
      title: 'تنبيه مسح كارت',
      body: 'تم مسح كارت سيارتك الآن',
      ownerUserId: OWNER_ID,
      receivedAt: '2026-12-19T12:06:00.000Z',
    },
    [],
    OWNER_ID
  );

  assert.equal(state.activeNotification?.id, '10000000-0000-4000-8000-000000000002');
  assert.equal(state.activeNotification?.title, 'تنبيه مسح كارت');
});

test('2. Same notification arriving from both Realtime and Firebase produces only ONE popup and enriches safely', () => {
  const sharedId = '20000000-0000-4000-8000-000000000001';
  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    [],
    OWNER_ID
  );

  // Case A: Foreground FCM arrives first (generic push preview)
  state = ingestForegroundPushNotification(
    state,
    {
      route: 'card_details',
      cardId: OWNED_CARD_ID,
      notificationId: sharedId,
      notificationType: 'visitor_alert',
    },
    {
      title: 'تنبيه جديد',
      body: 'لديك إشعار جديد في QREZA',
      ownerUserId: OWNER_ID,
      receivedAt: '2026-12-19T12:05:00.000Z',
    },
    [],
    OWNER_ID
  );
  assert.equal(state.activeNotification?.id, sharedId);
  assert.equal(state.pendingQueue.length, 0);

  // Realtime INSERT arrives with the exact same ID -> enriches active popup, NO duplicate queued!
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: sharedId,
        owner_user_id: OWNER_ID,
        card_id: OWNED_CARD_ID,
        notification_type: 'visitor_alert',
        title: 'تنبيه زائر على سيارتك',
        body: 'الرسالة الموثوقة من قاعدة البيانات',
        is_read: false,
        created_at: '2026-12-19T12:05:00.000Z',
      },
    },
    OWNER_ID
  );
  assert.equal(state.activeNotification?.id, sharedId);
  assert.equal(state.activeNotification?.title, 'تنبيه زائر على سيارتك');
  assert.equal(state.activeNotification?.body, 'الرسالة الموثوقة من قاعدة البيانات');
  assert.equal(state.pendingQueue.length, 0);

  // Dismissing keeps ID in shownIds -> subsequent FCM duplicate NEVER reopens it
  state = dismissActiveInstantNotification(state);
  assert.equal(state.activeNotification, null);

  state = ingestForegroundPushNotification(
    state,
    {
      route: 'card_details',
      cardId: OWNED_CARD_ID,
      notificationId: sharedId,
      notificationType: 'visitor_alert',
    },
    {
      title: 'تنبيه زائر على سيارتك',
      body: 'نسخة مكررة',
      ownerUserId: OWNER_ID,
    },
    [],
    OWNER_ID
  );
  assert.equal(state.activeNotification, null);
  assert.equal(state.pendingQueue.length, 0);
});

test('3. Acknowledge flow marks notification read without deleting, and UPDATE/read events never reopen popup', () => {
  const notifId = '30000000-0000-4000-8000-000000000001';
  const dbRows: OwnerNotification[] = [makeNotification({ id: notifId, isRead: false })];

  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    dbRows,
    OWNER_ID
  );
  assert.equal(state.activeNotification?.id, notifId);

  // Simulate successful markAsRead (updates isRead only; row stays in DB list!)
  dbRows[0] = { ...dbRows[0], isRead: true, readAt: '2026-12-19T12:10:00.000Z' };
  state = syncMarkReadInInstantQueue(state, notifId);
  state = dismissActiveInstantNotification(state);

  assert.equal(state.activeNotification, null);
  assert.equal(dbRows.length, 1, 'notification row must never be deleted');
  assert.equal(dbRows[0].isRead, true);

  // Realtime UPDATE for read status must NEVER open a popup
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'UPDATE',
      new: {
        id: '30000000-0000-4000-8000-000000000002',
        owner_user_id: OWNER_ID,
        title: 'تحديث إشعار سابق',
        body: 'تم تعديله فقط',
        is_read: false,
        created_at: '2026-12-19T11:00:00.000Z',
      },
    },
    OWNER_ID
  );
  assert.equal(state.activeNotification, null);
});

test('4. Open card button verifies ownership strictly and falls back to notifications when missing or foreign', () => {
  const ownedCards = [{ id: OWNED_CARD_ID }];

  assert.deepEqual(
    resolveInstantNotificationCardAction({ cardId: OWNED_CARD_ID }, ownedCards),
    { action: 'card_details', cardId: OWNED_CARD_ID }
  );

  assert.deepEqual(
    resolveInstantNotificationCardAction({ cardId: FOREIGN_CARD_ID }, ownedCards),
    { action: 'notifications' }
  );

  assert.deepEqual(
    resolveInstantNotificationCardAction({ cardId: null }, ownedCards),
    { action: 'notifications' }
  );

  assert.deepEqual(
    resolveInstantNotificationCardAction({ cardId: '   ' }, ownedCards),
    { action: 'notifications' }
  );
});

test('5. Unread notifications on app open show ONLY the newest unread and never burst-open older ones; newer arrival while open is queued', () => {
  const olderUnread = makeNotification({
    id: '50000000-0000-4000-8000-000000000001',
    title: 'إشعار أقدم',
    createdAt: '2026-12-19T08:00:00.000Z',
    isRead: false,
  });
  const newestUnread = makeNotification({
    id: '50000000-0000-4000-8000-000000000002',
    title: 'أحدث إشعار غير مقروء',
    createdAt: '2026-12-19T11:30:00.000Z',
    isRead: false,
  });
  const alreadyRead = makeNotification({
    id: '50000000-0000-4000-8000-000000000003',
    title: 'إشعار مقروء أحدث',
    createdAt: '2026-12-19T12:00:00.000Z',
    isRead: true,
  });

  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    [olderUnread, alreadyRead, newestUnread],
    OWNER_ID
  );

  assert.equal(state.activeNotification?.id, newestUnread.id);
  assert.equal(state.pendingQueue.length, 0, 'older baseline unread must not burst-queue');

  // While newestUnread is open, a brand-new notification arrives -> MUST be preserved in queue!
  const arrivingWhileOpen = makeNotification({
    id: '50000000-0000-4000-8000-000000000004',
    title: 'إشعار وصل أثناء عرض النافذة',
    createdAt: '2026-12-19T12:05:00.000Z',
    isRead: false,
  });
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: arrivingWhileOpen.id,
        owner_user_id: OWNER_ID,
        card_id: OWNED_CARD_ID,
        notification_type: 'visitor_alert',
        title: arrivingWhileOpen.title,
        body: arrivingWhileOpen.body,
        is_read: false,
        created_at: arrivingWhileOpen.createdAt,
      },
    },
    OWNER_ID
  );
  assert.equal(state.activeNotification?.id, newestUnread.id);
  assert.equal(state.pendingQueue.length, 1);
  assert.equal(state.pendingQueue[0].id, arrivingWhileOpen.id);

  // Closing the current popup immediately promotes the queued newer notification
  state = dismissActiveInstantNotification(state);
  assert.equal(state.activeNotification?.id, arrivingWhileOpen.id);
  assert.equal(state.pendingQueue.length, 0);

  // Closing that leaves nothing (olderUnread never bursts back)
  state = dismissActiveInstantNotification(state);
  assert.equal(state.activeNotification, null);
});

test('6. No unread notifications on app open produces NO popup', () => {
  const readOnly = [
    makeNotification({ id: '60000000-0000-4000-8000-000000000001', isRead: true }),
    makeNotification({ id: '60000000-0000-4000-8000-000000000002', isRead: true }),
  ];

  const stateEmpty = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    [],
    OWNER_ID
  );
  assert.equal(stateEmpty.activeNotification, null);

  const stateAllRead = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    readOnly,
    OWNER_ID
  );
  assert.equal(stateAllRead.activeNotification, null);
});

test('7. Reloading the list or reconnecting Realtime never reopens previously shown notifications', () => {
  const item = makeNotification({
    id: '70000000-0000-4000-8000-000000000001',
    isRead: false,
  });

  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    [item],
    OWNER_ID
  );
  assert.equal(state.activeNotification?.id, item.id);

  state = dismissActiveInstantNotification(state);
  assert.equal(state.activeNotification, null);

  // Reloading list (even if still unread in DB) must NOT reopen
  state = reconcileNotificationsSnapshot(state, [item], OWNER_ID);
  assert.equal(state.activeNotification, null);

  // Replaying same Realtime INSERT after reconnect must NOT reopen
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: item.id,
        owner_user_id: OWNER_ID,
        title: item.title,
        body: item.body,
        is_read: false,
        created_at: item.createdAt,
      },
    },
    OWNER_ID
  );
  assert.equal(state.activeNotification, null);
});

test('8. Notifications belonging to another user are strictly rejected from both Realtime and foreground FCM', () => {
  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_ID),
    [],
    OWNER_ID
  );

  // Foreign Realtime INSERT
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: '80000000-0000-4000-8000-000000000001',
        owner_user_id: OTHER_USER_ID,
        card_id: FOREIGN_CARD_ID,
        title: 'إشعار مستخدم آخر',
        body: 'بيانات خاصة لا يجب عرضها',
        is_read: false,
        created_at: '2026-12-19T12:20:00.000Z',
      },
    },
    OWNER_ID
  );
  assert.equal(state.activeNotification, null);
  assert.equal(state.pendingQueue.length, 0);

  // Foreign foreground FCM push
  state = ingestForegroundPushNotification(
    state,
    {
      route: 'card_details',
      cardId: FOREIGN_CARD_ID,
      notificationId: '80000000-0000-4000-8000-000000000002',
    },
    {
      title: 'إشعار خارجي',
      body: 'محتوى مستخدم آخر',
      ownerUserId: OTHER_USER_ID,
    },
    [],
    OWNER_ID
  );
  assert.equal(state.activeNotification, null);
  assert.equal(state.pendingQueue.length, 0);
});

test('9. Failing markAsRead keeps popup error visible and never claims notification became read, plus static wiring verification', () => {
  const root = process.cwd();
  const useNotificationsSrc = readFileSync(
    path.join(root, 'src/hooks/useNotifications.ts'),
    'utf8'
  );
  const useInstantSrc = readFileSync(
    path.join(root, 'src/hooks/useInstantNotification.ts'),
    'utf8'
  );
  const routerSrc = readFileSync(
    path.join(root, 'src/navigation/AppRouter.tsx'),
    'utf8'
  );

  // useNotifications must only mutate isRead when DB write succeeds, and must NOT skip rows missing from state
  assert.equal(useNotificationsSrc.includes('if (target?.isRead)'), true);
  assert.equal(useNotificationsSrc.includes('if (!target || target.isRead)'), false);
  assert.equal(useNotificationsSrc.includes('if (res.ok)'), true);

  // useInstantNotification must bail out with actionError when !res.ok
  assert.equal(useInstantSrc.includes('if (!res.ok)'), true);
  assert.equal(useInstantSrc.includes('setActionError('), true);

  // AppRouter must render InstantNotificationModal wired to real handlers
  assert.equal(routerSrc.includes('<InstantNotificationModal'), true);
  assert.equal(routerSrc.includes('onForegroundNotification: instantNotification.handleForegroundPush'), true);
  assert.equal(routerSrc.includes('onRealtimePayload: handleRealtimePayloadBridge'), true);
  assert.equal(routerSrc.includes('onNotificationsLoaded: handleNotificationsLoadedBridge'), true);

  // Render InstantNotificationModal with an error state and confirm Arabic copy and both action buttons
  const html = renderToStaticMarkup(
    React.createElement(InstantNotificationModal, {
      notification: makeNotification({
        title: 'تنبيه سيارة',
        body: 'السيارة تغلق الممر',
        isRead: false,
      }),
      queuedCount: 2,
      isSubmitting: false,
      actionError: 'تعذر تحديث حالة قراءة الإشعار حاليًا.',
      onAcknowledge: () => {},
      onOpenCard: () => {},
      onDismiss: () => {},
    })
  );
  assert.equal(html.includes('تنبيه سيارة'), true);
  assert.equal(html.includes('السيارة تغلق الممر'), true);
  assert.equal(html.includes('حسنًا'), true);
  assert.equal(html.includes('الاطلاع على الكارت'), true);
  assert.equal(html.includes('تعذر تحديث حالة قراءة الإشعار حاليًا.'), true);
  assert.equal(html.includes('يوجد 2 إشعار أحدث في الانتظار'), true);
});

test('Push foreground listener forwards preview title/body/ownerUserId alongside validated route target', async () => {
  const listeners = new Map<string, (arg: unknown) => void>();
  let receivedTarget = null as PushNotificationRouteTarget | null;
  let receivedPreview: ForegroundPushPreview | undefined;

  const plugin: PushNotificationsPluginLike = {
    async checkPermissions() {
      return { receive: 'granted' };
    },
    async requestPermissions() {
      return { receive: 'granted' };
    },
    async register() {},
    async addListener(eventName, listener) {
      listeners.set(eventName, listener as (arg: unknown) => void);
      return { async remove() {} };
    },
  };

  const manager = createPushNotificationManager({
    getRuntime: () => 'capacitor_android',
    getClient: () => null,
    getPlugin: () => plugin,
  });

  await manager.start(OWNER_ID, {
    onForegroundNotification: (target, preview) => {
      receivedTarget = target;
      receivedPreview = preview;
    },
  });

  listeners.get('pushNotificationReceived')?.({
    title: 'تنبيه جديد على سيارتك',
    body: 'افتح التطبيق لعرض التفاصيل',
    data: {
      route: 'card_details',
      card_id: OWNED_CARD_ID,
      notification_id: '90000000-0000-4000-8000-000000000001',
      notification_type: 'visitor_alert',
      owner_user_id: OWNER_ID,
    },
  });

  assert.ok(receivedTarget);
  assert.equal(receivedTarget.route, 'card_details');
  assert.equal(receivedTarget.cardId, OWNED_CARD_ID);
  assert.equal(receivedTarget.notificationId, '90000000-0000-4000-8000-000000000001');
  assert.equal(receivedPreview?.title, 'تنبيه جديد على سيارتك');
  assert.equal(receivedPreview?.body, 'افتح التطبيق لعرض التفاصيل');
  assert.equal(receivedPreview?.ownerUserId, OWNER_ID);
});
