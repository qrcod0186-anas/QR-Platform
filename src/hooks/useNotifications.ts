import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  dedupeAndSortNotifications,
  normalizeOwnerNotificationRow,
  notificationsService,
} from '../services/notifications/notificationsService';
import { supabase } from '../services/supabase/supabaseClient';
import type { OwnerNotification } from '../types/service.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';

export type RealtimeConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'subscribed'
  | 'disconnected'
  | 'error';

export interface OwnerNotificationRealtimePayload {
  eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  new?: unknown;
  old?: unknown;
}

export interface RealtimeChannelLike {
  on: (
    type: 'postgres_changes',
    filterConfig: {
      event: '*';
      schema: 'public';
      table: 'owner_notifications';
      filter: string;
    },
    callback: (payload: OwnerNotificationRealtimePayload) => void
  ) => RealtimeChannelLike;
  subscribe: (callback?: (status: string, err?: unknown) => void) => RealtimeChannelLike;
}

export interface RealtimeClientLike {
  channel: (name: string) => RealtimeChannelLike;
  removeChannel: (channel: RealtimeChannelLike) => Promise<unknown> | unknown;
}

export interface RealtimeSubscriptionHandlers {
  onChange: (payload: OwnerNotificationRealtimePayload) => void;
  onStatusChange?: (status: RealtimeConnectionStatus) => void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function subscribeToOwnerNotificationsRealtime(
  client: RealtimeClientLike | null | undefined,
  userId: string | undefined,
  handlers: RealtimeSubscriptionHandlers
): () => void {
  const cleanUserId = (userId ?? '').trim();
  if (!client || !cleanUserId) {
    handlers.onStatusChange?.('idle');
    return () => {};
  }

  let disposed = false;
  handlers.onStatusChange?.('connecting');

  const channel = client
    .channel(`owner_notifications_${cleanUserId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'owner_notifications',
        filter: `owner_user_id=eq.${cleanUserId}`,
      },
      (payload) => {
        if (disposed) return;
        handlers.onChange(payload);
      }
    )
    .subscribe((status) => {
      if (disposed) return;
      if (status === 'SUBSCRIBED') {
        handlers.onStatusChange?.('subscribed');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        handlers.onStatusChange?.('error');
      } else if (status === 'CLOSED') {
        handlers.onStatusChange?.('disconnected');
      }
    });

  return () => {
    if (disposed) return;
    disposed = true;
    handlers.onStatusChange?.('idle');
    void client.removeChannel(channel);
  };
}

export function applyRealtimePayloadToNotificationList(
  current: OwnerNotification[],
  payload: OwnerNotificationRealtimePayload,
  authenticatedUserId: string
): OwnerNotification[] {
  const eventType = (payload.eventType ?? '').toUpperCase();

  if (eventType === 'DELETE') {
    if (isPlainRecord(payload.old) && typeof payload.old.id === 'string') {
      const deletedId = payload.old.id.trim();
      if (deletedId) {
        return current.filter((item) => item.id !== deletedId);
      }
    }
    return current;
  }

  if (isPlainRecord(payload.new)) {
    const rowOwnerId =
      typeof payload.new.owner_user_id === 'string'
        ? payload.new.owner_user_id.trim()
        : '';
    if (rowOwnerId && rowOwnerId !== authenticatedUserId) {
      return current;
    }

    const normalized = normalizeOwnerNotificationRow(payload.new);
    if (normalized) {
      return dedupeAndSortNotifications([
        normalized,
        ...current.filter((item) => item.id !== normalized.id),
      ]);
    }
  }

  return current;
}

export interface UseNotificationsOptions {
  onNotificationsLoaded?: (list: OwnerNotification[]) => void;
  onRealtimePayload?: (payload: OwnerNotificationRealtimePayload) => void;
  onAllNotificationsDeleted?: (deletedSnapshot: OwnerNotification[]) => void;
}

export function useNotifications(
  authMode: AuthMode,
  userId?: string,
  options?: UseNotificationsOptions
) {
  const [notifications, setNotifications] = useState<OwnerNotification[]>([]);
  const [viewState, setViewState] = useState<AsyncViewState>('ready');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>('idle');
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  const isLoadingInFlightRef = useRef(false);
  const queuedSilentRefreshRef = useRef(false);
  const activeUserIdRef = useRef<string | undefined>(undefined);
  const dataEpochRef = useRef(0);
  const deleteAllInFlightRef = useRef(false);
  const notificationsRef = useRef<OwnerNotification[]>(notifications);
  const onNotificationsLoadedRef = useRef(options?.onNotificationsLoaded);
  const onRealtimePayloadRef = useRef(options?.onRealtimePayload);
  const onAllNotificationsDeletedRef = useRef(options?.onAllNotificationsDeleted);

  notificationsRef.current = notifications;
  onNotificationsLoadedRef.current = options?.onNotificationsLoaded;
  onRealtimePayloadRef.current = options?.onRealtimePayload;
  onAllNotificationsDeletedRef.current = options?.onAllNotificationsDeleted;

  const loadNotifications = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);

      if (isLoadingInFlightRef.current) {
        if (silent) {
          queuedSilentRefreshRef.current = true;
        }
        return;
      }

      isLoadingInFlightRef.current = true;
      const requestUserId = activeUserIdRef.current;
      const requestEpoch = dataEpochRef.current;

      if (!silent) {
        setViewState('loading');
        setErrorMessage(null);
        setMigrationRequired(false);
      }

      try {
        const result = await notificationsService.fetchNotifications();

        if (
          activeUserIdRef.current !== requestUserId ||
          dataEpochRef.current !== requestEpoch
        ) {
          return;
        }

        if (result.ok) {
          const list = dedupeAndSortNotifications(result.data ?? []);
          setNotifications(list);
          setErrorMessage(null);
          setMigrationRequired(false);
          setViewState(list.length === 0 ? 'empty' : 'ready');
          onNotificationsLoadedRef.current?.(list);
          return;
        }

        if (!silent) {
          setNotifications([]);
          setMigrationRequired(result.errorCode === 'MIGRATION_REQUIRED');
          setErrorMessage(result.message);
          setViewState('error');
        } else if (result.errorCode === 'MIGRATION_REQUIRED') {
          setMigrationRequired(true);
        }
      } finally {
        isLoadingInFlightRef.current = false;
        if (
          queuedSilentRefreshRef.current &&
          activeUserIdRef.current === requestUserId &&
          dataEpochRef.current === requestEpoch
        ) {
          queuedSilentRefreshRef.current = false;
          void loadNotifications({ silent: true });
        } else {
          queuedSilentRefreshRef.current = false;
        }
      }
    },
    []
  );

  useEffect(() => {
    activeUserIdRef.current = authMode === 'authenticated' ? userId : undefined;
    queuedSilentRefreshRef.current = false;

    if (authMode !== 'authenticated' || !userId) {
      dataEpochRef.current += 1;
      deleteAllInFlightRef.current = false;
      setIsDeletingAll(false);
      setNotifications([]);
      setViewState('ready');
      setErrorMessage(null);
      setMigrationRequired(false);
      setRealtimeStatus('idle');
      return;
    }

    void loadNotifications({ silent: false });

    const cleanupRealtime = subscribeToOwnerNotificationsRealtime(
      supabase as unknown as RealtimeClientLike | null,
      userId,
      {
        onChange: (payload) => {
          setNotifications((prev) => {
            const next = applyRealtimePayloadToNotificationList(prev, payload, userId);
            setViewState(next.length === 0 ? 'empty' : 'ready');
            return next;
          });
          onRealtimePayloadRef.current?.(payload);
          void loadNotifications({ silent: true });
        },
        onStatusChange: (status) => {
          setRealtimeStatus(status);
        },
      }
    );

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadNotifications({ silent: true });
      }
    };

    const handleWindowFocus = () => {
      void loadNotifications({ silent: true });
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleWindowFocus);
    }

    let appStateListenerHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive && !disposed) {
          void loadNotifications({ silent: true });
        }
      }).then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          appStateListenerHandle = handle;
        }
      });
    }

    return () => {
      disposed = true;
      cleanupRealtime();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWindowFocus);
      }
      if (appStateListenerHandle) {
        void appStateListenerHandle.remove();
      }
    };
  }, [authMode, userId, loadNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead).length,
    [notifications]
  );

  const markAsRead = useCallback(
    async (notificationId: string) => {
      const target = notifications.find((n) => n.id === notificationId);
      if (target?.isRead) {
        return { ok: true, message: '' };
      }

      const res = await notificationsService.markAsRead(notificationId);
      if (res.ok) {
        const nowIso = new Date().toISOString();
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === notificationId
              ? { ...item, isRead: true, readAt: item.readAt ?? nowIso }
              : item
          )
        );
      }
      return res;
    },
    [notifications]
  );

  const markAllAsRead = useCallback(async () => {
    const res = await notificationsService.markAllAsRead();
    if (res.ok) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((item) =>
          item.isRead ? item : { ...item, isRead: true, readAt: item.readAt ?? nowIso }
        )
      );
    }
    return res;
  }, []);

  const deleteAllNotifications = useCallback(async () => {
    if (deleteAllInFlightRef.current) {
      return {
        ok: false,
        errorCode: 'UNKNOWN' as const,
        message: 'جارٍ حذف جميع الإشعارات حاليًا...',
      };
    }

    const requestUserId = activeUserIdRef.current;
    const preDeleteSnapshot = notificationsRef.current;

    deleteAllInFlightRef.current = true;
    setIsDeletingAll(true);

    try {
      const res = await notificationsService.deleteAllNotifications();

      if (activeUserIdRef.current !== requestUserId) {
        return res;
      }

      if (res.ok) {
        // Invalidate any pre-delete in-flight fetches so they cannot restore deleted rows
        dataEpochRef.current += 1;
        queuedSilentRefreshRef.current = false;

        setNotifications([]);
        setErrorMessage(null);
        setMigrationRequired(false);
        setViewState('empty');
        onAllNotificationsDeletedRef.current?.(preDeleteSnapshot);
      }

      return res;
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR' as const,
        message: 'تعذر الاتصال بالخادم لحذف الإشعارات. يرجى المحاولة مرة أخرى.',
      };
    } finally {
      deleteAllInFlightRef.current = false;
      setIsDeletingAll(false);
    }
  }, []);

  const reloadNotifications = useCallback(async () => {
    await loadNotifications({ silent: false });
  }, [loadNotifications]);

  const silentReloadNotifications = useCallback(async () => {
    await loadNotifications({ silent: true });
  }, [loadNotifications]);

  return {
    notifications,
    unreadCount,
    viewState,
    errorMessage,
    migrationRequired,
    realtimeStatus,
    isDeletingAll,
    reloadNotifications,
    silentReloadNotifications,
    markAsRead,
    markAllAsRead,
    deleteAllNotifications,
  };
}
