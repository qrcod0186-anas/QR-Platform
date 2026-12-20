import { useCallback, useEffect, useState } from 'react';
import { databaseService } from '../services/database/databaseService';
import type { PersonalCardProfile } from '../types/card.types';

export type PersonalCardProfileStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export function usePersonalCardProfile(cardId: string | undefined, enabled: boolean) {
  const [profile, setProfile] = useState<PersonalCardProfile | null>(null);
  const [status, setStatus] = useState<PersonalCardProfileStatus>(
    enabled && cardId ? 'loading' : 'idle'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!enabled || !cardId) {
      setProfile(null);
      setStatus('idle');
      setErrorMessage(null);
      return;
    }

    setStatus('loading');
    setErrorMessage(null);

    const res = await databaseService.fetchPersonalCardProfile(cardId);
    if (!res.ok) {
      setProfile(null);
      setErrorMessage(res.message);
      setStatus('error');
      return;
    }

    if (!res.data) {
      setProfile(null);
      setStatus('missing');
      return;
    }

    setProfile(res.data);
    setStatus('ready');
  }, [cardId, enabled]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  return {
    profile,
    status,
    errorMessage,
    reloadProfile: loadProfile,
  };
}
