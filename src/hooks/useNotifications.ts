import { useCallback, useEffect, useMemo, useState } from 'react';
import { notificationsService } from '../services/notifications/notificationsService';
import { supabase } from '../services/supabase/supabaseClient';
import type { OwnerNotification } from '../types/service.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';

export function useNotifications(authMode: AuthMode, userId?: string) {
  const [notifications, setNotifications] = useState<OwnerNotification[]>([]);
  const [viewState, setViewState] = useState<AsyncViewState>('ready');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);

  const loadNotifications = useCallback(async () => {
    setViewState('loading');
    setErrorMessage(null);
    setMigrationRequired(false);

    const result = await notificationsService.fetchNotifications();
    if (result.ok) {
      const list = result.data ?? [];
      setNotifications(list);
      setViewState(list.length === 0 ? 'empty' : 'ready');
      return;
    }

    setNotifications([]);
    setMigrationRequired(result.errorCode === 'MIGRATION_REQUIRED');
    setErrorMessage(result.message);
    setViewState('error');
  }, []);

  useEffect(() => {
    if (authMode !== 'authenticated' || !userId) {
      setNotifications([]);
      setViewState('ready');
      setErrorMessage(null);
      setMigrationRequired(false);
      return;
    }

    void loadNotifications();

    const client = supabase;
    if (!client) {
      return;
    }

    const channel = client
      .channel(`owner_notifications_${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'owner_notifications',
        },
        () => {
          void loadNotifications();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [authMode, userId, loadNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead).length,
    [notifications]
  );

  const markAsRead = useCallback(async (notificationId: string) => {
    const target = notifications.find((n) => n.id === notificationId);
    if (!target || target.isRead) {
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
  }, [notifications]);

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

  return {
    notifications,
    unreadCount,
    viewState,
    errorMessage,
    migrationRequired,
    reloadNotifications: loadNotifications,
    markAsRead,
    markAllAsRead,
  };
}
