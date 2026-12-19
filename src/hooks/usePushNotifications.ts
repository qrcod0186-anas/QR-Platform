import { useCallback, useEffect, useRef } from 'react';
import {
  pushNotificationsService,
  type ForegroundPushPreview,
  type PushNotificationRouteTarget,
} from '../services/notifications/pushNotificationsService';
import type { QrCard } from '../types/card.types';
import type { AppRoute } from '../types/navigation.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';

interface UsePushNotificationsOptions {
  authMode: AuthMode;
  userId?: string;
  cards: QrCard[];
  cardsViewState: AsyncViewState;
  onRefreshNotifications: () => Promise<void>;
  onForegroundNotification?: (
    target: PushNotificationRouteTarget,
    preview?: ForegroundPushPreview
  ) => void;
  onNavigateApp: (route: AppRoute) => void;
  onOpenCardDetails: (cardId: string) => void;
}

/**
 * Pure helper that resolves a validated push target against the authenticated
 * owner's currently loaded cards. Never grants access based on notification text
 * or arbitrary IDs missing from the owner's RLS-fetched card list.
 */
export function resolveAuthorizedPushNavigation(
  target: PushNotificationRouteTarget,
  ownedCards: Array<{ id: string }>
): { action: 'card_details'; cardId: string } | { action: 'notifications' } {
  if (target.route === 'card_details' && target.cardId) {
    const ownsCard = ownedCards.some((card) => card.id === target.cardId);
    if (ownsCard) {
      return { action: 'card_details', cardId: target.cardId };
    }
  }
  return { action: 'notifications' };
}

export function usePushNotifications({
  authMode,
  userId,
  cards,
  cardsViewState,
  onRefreshNotifications,
  onForegroundNotification,
  onNavigateApp,
  onOpenCardDetails,
}: UsePushNotificationsOptions) {
  const pendingTargetRef = useRef<PushNotificationRouteTarget | null>(null);
  const cardsRef = useRef(cards);
  const cardsViewStateRef = useRef(cardsViewState);
  const onRefreshRef = useRef(onRefreshNotifications);
  const onForegroundRef = useRef(onForegroundNotification);
  const onNavigateRef = useRef(onNavigateApp);
  const onOpenCardRef = useRef(onOpenCardDetails);

  cardsRef.current = cards;
  cardsViewStateRef.current = cardsViewState;
  onRefreshRef.current = onRefreshNotifications;
  onForegroundRef.current = onForegroundNotification;
  onNavigateRef.current = onNavigateApp;
  onOpenCardRef.current = onOpenCardDetails;

  const dispatchTarget = useCallback((target: PushNotificationRouteTarget) => {
    void onRefreshRef.current();

    if (
      target.route === 'card_details' &&
      target.cardId &&
      cardsViewStateRef.current === 'loading'
    ) {
      pendingTargetRef.current = target;
      return;
    }

    const resolution = resolveAuthorizedPushNavigation(target, cardsRef.current);
    pendingTargetRef.current = null;

    if (resolution.action === 'card_details') {
      onOpenCardRef.current(resolution.cardId);
    } else {
      onNavigateRef.current('notifications');
    }
  }, []);

  useEffect(() => {
    if (authMode !== 'authenticated' || !userId) {
      pendingTargetRef.current = null;
      void pushNotificationsService.stop();
      return;
    }

    void pushNotificationsService.start(userId, {
      onForegroundNotification: (target, preview) => {
        onForegroundRef.current?.(target, preview);
        void onRefreshRef.current();
      },
      onNotificationOpened: (target) => {
        dispatchTarget(target);
      },
    });

    return () => {
      void pushNotificationsService.stop();
    };
  }, [authMode, userId, dispatchTarget]);

  // Flush deferred push tap navigation once owned cards finish loading
  useEffect(() => {
    if (authMode !== 'authenticated' || !userId) return;
    if (!pendingTargetRef.current) return;
    if (cardsViewState === 'loading') return;

    const target = pendingTargetRef.current;
    pendingTargetRef.current = null;
    const resolution = resolveAuthorizedPushNavigation(target, cards);

    if (resolution.action === 'card_details') {
      onOpenCardDetails(resolution.cardId);
    } else {
      onNavigateApp('notifications');
    }
  }, [authMode, userId, cards, cardsViewState, onNavigateApp, onOpenCardDetails]);
}
