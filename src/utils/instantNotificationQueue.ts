import type { PushNotificationRouteTarget } from '../services/notifications/pushNotificationsService';
import type { OwnerNotification } from '../types/service.types';
import {
  dedupeAndSortNotifications,
  normalizeOwnerNotificationRow,
} from '../services/notifications/notificationsService';

export interface ForegroundPushNotificationPreview {
  title?: string | null;
  body?: string | null;
  ownerUserId?: string | null;
  receivedAt?: string | null;
}

export interface InstantNotificationRealtimePayload {
  eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  new?: unknown;
  old?: unknown;
}

export interface InstantNotificationState {
  userId: string | null;
  initialized: boolean;
  activeNotification: OwnerNotification | null;
  pendingQueue: OwnerNotification[];
  shownIds: Set<string>;
  knownIds: Set<string>;
  deletedBeforeMs: number | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function parseTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function cloneState(state: InstantNotificationState): InstantNotificationState {
  return {
    userId: state.userId,
    initialized: state.initialized,
    activeNotification: state.activeNotification,
    pendingQueue: [...state.pendingQueue],
    shownIds: new Set(state.shownIds),
    knownIds: new Set(state.knownIds),
    deletedBeforeMs: state.deletedBeforeMs,
  };
}

function sortQueueNewestFirst(items: OwnerNotification[]): OwnerNotification[] {
  return [...items].sort(
    (a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt)
  );
}

function isSuppressedByBulkDelete(
  state: InstantNotificationState,
  createdAt: string
): boolean {
  if (state.deletedBeforeMs === null) return false;
  const candidateMs = parseTimestampMs(createdAt);
  return candidateMs > 0 && candidateMs <= state.deletedBeforeMs;
}

export function createInstantNotificationState(
  userId: string | null = null
): InstantNotificationState {
  return {
    userId: userId ? userId.trim() || null : null,
    initialized: false,
    activeNotification: null,
    pendingQueue: [],
    shownIds: new Set<string>(),
    knownIds: new Set<string>(),
    deletedBeforeMs: null,
  };
}

function enqueueOrOpenNotification(
  state: InstantNotificationState,
  notification: OwnerNotification
): InstantNotificationState {
  const id = notification.id.trim();
  if (!id) return state;

  const next = cloneState(state);
  next.knownIds.add(id);

  // If this exact notification is already currently displayed, enrich its fields
  // (for example, authoritative DB title/body arriving after a foreground push preview)
  // without opening a second popup.
  if (next.activeNotification && next.activeNotification.id === id) {
    next.activeNotification = {
      ...next.activeNotification,
      ...notification,
    };
    return next;
  }

  // Already shown or deleted during this app session -> never reopen
  if (next.shownIds.has(id)) {
    return next;
  }

  // Strictly suppress stale notifications whose creation time predates/matches a bulk delete
  if (isSuppressedByBulkDelete(next, notification.createdAt)) {
    next.shownIds.add(id);
    return next;
  }

  // Already queued -> enrich in place without duplicating
  const existingQueueIndex = next.pendingQueue.findIndex((item) => item.id === id);
  if (existingQueueIndex !== -1) {
    next.pendingQueue[existingQueueIndex] = {
      ...next.pendingQueue[existingQueueIndex],
      ...notification,
    };
    next.pendingQueue = sortQueueNewestFirst(next.pendingQueue);
    return next;
  }

  // Read notifications must never open a popup
  if (notification.isRead) {
    return next;
  }

  if (!next.activeNotification) {
    next.activeNotification = notification;
    next.shownIds.add(id);
    return next;
  }

  // Preserve newer arriving notifications in queue without losing them
  next.pendingQueue = sortQueueNewestFirst([...next.pendingQueue, notification]);
  return next;
}

/**
 * Reconciles a full fetched notifications snapshot (initial load or silent reload).
 * - Initial load for the authenticated user opens ONLY the single newest unread notification
 *   and records all pre-existing IDs so older unread items do not burst-open one by one.
 * - Subsequent reloads never reopen already-shown notifications and never trigger popups
 *   for read status updates. Only genuinely new unseen unread IDs are queued/opened.
 */
export function reconcileNotificationsSnapshot(
  state: InstantNotificationState,
  rawList: OwnerNotification[],
  authenticatedUserId: string
): InstantNotificationState {
  const cleanUserId = authenticatedUserId.trim();
  if (!cleanUserId) {
    return createInstantNotificationState(null);
  }

  let next =
    state.userId === cleanUserId
      ? cloneState(state)
      : createInstantNotificationState(cleanUserId);

  const list = dedupeAndSortNotifications(rawList);

  if (!next.initialized) {
    next.initialized = true;
    for (const item of list) {
      next.knownIds.add(item.id);
    }

    // If a popup was already opened just before the initial fetch resolved (e.g., Realtime/FCM race),
    // enrich it if present in the fetched list and avoid replacing it with a duplicate.
    if (next.activeNotification) {
      const match = list.find((item) => item.id === next.activeNotification!.id);
      if (match) {
        next.activeNotification = { ...next.activeNotification, ...match };
      }
      return next;
    }

    const newestUnread = list.find((item) => !item.isRead);
    if (newestUnread && !next.shownIds.has(newestUnread.id)) {
      next.activeNotification = newestUnread;
      next.shownIds.add(newestUnread.id);
    }
    return next;
  }

  // Subsequent reload/reconnect:
  // 1. Enrich active notification if present in DB snapshot (never reopens it)
  if (next.activeNotification) {
    const activeMatch = list.find((item) => item.id === next.activeNotification!.id);
    if (activeMatch) {
      next.activeNotification = { ...next.activeNotification, ...activeMatch };
    }
  }

  // 2. Remove any notifications that became read on another device/page from pending queue
  const readIds = new Set(list.filter((item) => item.isRead).map((item) => item.id));
  if (readIds.size > 0 && next.pendingQueue.length > 0) {
    next.pendingQueue = next.pendingQueue.filter((item) => !readIds.has(item.id));
  }

  // 3. Detect brand-new unread notifications missing from both knownIds and shownIds
  const brandNewUnread: OwnerNotification[] = [];
  for (const item of list) {
    const isSuppressed = isSuppressedByBulkDelete(next, item.createdAt);
    const isNew = !next.knownIds.has(item.id) && !next.shownIds.has(item.id);
    next.knownIds.add(item.id);
    if (isSuppressed) {
      next.shownIds.add(item.id);
      continue;
    }
    if (isNew && !item.isRead) {
      brandNewUnread.push(item);
    }
  }

  // Process oldest-to-newest? Wait: if active is empty, open the newest immediately and
  // keep any others behind it sorted newest-first without losing them.
  const sortedNew = sortQueueNewestFirst(brandNewUnread);
  for (const item of sortedNew) {
    next = enqueueOrOpenNotification(next, item);
  }

  return next;
}

/**
 * Handles a Supabase Realtime postgres_changes payload for instant popup display.
 * - Strictly ignores foreign owner_user_id rows.
 * - Only INSERT events can open/queue a new popup.
 * - UPDATE events never open a popup (only enrich active/queued content without affecting read state).
 * - DELETE events clean up the deleted ID and promote the next queued notification if needed.
 */
export function ingestRealtimeNotificationPayload(
  state: InstantNotificationState,
  payload: InstantNotificationRealtimePayload,
  authenticatedUserId: string
): InstantNotificationState {
  const cleanUserId = authenticatedUserId.trim();
  if (!cleanUserId) return state;

  const base =
    state.userId === cleanUserId
      ? state
      : createInstantNotificationState(cleanUserId);

  const eventType = (payload.eventType ?? '').toUpperCase();

  if (eventType === 'DELETE') {
    if (isPlainRecord(payload.old)) {
      const deletedId = asNonEmptyString(payload.old.id);
      if (deletedId) {
        return removeNotificationFromInstantQueue(base, deletedId);
      }
    }
    return base;
  }

  if (!isPlainRecord(payload.new)) {
    return base;
  }

  const rowOwnerId = asNonEmptyString(payload.new.owner_user_id);
  if (rowOwnerId && rowOwnerId !== cleanUserId) {
    return base;
  }

  const normalized = normalizeOwnerNotificationRow(payload.new);
  if (!normalized) {
    return base;
  }

  if (eventType === 'UPDATE') {
    const next = cloneState(base);
    next.knownIds.add(normalized.id);
    if (next.activeNotification && next.activeNotification.id === normalized.id) {
      next.activeNotification = { ...next.activeNotification, ...normalized };
    }
    if (normalized.isRead) {
      next.pendingQueue = next.pendingQueue.filter((item) => item.id !== normalized.id);
    } else {
      const idx = next.pendingQueue.findIndex((item) => item.id === normalized.id);
      if (idx !== -1) {
        next.pendingQueue[idx] = { ...next.pendingQueue[idx], ...normalized };
      }
    }
    return next;
  }

  if (eventType === 'INSERT') {
    return enqueueOrOpenNotification(base, normalized);
  }

  return base;
}

/**
 * Handles a foreground Firebase Push Notification.
 * - Strictly rejects payloads whose owner_user_id does not match the authenticated user.
 * - Deduplicates against Realtime and prior opens using notificationId.
 * - Prefers the authoritative OwnerNotification row from existingNotifications when available.
 */
export function ingestForegroundPushNotification(
  state: InstantNotificationState,
  target: PushNotificationRouteTarget,
  preview: ForegroundPushNotificationPreview | undefined,
  existingNotifications: OwnerNotification[],
  authenticatedUserId: string
): InstantNotificationState {
  const cleanUserId = authenticatedUserId.trim();
  if (!cleanUserId) return state;

  const ownerFromPayload = asNonEmptyString(preview?.ownerUserId);
  if (ownerFromPayload && ownerFromPayload !== cleanUserId) {
    return state;
  }

  const notificationId = asNonEmptyString(target.notificationId);
  if (!notificationId) {
    // No unique notification_id in push payload -> rely on silent DB refresh
    // so we never show an un-deduplicated or forged notification popup.
    return state;
  }

  const base =
    state.userId === cleanUserId
      ? state
      : createInstantNotificationState(cleanUserId);

  const authoritative = existingNotifications.find((item) => item.id === notificationId);
  if (authoritative) {
    return enqueueOrOpenNotification(base, authoritative);
  }

  const candidate: OwnerNotification = {
    id: notificationId,
    type: asNonEmptyString(target.notificationType) ?? 'system',
    title: asNonEmptyString(preview?.title) ?? 'إشعار جديد من QREZA',
    body: asNonEmptyString(preview?.body) ?? '',
    cardId: asNonEmptyString(target.cardId),
    isRead: false,
    readAt: null,
    createdAt: asNonEmptyString(preview?.receivedAt) ?? new Date().toISOString(),
    metadata: null,
  };

  return enqueueOrOpenNotification(base, candidate);
}

/**
 * Closes the currently displayed popup (retaining its ID in shownIds so it never reopens
 * during this session) and promotes the next queued unread notification if one exists.
 */
export function dismissActiveInstantNotification(
  state: InstantNotificationState
): InstantNotificationState {
  const currentActive = state.activeNotification;
  if (!currentActive) return state;

  const next = cloneState(state);
  next.shownIds.add(currentActive.id);
  next.activeNotification = null;

  while (next.pendingQueue.length > 0) {
    const candidate = next.pendingQueue.shift()!;
    if (!next.shownIds.has(candidate.id) && !candidate.isRead) {
      next.activeNotification = candidate;
      next.shownIds.add(candidate.id);
      break;
    }
  }

  return next;
}

export function syncMarkReadInInstantQueue(
  state: InstantNotificationState,
  notificationId: string
): InstantNotificationState {
  const cleanId = notificationId.trim();
  if (!cleanId) return state;

  const inQueue = state.pendingQueue.some((item) => item.id === cleanId);
  const matchesActive = state.activeNotification?.id === cleanId;
  if (!inQueue && !matchesActive) return state;

  const next = cloneState(state);
  next.pendingQueue = next.pendingQueue.filter((item) => item.id !== cleanId);
  if (next.activeNotification && next.activeNotification.id === cleanId) {
    next.activeNotification = {
      ...next.activeNotification,
      isRead: true,
      readAt: next.activeNotification.readAt ?? new Date().toISOString(),
    };
  }
  return next;
}

export function removeNotificationFromInstantQueue(
  state: InstantNotificationState,
  deletedId: string
): InstantNotificationState {
  const cleanId = deletedId.trim();
  if (!cleanId) return state;

  if (state.activeNotification?.id === cleanId) {
    const next = cloneState(state);
    next.pendingQueue = next.pendingQueue.filter((item) => item.id !== cleanId);
    return dismissActiveInstantNotification(next);
  }

  if (!state.pendingQueue.some((item) => item.id === cleanId)) {
    return state;
  }

  const next = cloneState(state);
  next.pendingQueue = next.pendingQueue.filter((item) => item.id !== cleanId);
  return next;
}

export interface ClearAllInstantNotificationsOptions {
  deletedIds?: string[];
  deletedCreatedAts?: string[];
}

/**
 * Clears the active popup and pending queue immediately after a confirmed bulk delete.
 * Preserves all deleted/known IDs in shownIds/knownIds and tracks the latest deleted
 * timestamp so stale snapshots, delayed Realtime events, or foreground pushes cannot
 * reopen deleted notifications, while genuinely newer post-delete notifications still work.
 */
export function clearAllInstantNotifications(
  state: InstantNotificationState,
  options?: ClearAllInstantNotificationsOptions
): InstantNotificationState {
  const next = cloneState(state);
  let maxDeletedMs = next.deletedBeforeMs ?? 0;

  const trackTimestamp = (iso: string | undefined) => {
    if (!iso) return;
    const ms = parseTimestampMs(iso);
    if (ms > maxDeletedMs) {
      maxDeletedMs = ms;
    }
  };

  if (next.activeNotification) {
    next.shownIds.add(next.activeNotification.id);
    next.knownIds.add(next.activeNotification.id);
    trackTimestamp(next.activeNotification.createdAt);
  }

  for (const item of next.pendingQueue) {
    next.shownIds.add(item.id);
    next.knownIds.add(item.id);
    trackTimestamp(item.createdAt);
  }

  for (const rawId of options?.deletedIds ?? []) {
    const id = rawId.trim();
    if (!id) continue;
    next.shownIds.add(id);
    next.knownIds.add(id);
  }

  for (const iso of options?.deletedCreatedAts ?? []) {
    trackTimestamp(iso);
  }

  next.activeNotification = null;
  next.pendingQueue = [];
  next.initialized = true;
  next.deletedBeforeMs = maxDeletedMs > 0 ? maxDeletedMs : next.deletedBeforeMs;

  return next;
}

/**
 * Resolves the safe navigation action for the popup's "الاطلاع على الكارت" button.
 * Always verifies ownership against the authenticated user's RLS-loaded cards list.
 */
export function resolveInstantNotificationCardAction(
  notification: Pick<OwnerNotification, 'cardId'>,
  ownedCards: Array<{ id: string }>
): { action: 'card_details'; cardId: string } | { action: 'notifications' } {
  const cardId = asNonEmptyString(notification.cardId);
  if (cardId && ownedCards.some((card) => card.id === cardId)) {
    return { action: 'card_details', cardId };
  }
  return { action: 'notifications' };
}
