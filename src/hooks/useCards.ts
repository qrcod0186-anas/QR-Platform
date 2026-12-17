import { useCallback, useEffect, useMemo, useState } from 'react';
import { databaseService } from '../services/database/databaseService';
import { DEMO_CARDS } from '../services/demo/demoData';
import type { CardPrivacySettings, CardSummaryMetrics, QrCard } from '../types/card.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';

export function useCards(authMode: AuthMode) {
  const [cards, setCards] = useState<QrCard[]>([]);
  const [viewState, setViewState] = useState<AsyncViewState>('ready');
  const [cardsErrorMessage, setCardsErrorMessage] = useState<string | null>(null);

  const loadRealCards = useCallback(async () => {
    setViewState('loading');
    setCardsErrorMessage(null);

    const result = await databaseService.fetchOwnedCards();
    if (result.ok) {
      const nextCards = result.data ?? [];
      setCards(nextCards);
      setViewState(nextCards.length === 0 ? 'empty' : 'ready');
      return;
    }

    setCards([]);
    setCardsErrorMessage(result.message);
    setViewState('error');
  }, []);

  useEffect(() => {
    if (authMode === 'demo_preview') {
      setCards(DEMO_CARDS);
      setCardsErrorMessage(null);
      setViewState('ready');
      return;
    }

    if (authMode === 'authenticated') {
      void loadRealCards();
      return;
    }

    setCards([]);
    setCardsErrorMessage(null);
    setViewState('ready');
  }, [authMode, loadRealCards]);

  const summary: CardSummaryMetrics = useMemo(() => {
    return cards.reduce<CardSummaryMetrics>(
      (acc, card) => {
        acc.total += 1;
        if (card.status === 'active') {
          acc.active += 1;
        } else if (card.status === 'unactivated' || card.status === 'inactive') {
          acc.unactivated += 1;
        } else if (card.status === 'gifted') {
          acc.gifted += 1;
        } else {
          acc.paused += 1;
        }
        return acc;
      },
      { total: 0, active: 0, unactivated: 0, paused: 0, gifted: 0 }
    );
  }, [cards]);

  const getCardById = useCallback(
    (cardId: string | null): QrCard | undefined => {
      if (!cardId) return undefined;
      return cards.find((c) => c.id === cardId);
    },
    [cards]
  );

  const toggleCardSettingLocal = useCallback(
    (cardId: string, key: keyof CardPrivacySettings) => {
      if (authMode !== 'demo_preview') {
        return;
      }
      setCards((prev) =>
        prev.map((card) => {
          if (card.id !== cardId) return card;
          return {
            ...card,
            settings: {
              ...card.settings,
              [key]: !card.settings[key],
            },
          };
        })
      );
    },
    [authMode]
  );

  const toggleCardPauseLocal = useCallback(
    (cardId: string) => {
      if (authMode !== 'demo_preview') {
        return;
      }
      setCards((prev) =>
        prev.map((card) => {
          if (card.id !== cardId) return card;
          if (card.status === 'active') {
            return { ...card, status: 'paused' };
          }
          if (card.status === 'paused') {
            return { ...card, status: 'active' };
          }
          return card;
        })
      );
    },
    [authMode]
  );

  const reloadCards = useCallback(() => {
    if (authMode === 'demo_preview') {
      setViewState('loading');
      window.setTimeout(() => {
        setViewState('ready');
      }, 600);
      return;
    }

    if (authMode === 'authenticated') {
      void loadRealCards();
    }
  }, [authMode, loadRealCards]);

  return {
    cards,
    summary,
    viewState,
    cardsErrorMessage,
    setViewState,
    getCardById,
    toggleCardSettingLocal,
    toggleCardPauseLocal,
    reloadCards,
  };
}
