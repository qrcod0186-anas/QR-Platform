import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { NotificationsPage } from '../src/pages/account/NotificationsPage';
import {
  executeDeleteAllOwnerNotifications,
  type DeleteNotificationsClientLike,
} from '../src/services/notifications/notificationsService';
import {
  clearAllInstantNotifications,
  createInstantNotificationState,
  ingestForegroundPushNotification,
  ingestRealtimeNotificationPayload,
  reconcileNotificationsSnapshot,
} from '../src/utils/instantNotificationQueue';
import type { OwnerNotification } from '../src/types/service.types';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';
const CARD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

interface DbRow {
  id: string;
  owner_user_id: string;
  is_read: boolean;
  title: string;
  created_at: string;
}

function makeInMemoryDeleteClient(
  rows: DbRow[],
  authenticatedUserId: string | null,
  options?: {
    deleteError?: { code?: string; message?: string } | null;
    throwOnDelete?: Error;
    authError?: { message: string } | null;
    omitCount?: boolean;
  }
): {
  client: DeleteNotificationsClientLike;
  calls: Array<{ table: string; column: string; value: string; countOption?: string }>;
} {
  const calls: Array<{ table: string; column: string; value: string; countOption?: string }> = [];

  const client: DeleteNotificationsClientLike = {
    auth: {
      getUser: async () => ({
        data: { user: authenticatedUserId ? { id: authenticatedUserId } : null },
        error: options?.authError ?? null,
      }),
    },
    from: (table) => ({
      delete: (deleteOpts) => ({
        eq: async (column, value) => {
          calls.push({ table, column, value, countOption: deleteOpts?.count });

          if (options?.throwOnDelete) {
            throw options.throwOnDelete;
          }
          if (options?.deleteError) {
            return { data: null, count: null, error: options.deleteError };
          }

          let removed = 0;
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            const row = rows[i];
            if (column === 'owner_user_id' && row.owner_user_id === value) {
              rows.splice(i, 1);
              removed += 1;
            }
          }

          return {
            data: null,
            count: options?.omitCount ? null : removed,
            error: null,
          };
        },
      }),
    }),
  };

  return { client, calls };
}

function makeNotification(overrides: Partial<OwnerNotification> = {}): OwnerNotification {
  return {
    id: overrides.id ?? '90000000-0000-4000-8000-000000000001',
    type: overrides.type ?? 'visitor_alert',
    title: overrides.title ?? 'تنبيه سيارة جديد',
    body: overrides.body ?? 'تم إرسال تنبيه من زائر.',
    cardId: overrides.cardId !== undefined ? overrides.cardId : CARD_ID,
    isRead: overrides.isRead ?? false,
    readAt: overrides.readAt ?? null,
    createdAt: overrides.createdAt ?? '2026-12-19T12:00:00.000Z',
    metadata: overrides.metadata ?? null,
  };
}

test('1 & 2 & 3. Deletes ALL read & unread notifications (including >50 rows) for current user only, never touching another user', async () => {
  const rows: DbRow[] = [];

  // 65 notifications for OWNER_A (mix of read and unread, exceeding the 50-row fetch cap)
  for (let i = 1; i <= 65; i += 1) {
    rows.push({
      id: `a-${i}`,
      owner_user_id: OWNER_A,
      is_read: i % 2 === 0,
      title: `إشعار ${i}`,
      created_at: `2026-12-19T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
    });
  }

  // 3 notifications belonging to OWNER_B
  rows.push(
    {
      id: 'b-1',
      owner_user_id: OWNER_B,
      is_read: false,
      title: 'إشعار مستخدم آخر 1',
      created_at: '2026-12-19T11:00:00.000Z',
    },
    {
      id: 'b-2',
      owner_user_id: OWNER_B,
      is_read: true,
      title: 'إشعار مستخدم آخر 2',
      created_at: '2026-12-19T11:01:00.000Z',
    },
    {
      id: 'b-3',
      owner_user_id: OWNER_B,
      is_read: false,
      title: 'إشعار مستخدم آخر 3',
      created_at: '2026-12-19T11:02:00.000Z',
    }
  );

  const { client, calls } = makeInMemoryDeleteClient(rows, OWNER_A);
  const res = await executeDeleteAllOwnerNotifications(client);

  assert.equal(res.ok, true);
  assert.equal(res.data?.deletedCount, 65);
  assert.deepEqual(calls, [
    {
      table: 'owner_notifications',
      column: 'owner_user_id',
      value: OWNER_A,
      countOption: 'exact',
    },
  ]);

  // All OWNER_A notifications (read & unread, beyond 50) are deleted
  assert.equal(rows.filter((r) => r.owner_user_id === OWNER_A).length, 0);
  // All OWNER_B notifications remain completely untouched
  assert.equal(rows.filter((r) => r.owner_user_id === OWNER_B).length, 3);

  // Calling delete again when 0 rows exist is still treated as success
  const emptyRes = await executeDeleteAllOwnerNotifications(client);
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.data?.deletedCount, 0);
});

test('4. Rejects deletion when no authenticated session exists', async () => {
  const rows: DbRow[] = [
    {
      id: 'a-1',
      owner_user_id: OWNER_A,
      is_read: false,
      title: 'إشعار خاص',
      created_at: '2026-12-19T12:00:00.000Z',
    },
  ];

  const { client, calls } = makeInMemoryDeleteClient(rows, null);
  const res = await executeDeleteAllOwnerNotifications(client);

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'UNAUTHENTICATED');
  assert.equal(calls.length, 0);
  assert.equal(rows.length, 1);

  const nullClientRes = await executeDeleteAllOwnerNotifications(null);
  assert.equal(nullClientRes.ok, false);
  assert.equal(nullClientRes.errorCode, 'ENV_NOT_CONFIGURED');
});

test('5. Reports database permission / RLS failures clearly without deleting rows', async () => {
  const rows: DbRow[] = [
    {
      id: 'a-1',
      owner_user_id: OWNER_A,
      is_read: false,
      title: 'إشعار محفوظ',
      created_at: '2026-12-19T12:00:00.000Z',
    },
  ];

  const { client } = makeInMemoryDeleteClient(rows, OWNER_A, {
    deleteError: { code: '42501', message: 'permission denied for table owner_notifications' },
  });
  const res = await executeDeleteAllOwnerNotifications(client);

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'RPC_ACCESS_DENIED');
  assert.equal(rows.length, 1);
  assert.ok(res.message.includes('صلاحية'));
});

test('6. Reports network failures cleanly (both error object and thrown fetch error) without deleting rows', async () => {
  const rows: DbRow[] = [
    {
      id: 'a-1',
      owner_user_id: OWNER_A,
      is_read: false,
      title: 'إشعار محفوظ',
      created_at: '2026-12-19T12:00:00.000Z',
    },
  ];

  const errObjClient = makeInMemoryDeleteClient(rows, OWNER_A, {
    deleteError: { message: 'Failed to fetch' },
  });
  const res1 = await executeDeleteAllOwnerNotifications(errObjClient.client);
  assert.equal(res1.ok, false);
  assert.equal(res1.errorCode, 'NETWORK_ERROR');
  assert.equal(rows.length, 1);

  const throwClient = makeInMemoryDeleteClient(rows, OWNER_A, {
    throwOnDelete: new Error('NetworkError when attempting to fetch resource'),
  });
  const res2 = await executeDeleteAllOwnerNotifications(throwClient.client);
  assert.equal(res2.ok, false);
  assert.equal(res2.errorCode, 'NETWORK_ERROR');
  assert.equal(rows.length, 1);
});

test('7 & 8. useNotifications preserves list/unreadCount on failure, zeros count and clears state only on success', () => {
  const root = process.cwd();
  const hookSrc = readFileSync(path.join(root, 'src/hooks/useNotifications.ts'), 'utf8');

  // Must NOT clear list before confirmed DB success
  const fnStart = hookSrc.indexOf('const deleteAllNotifications = useCallback');
  assert.ok(fnStart !== -1);
  const fnBody = hookSrc.slice(fnStart);

  const awaitCallIdx = fnBody.indexOf('await notificationsService.deleteAllNotifications()');
  const clearListIdx = fnBody.indexOf('setNotifications([])');
  const ifOkIdx = fnBody.indexOf('if (res.ok)');

  assert.ok(awaitCallIdx !== -1);
  assert.ok(ifOkIdx > awaitCallIdx, 'must check res.ok after DB call');
  assert.ok(clearListIdx > ifOkIdx, 'must clear notifications strictly inside if (res.ok)');
  assert.equal(fnBody.includes("setViewState('empty')"), true);
  assert.equal(fnBody.includes('setErrorMessage(null)'), true);
  assert.equal(fnBody.includes('onAllNotificationsDeletedRef.current?.(preDeleteSnapshot)'), true);
  // Invalidation epoch prevents stale pre-delete fetch from repopulating deleted items
  assert.equal(fnBody.includes('dataEpochRef.current += 1'), true);
  assert.equal(hookSrc.includes('dataEpochRef.current !== requestEpoch'), true);
  // Unread count is derived from notifications so [] guarantees 0
  assert.equal(
    hookSrc.includes('notifications.filter((item) => !item.isRead).length'),
    true
  );
});

test('9 & 10. Bulk delete clears active popup and pendingQueue immediately and blocks deleted replays while allowing genuinely new notifications', () => {
  const n1 = makeNotification({
    id: 'd-1',
    title: 'إشعار 1',
    createdAt: '2026-12-19T12:00:00.000Z',
  });
  const n2 = makeNotification({
    id: 'd-2',
    title: 'إشعار 2',
    createdAt: '2026-12-19T12:01:00.000Z',
  });
  const n3 = makeNotification({
    id: 'd-3',
    title: 'إشعار 3',
    createdAt: '2026-12-19T12:02:00.000Z',
  });
  const nRead = makeNotification({
    id: 'd-read',
    title: 'إشعار مقروء قديم',
    createdAt: '2026-12-19T11:50:00.000Z',
    isRead: true,
  });

  // Initial load opens n1, then n2 and n3 arrive while open -> queued in pendingQueue
  let state = reconcileNotificationsSnapshot(
    createInstantNotificationState(OWNER_A),
    [n1, nRead],
    OWNER_A
  );
  assert.equal(state.activeNotification?.id, 'd-1');

  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: n2.id,
        owner_user_id: OWNER_A,
        card_id: CARD_ID,
        title: n2.title,
        body: n2.body,
        is_read: false,
        created_at: n2.createdAt,
      },
    },
    OWNER_A
  );
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: n3.id,
        owner_user_id: OWNER_A,
        card_id: CARD_ID,
        title: n3.title,
        body: n3.body,
        is_read: false,
        created_at: n3.createdAt,
      },
    },
    OWNER_A
  );

  assert.equal(state.activeNotification?.id, 'd-1');
  assert.equal(state.pendingQueue.length, 2);

  // Confirm bulk delete
  state = clearAllInstantNotifications(state, {
    deletedIds: [n1.id, n2.id, n3.id, nRead.id],
    deletedCreatedAts: [n1.createdAt, n2.createdAt, n3.createdAt, nRead.createdAt],
  });

  assert.equal(state.activeNotification, null);
  assert.equal(state.pendingQueue.length, 0);
  assert.equal(state.initialized, true);

  // Stale list reload containing deleted notifications MUST NOT reopen any popup
  state = reconcileNotificationsSnapshot(state, [n3, n2, n1, nRead], OWNER_A);
  assert.equal(state.activeNotification, null);
  assert.equal(state.pendingQueue.length, 0);

  // Delayed Realtime INSERT of a deleted notification MUST NOT reopen
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: n2.id,
        owner_user_id: OWNER_A,
        card_id: CARD_ID,
        title: n2.title,
        body: n2.body,
        is_read: false,
        created_at: n2.createdAt,
      },
    },
    OWNER_A
  );
  assert.equal(state.activeNotification, null);

  // Even an older previously unseen notification (e.g. beyond the 50 fetched) MUST NOT reopen
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: 'd-older-unseen',
        owner_user_id: OWNER_A,
        card_id: CARD_ID,
        title: 'إشعار قديم خارج أول 50',
        body: 'لا يجب عرضه بعد الحذف الجماعي',
        is_read: false,
        created_at: '2026-12-19T08:00:00.000Z',
      },
    },
    OWNER_A
  );
  assert.equal(state.activeNotification, null);

  // Delayed foreground FCM push for a deleted notification MUST NOT reopen
  state = ingestForegroundPushNotification(
    state,
    {
      route: 'card_details',
      cardId: CARD_ID,
      notificationId: n3.id,
      notificationType: 'visitor_alert',
    },
    {
      title: n3.title,
      body: n3.body,
      ownerUserId: OWNER_A,
      receivedAt: n3.createdAt,
    },
    [],
    OWNER_A
  );
  assert.equal(state.activeNotification, null);

  // Brand-new notification created AFTER the bulk delete MUST still open normally
  const brandNew = makeNotification({
    id: 'after-delete-1',
    title: 'إشعار جديد بعد الحذف',
    createdAt: '2026-12-19T12:10:00.000Z',
  });
  state = ingestRealtimeNotificationPayload(
    state,
    {
      eventType: 'INSERT',
      new: {
        id: brandNew.id,
        owner_user_id: OWNER_A,
        card_id: CARD_ID,
        title: brandNew.title,
        body: brandNew.body,
        is_read: false,
        created_at: brandNew.createdAt,
      },
    },
    OWNER_A
  );
  assert.equal(state.activeNotification?.id, brandNew.id);
  assert.equal(state.activeNotification?.title, brandNew.title);
});

test('11 & 12. NotificationsPage confirmation modal cancel/double-click guards, no individual delete, and AppRouter wiring', () => {
  const root = process.cwd();
  const pageSrc = readFileSync(
    path.join(root, 'src/pages/account/NotificationsPage.tsx'),
    'utf8'
  );
  const hookSrc = readFileSync(path.join(root, 'src/hooks/useNotifications.ts'), 'utf8');
  const routerSrc = readFileSync(path.join(root, 'src/navigation/AppRouter.tsx'), 'utf8');

  // Confirmation modal copy & buttons
  assert.equal(pageSrc.includes('تأكيد حذف جميع الإشعارات'), true);
  assert.equal(pageSrc.includes('المقروءة وغير المقروءة'), true);
  assert.equal(pageSrc.includes('إلغاء'), true);
  assert.equal(pageSrc.includes('نعم، احذف جميع الإشعارات'), true);
  assert.equal(pageSrc.includes('<ModalSheet'), true);

  // Cancel closes modal without calling onDeleteAll
  const closeIdx = pageSrc.indexOf('const handleCloseDeleteConfirm = () => {');
  assert.ok(closeIdx !== -1);
  const closeBlock = pageSrc.slice(closeIdx, closeIdx + 220);
  assert.equal(closeBlock.includes('onDeleteAll'), false);
  assert.equal(closeBlock.includes('setIsDeleteConfirmOpen(false)'), true);

  // Confirm modal stays open on failure and closes only after confirmed success
  const confirmIdx = pageSrc.indexOf('const handleConfirmDeleteAll = async () => {');
  assert.ok(confirmIdx !== -1);
  const confirmBlock = pageSrc.slice(confirmIdx, confirmIdx + 700);
  assert.equal(confirmBlock.includes('if (deleteInFlightRef.current || isDeleteBusy) return;'), true);
  assert.equal(confirmBlock.includes('if (!res.ok)'), true);
  assert.equal(confirmBlock.includes('setDeleteError('), true);

  // Hook prevents concurrent duplicate delete calls
  assert.equal(hookSrc.includes('if (deleteAllInFlightRef.current)'), true);
  assert.equal(hookSrc.includes('deleteAllInFlightRef.current = true'), true);
  assert.equal(hookSrc.includes('deleteAllInFlightRef.current = false'), true);

  // AppRouter connects deleteAllNotifications -> NotificationsPage & clearAllNotifications
  assert.equal(routerSrc.includes('onAllNotificationsDeleted: handleAllNotificationsDeletedBridge'), true);
  assert.equal(routerSrc.includes('onAllDeleted: instantNotification.clearAllNotifications'), true);
  assert.equal(routerSrc.includes('onDeleteAll={deleteAllNotifications}'), true);
  assert.equal(routerSrc.includes('isDeletingAll={isDeletingAllNotifications}'), true);

  // SSR render with notifications shows "حذف جميع الإشعارات" button
  const htmlWithItems = renderToStaticMarkup(
    React.createElement(NotificationsPage, {
      notifications: [makeNotification({ id: 'x-1', isRead: true })],
      unreadCount: 0,
      viewState: 'ready',
      errorMessage: null,
      migrationRequired: false,
      onReload: async () => {},
      onMarkAsRead: async () => ({ ok: true, message: '' }),
      onMarkAllAsRead: async () => ({ ok: true, message: '' }),
      onDeleteAll: async () => ({ ok: true, message: '' }),
    })
  );
  assert.equal(htmlWithItems.includes('حذف جميع الإشعارات'), true);

  // SSR render when empty hides "حذف جميع الإشعارات" button and displays empty state
  const htmlEmpty = renderToStaticMarkup(
    React.createElement(NotificationsPage, {
      notifications: [],
      unreadCount: 0,
      viewState: 'empty',
      errorMessage: null,
      migrationRequired: false,
      onReload: async () => {},
      onMarkAsRead: async () => ({ ok: true, message: '' }),
      onMarkAllAsRead: async () => ({ ok: true, message: '' }),
      onDeleteAll: async () => ({ ok: true, message: '' }),
    })
  );
  assert.equal(htmlEmpty.includes('حذف جميع الإشعارات'), false);
  assert.equal(htmlEmpty.includes('لا توجد إشعارات حاليًا'), true);
});
