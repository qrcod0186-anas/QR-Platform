import { useCallback, useState } from 'react';
import type { NavigationState, RouteName } from '../types/navigation.types';

export function useNavigation(initialRoute: RouteName = 'welcome') {
  const [navState, setNavState] = useState<NavigationState>({
    currentRoute: initialRoute,
    selectedCardId: null,
    history: [initialRoute],
  });

  const navigate = useCallback((route: RouteName, cardId?: string) => {
    setNavState((prev) => ({
      currentRoute: route,
      selectedCardId: cardId !== undefined ? cardId : prev.selectedCardId,
      history: [...prev.history.slice(-15), route],
    }));
  }, []);

  const openCardDetails = useCallback((cardId: string) => {
    setNavState((prev) => ({
      currentRoute: 'card_details',
      selectedCardId: cardId,
      history: [...prev.history.slice(-15), 'card_details'],
    }));
  }, []);

  const goBack = useCallback(() => {
    setNavState((prev) => {
      if (prev.history.length <= 1) {
        return prev;
      }
      const nextHistory = prev.history.slice(0, -1);
      const targetRoute = nextHistory[nextHistory.length - 1] ?? 'home';
      return {
        ...prev,
        currentRoute: targetRoute,
        history: nextHistory,
      };
    });
  }, []);

  return {
    currentRoute: navState.currentRoute,
    selectedCardId: navState.selectedCardId,
    canGoBack: navState.history.length > 1,
    navigate,
    openCardDetails,
    goBack,
  };
}
