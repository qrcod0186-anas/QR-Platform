import { useCallback, useEffect, useState } from 'react';
import { authService } from '../services/auth/authService';
import { DEMO_USER_PROFILE } from '../services/demo/demoData';
import type {
  AuthMode,
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from '../types/user.types';

export interface AuthFeedback {
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export function useAuth() {
  const [authMode, setAuthMode] = useState<AuthMode>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [sessionErrorMessage, setSessionErrorMessage] = useState<string | null>(null);
  const [authFeedback, setAuthFeedback] = useState<AuthFeedback | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const applySessionSnapshot = useCallback(
    (snapshot: Awaited<ReturnType<typeof authService.getCurrentSessionState>>) => {
      if (snapshot.status === 'authenticated' && snapshot.user) {
        setAuthMode('authenticated');
        setUser(snapshot.user);
        setSessionErrorMessage(null);
        setAuthFeedback(null);
        return;
      }

      if (snapshot.status === 'inactive_account') {
        setAuthMode('inactive_account');
        setUser(snapshot.user);
        setSessionErrorMessage(
          snapshot.message ??
            'حسابك غير نشط حاليًا أو ملف الحساب غير مكتمل في قاعدة البيانات.'
        );
        return;
      }

      if (snapshot.status === 'connection_error') {
        setAuthMode('connection_error');
        setUser(null);
        setSessionErrorMessage(
          snapshot.message ?? 'تعذر الاتصال بخادم المصادقة للتحقق من الجلسة.'
        );
        return;
      }

      setAuthMode((prev) => (prev === 'demo_preview' ? 'demo_preview' : 'unauthenticated'));
      setUser((prev) => (prev?.isDemoData ? prev : null));
      setSessionErrorMessage(null);
    },
    []
  );

  const restoreSession = useCallback(async () => {
    setAuthMode('loading');
    const snapshot = await authService.getCurrentSessionState();
    applySessionSnapshot(snapshot);
  }, [applySessionSnapshot]);

  useEffect(() => {
    let active = true;

    void authService.getCurrentSessionState().then((snapshot) => {
      if (active) {
        applySessionSnapshot(snapshot);
      }
    });

    const unsubscribe = authService.subscribeToAuthChanges((snapshot) => {
      if (!active) return;
      setAuthMode((currentMode) => {
        if (currentMode === 'demo_preview' && snapshot.status === 'unauthenticated') {
          return currentMode;
        }
        return currentMode;
      });
      if (snapshot.status !== 'unauthenticated') {
        applySessionSnapshot(snapshot);
      } else {
        setAuthMode((prev) => (prev === 'demo_preview' ? 'demo_preview' : 'unauthenticated'));
        setUser((prev) => (prev?.isDemoData ? prev : null));
        setSessionErrorMessage(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [applySessionSnapshot]);

  const clearFeedback = useCallback(() => {
    setAuthFeedback(null);
  }, []);

  const attemptSignIn = useCallback(async (payload: LoginPayload) => {
    setIsSubmitting(true);
    setAuthFeedback(null);
    const result = await authService.signIn(payload);
    setIsSubmitting(false);

    if (result.ok && result.data) {
      setAuthMode('authenticated');
      setUser(result.data);
      setSessionErrorMessage(null);
      setAuthFeedback(null);
      return result;
    }

    if (
      result.errorCode === 'ACCOUNT_INACTIVE' ||
      result.errorCode === 'PROFILE_NOT_FOUND' ||
      result.errorCode === 'PROFILE_ACCESS_DENIED' ||
      result.errorCode === 'PROFILE_QUERY_ERROR'
    ) {
      setAuthMode('inactive_account');
      setSessionErrorMessage(result.message);
      return result;
    }

    setAuthFeedback({
      type: result.errorCode === 'ENV_NOT_CONFIGURED' ? 'warning' : 'error',
      message: result.message,
    });
    return result;
  }, []);

  const attemptSignUp = useCallback(async (payload: RegisterPayload) => {
    setIsSubmitting(true);
    setAuthFeedback(null);
    const result = await authService.signUp(payload);
    setIsSubmitting(false);

    if (result.ok && result.requiresEmailConfirmation) {
      setAuthFeedback({
        type: 'success',
        message: result.message,
      });
      return result;
    }

    if (result.ok && result.data) {
      setAuthMode('authenticated');
      setUser(result.data);
      setSessionErrorMessage(null);
      setAuthFeedback(null);
      return result;
    }

    if (
      result.errorCode === 'ACCOUNT_INACTIVE' ||
      result.errorCode === 'PROFILE_NOT_FOUND' ||
      result.errorCode === 'PROFILE_ACCESS_DENIED' ||
      result.errorCode === 'PROFILE_QUERY_ERROR'
    ) {
      setAuthMode('inactive_account');
      setSessionErrorMessage(result.message);
      return result;
    }

    setAuthFeedback({
      type: result.errorCode === 'ENV_NOT_CONFIGURED' ? 'warning' : 'error',
      message: result.message,
    });
    return result;
  }, []);

  const attemptPasswordReset = useCallback(async (payload: ForgotPasswordPayload) => {
    setIsSubmitting(true);
    setAuthFeedback(null);
    const result = await authService.requestPasswordReset(payload);
    setIsSubmitting(false);

    setAuthFeedback({
      type: result.ok
        ? 'success'
        : result.errorCode === 'ENV_NOT_CONFIGURED'
          ? 'warning'
          : 'error',
      message: result.message,
    });
    return result;
  }, []);

  const enterDemoPreview = useCallback(() => {
    setAuthMode('demo_preview');
    setUser(DEMO_USER_PROFILE);
    setSessionErrorMessage(null);
    setAuthFeedback(null);
  }, []);

  const signOutOrExitDemo = useCallback(async () => {
    if (authMode !== 'demo_preview') {
      await authService.signOut();
    }
    setAuthMode('unauthenticated');
    setUser(null);
    setSessionErrorMessage(null);
    setAuthFeedback(null);
  }, [authMode]);

  return {
    authMode,
    isSupabaseConfigured: authService.isConfigured,
    configErrorMessage: authService.configErrorMessage,
    user,
    sessionErrorMessage,
    isSubmitting,
    authFeedback,
    clearFeedback,
    restoreSession,
    attemptSignIn,
    attemptSignUp,
    attemptPasswordReset,
    enterDemoPreview,
    signOutOrExitDemo,
  };
}
