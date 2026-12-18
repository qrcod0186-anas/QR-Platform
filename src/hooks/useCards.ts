import { useCallback, useEffect, useMemo, useState } from 'react';
import { databaseService } from '../services/database/databaseService';
import type { CardSummaryMetrics, QrCard } from '../types/card.types';
import type { AsyncViewState } from '../types/ui.types';
import type { AuthMode } from '../types/user.types';
import { resolveEffectiveCardStatus } from '../utils/formatters';

export function useCards(authMode: AuthMode) {
  const [cards, setCards] = useState<QrCard[]>([]);
  const [viewState, setViewState] = useState<AsyncViewState>('ready');
  const [cardsErrorMessage, setCardsErrorMessage] = useState<string | null>(null);

  const loadRealCards = useCallback(async (): Promise<boolean> => {
    setViewState('loading');
    setCardsErrorMessage(null);

    const result = await databaseService.fetchOwnedCards();
    if (result.ok) {
      const nextCards = (result.data ?? []).filter(
        (c) => c.status !== 'transferred' && c.status !== 'relinquished'
      );
      setCards(nextCards);
      setViewState(nextCards.length === 0 ? 'empty' : 'ready');
      return true;
    }

    setCards([]);
    setCardsErrorMessage(result.message);
    setViewState('error');
    return false;
  }, []);

  useEffect(() => {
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
        const effective = resolveEffectiveCardStatus(card);
        if (effective === 'transferred' || effective === 'relinquished') {
          return acc;
        }
        acc.total += 1;

        if (effective === 'active') {
          acc.active += 1;
        } else if (effective === 'pending_activation') {
          acc.pendingActivation += 1;
          acc.unactivated += 1;
        } else if (effective === 'unactivated' || effective === 'inactive') {
          acc.unactivated += 1;
        } else if (effective === 'user_paused' || effective === 'paused') {
          acc.userPaused += 1;
          acc.paused += 1;
        } else if (effective === 'admin_suspended' || effective === 'suspended' || effective === 'revoked') {
          acc.adminSuspended += 1;
          acc.paused += 1;
        } else if (effective === 'deactivated') {
          acc.deactivated += 1;
        } else if (effective === 'gifted') {
          acc.gifted += 1;
        } else {
          acc.paused += 1;
        }
        return acc;
      },
      {
        total: 0,
        active: 0,
        unactivated: 0,
        pendingActivation: 0,
        userPaused: 0,
        adminSuspended: 0,
        deactivated: 0,
        paused: 0,
        gifted: 0,
      }
    );
  }, [cards]);

  const getCardById = useCallback(
    (cardId: string | null): QrCard | undefined => {
      if (!cardId) return undefined;
      return cards.find((c) => c.id === cardId);
    },
    [cards]
  );

  const reloadCards = useCallback(async (): Promise<boolean> => {
    if (authMode === 'authenticated') {
      return await loadRealCards();
    }
    return false;
  }, [authMode, loadRealCards]);

  return {
    cards,
    summary,
    viewState,
    cardsErrorMessage,
    getCardById,
    reloadCards,
  };
}
