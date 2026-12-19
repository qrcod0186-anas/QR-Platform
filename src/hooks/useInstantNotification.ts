import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearAllInstantNotifications,
  createInstantNotificationState,
  dismissActiveInstantNotification,
  ingestForegroundPushNotification,
  ingestRealtimeNotificationPayload,
  reconcileNotificationsSnapshot,
  resolveInstantNotificationCardAction,
  syncMarkReadInInstantQueue,
  type ForegroundPushNotificationPreview,
  type InstantNotificationRealtimePayload,
  type InstantNotificationState,
} from '../utils/instantNotificationQueue';
import type { PushNotificationRouteTarget } from '../services/notifications/pushNotificationsService';
import type { QrCard } from '../types/card.types';
import type { AppRoute } from '../types/navigation.types';
import type { OwnerNotification } from '../types/service.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';

interface UseInstantNotificationOptions {
  authMode: AuthMode;
  userId?: string;
  notifications: OwnerNotification[];
  cards: QrCard[];
  cardsViewState: AsyncViewState;
  onMarkAsRead: (notificationId: string) => Promise<{ ok: boolean; message: string }>;
  onNavigateApp: (route: AppRoute) => void;
  onOpenCardDetails: (cardId: string) => void;
}

export function useInstantNotification({
  authMode,
  userId,
  notifications,
  cards,
  cardsViewState,
  onMarkAsRead,
  onNavigateApp,
  onOpenCardDetails,
}: UseInstantNotificationOptions) {
  const [queueState, setQueueState] = useState<InstantNotificationState>(() =>
    createInstantNotificationState(null)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeUserIdRef = useRef<string | undefined>(undefined);
  const notificationsRef = useRef<OwnerNotification[]>(notifications);
  const cardsRef = useRef<QrCard[]>(cards);
  const cardsViewStateRef = useRef<AsyncViewState>(cardsViewState);
  const pendingCardNavRef = useRef<{ cardId: string | null } | null>(null);
  const actionInFlightRef = useRef(false);

  notificationsRef.current = notifications;
  cardsRef.current = cards;
  cardsViewStateRef.current = cardsViewState;

  // Strictly reset state whenever user signs out or switches accounts
  useEffect(() => {
    const cleanUserId = authMode === 'authenticated' ? userId?.trim() : undefined;
    if (activeUserIdRef.current !== cleanUserId) {
      activeUserIdRef.current = cleanUserId;
      pendingCardNavRef.current = null;
      actionInFlightRef.current = false;
      setIsSubmitting(false);
      setActionError(null);
      setQueueState(createInstantNotificationState(cleanUserId ?? null));
    }
  }, [authMode, userId]);

  // Complete deferred card ownership verification once cards finish loading
  useEffect(() => {
    if (authMode !== 'authenticated' || !userId) return;
    if (!pendingCardNavRef.current) return;
    if (cardsViewState === 'loading') return;

    const pending = pendingCardNavRef.current;
    pendingCardNavRef.current = null;

    const resolution = resolveInstantNotificationCardAction(
      { cardId: pending.cardId },
      cards
    );
    if (resolution.action === 'card_details') {
      onOpenCardDetails(resolution.cardId);
    } else {
      onNavigateApp('notifications');
    }
  }, [authMode, userId, cards, cardsViewState, onNavigateApp, onOpenCardDetails]);

  const handleNotificationsLoaded = useCallback((list: OwnerNotification[]) => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    setQueueState((prev) => reconcileNotificationsSnapshot(prev, list, uid));
  }, []);

  const handleRealtimePayload = useCallback(
    (payload: InstantNotificationRealtimePayload) => {
      const uid = activeUserIdRef.current;
      if (!uid) return;
      setQueueState((prev) => ingestRealtimeNotificationPayload(prev, payload, uid));
    },
    []
  );

  const handleForegroundPush = useCallback(
    (
      target: PushNotificationRouteTarget,
      preview?: ForegroundPushNotificationPreview
    ) => {
      const uid = activeUserIdRef.current;
      if (!uid) return;
      setQueueState((prev) =>
        ingestForegroundPushNotification(
          prev,
          target,
          preview,
          notificationsRef.current,
          uid
        )
      );
    },
    []
  );

  const dismissNotification = useCallback(() => {
    if (actionInFlightRef.current) return;
    setActionError(null);
    setQueueState((prev) => dismissActiveInstantNotification(prev));
  }, []);

  const acknowledgeNotification = useCallback(async () => {
    const active = queueState.activeNotification;
    if (!active || actionInFlightRef.current) return;

    actionInFlightRef.current = true;
    setIsSubmitting(true);
    setActionError(null);

    try {
      const res = await onMarkAsRead(active.id);
      if (!res.ok) {
        // Never pretend the notification became read on failure
        setActionError(res.message || 'تعذر تحديد الإشعار كمقروء. حاول مرة أخرى.');
        return;
      }

      setQueueState((prev) => {
        const synced = syncMarkReadInInstantQueue(prev, active.id);
        return synced.activeNotification?.id === active.id
          ? dismissActiveInstantNotification(synced)
          : synced;
      });
    } catch {
      setActionError('تعذر الاتصال بالخادم لتحديث حالة القراءة.');
    } finally {
      actionInFlightRef.current = false;
      setIsSubmitting(false);
    }
  }, [queueState.activeNotification, onMarkAsRead]);

  const openNotificationCard = useCallback(async () => {
    const active = queueState.activeNotification;
    if (!active || actionInFlightRef.current) return;

    actionInFlightRef.current = true;
    setIsSubmitting(true);
    setActionError(null);

    try {
      const res = await onMarkAsRead(active.id);
      if (!res.ok) {
        // Never claim the notification was marked read if the DB update failed
        setActionError(res.message || 'تعذر تحديد الإشعار كمقروء. حاول مرة أخرى.');
        return;
      }

      const targetCardId = active.cardId ?? null;

      setQueueState((prev) => {
        const synced = syncMarkReadInInstantQueue(prev, active.id);
        return synced.activeNotification?.id === active.id
          ? dismissActiveInstantNotification(synced)
          : synced;
      });

      if (targetCardId && cardsViewStateRef.current === 'loading') {
        pendingCardNavRef.current = { cardId: targetCardId };
        return;
      }

      const resolution = resolveInstantNotificationCardAction(
        { cardId: targetCardId },
        cardsRef.current
      );
      if (resolution.action === 'card_details') {
        onOpenCardDetails(resolution.cardId);
      } else {
        onNavigateApp('notifications');
      }
    } catch {
      setActionError('تعذر الاتصال بالخادم لتحديث حالة القراءة.');
    } finally {
      actionInFlightRef.current = false;
      setIsSubmitting(false);
    }
  }, [queueState.activeNotification, onMarkAsRead, onOpenCardDetails, onNavigateApp]);

  const clearAllNotifications = useCallback(
    (deletedNotifications?: OwnerNotification[]) => {
      pendingCardNavRef.current = null;
      actionInFlightRef.current = false;
      setIsSubmitting(false);
      setActionError(null);

      const currentItems = notificationsRef.current;
      const providedItems = deletedNotifications ?? [];
      const deletedIds = Array.from(
        new Set([
          ...currentItems.map((item) => item.id),
          ...providedItems.map((item) => item.id),
        ])
      );
      const deletedCreatedAts = [
        ...currentItems.map((item) => item.createdAt),
        ...providedItems.map((item) => item.createdAt),
      ];

      setQueueState((prev) =>
        clearAllInstantNotifications(prev, { deletedIds, deletedCreatedAts })
      );
    },
    []
  );

  return {
    activeNotification: queueState.activeNotification,
    queuedCount: queueState.pendingQueue.length,
    isSubmitting,
    actionError,
    handleNotificationsLoaded,
    handleRealtimePayload,
    handleForegroundPush,
    acknowledgeNotification,
    openNotificationCard,
    dismissNotification,
    clearAllNotifications,
  };
}
