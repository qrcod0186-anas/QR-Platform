import { useCallback, useEffect, useRef, useState } from 'react';
import { databaseService } from '../services/database/databaseService';
import type { CarAlertTypeCatalogItem } from '../types/card.types';

export type CarAlertTypesStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export function useCarAlertTypes(enabled = true) {
  const [alertTypes, setAlertTypes] = useState<CarAlertTypeCatalogItem[]>([]);
  const [status, setStatus] = useState<CarAlertTypesStatus>(enabled ? 'loading' : 'idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadAlertTypes = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('loading');
    setErrorMessage(null);

    try {
      const result = await databaseService.fetchCarAlertTypes();
      if (!mountedRef.current) return;

      if (result.ok) {
        const items = result.data ?? [];
        setAlertTypes(items);
        setStatus(items.length === 0 ? 'empty' : 'ready');
        setErrorMessage(null);
      } else {
        setErrorMessage(
          result.message || 'تعذر تحميل أنواع التنبيهات حاليًا. يرجى المحاولة مرة أخرى.'
        );
        setStatus('error');
      }
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage('تعذر الاتصال بالخادم لتحميل أنواع التنبيهات.');
      setStatus('error');
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (enabled) {
      void loadAlertTypes();
    }
  }, [enabled, loadAlertTypes]);

  return {
    alertTypes,
    status,
    errorMessage,
    reloadAlertTypes: loadAlertTypes,
  };
}
