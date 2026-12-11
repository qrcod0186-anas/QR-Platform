import { useCallback, useMemo, useState } from 'react';
import { DEMO_CARDS } from '../services/demo/demoData';
import type { CardPrivacySettings, CardSummaryMetrics, QrCard } from '../types/card.types';
import type { AsyncViewState } from '../types/ui.types';

export function useCards() {
  const [cards, setCards] = useState<QrCard[]>(DEMO_CARDS);
  const [viewState, setViewState] = useState<AsyncViewState>('ready');

  const summary: CardSummaryMetrics = useMemo(() => {
    return cards.reduce<CardSummaryMetrics>(
      (acc, card) => {
        acc.total += 1;
        if (card.status === 'active') acc.active += 1;
        if (card.status === 'unactivated') acc.unactivated += 1;
        if (card.status === 'paused') acc.paused += 1;
        if (card.status === 'gifted') acc.gifted += 1;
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
    []
  );

  const toggleCardPauseLocal = useCallback((cardId: string) => {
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
  }, []);

  const simulateReload = useCallback(() => {
    setViewState('loading');
    window.setTimeout(() => {
      setViewState('ready');
    }, 600);
  }, []);

  return {
    cards,
    summary,
    viewState,
    setViewState,
    getCardById,
    toggleCardSettingLocal,
    toggleCardPauseLocal,
    simulateReload,
  };
}
