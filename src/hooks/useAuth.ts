import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { useCallback, useEffect, useState } from 'react';
import { authService } from '../services/auth/authService';
import {
  PUSH_DISABLE_TIMEOUT_MS,
  pushNotificationsService,
} from '../services/notifications/pushNotificationsService';
import { deviceService } from '../services/platform/deviceService';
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

/**
 * Coordinates sign-out so push device deactivation runs BEFORE the Supabase
 * session is ended, bounded by the single shared PUSH_DISABLE_TIMEOUT_MS deadline.
 * Failures or timeouts never block sign-out.
 */
export async function performSignOutWithPushDisable(
  disableDevice: () => Promise<void>,
  performAuthSignOut: () => Promise<unknown>,
  timeoutMs = PUSH_DISABLE_TIMEOUT_MS
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      disableDevice(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // Sign-out must never fail because of push token deactivation
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
  await performAuthSignOut();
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

      setAuthMode('unauthenticated');
      setUser(null);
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

    const initializeSession = async () => {
      if (typeof window !== 'undefined') {
        const currentUrl = window.location.href;
        const hasOAuthParams =
          currentUrl.includes('code=') ||
          currentUrl.includes('error=') ||
          currentUrl.includes('access_token=');
        if (hasOAuthParams) {
          const oauthResult = await authService.handleOAuthCallbackUrl(currentUrl);
          if (active) {
            if (oauthResult.ok && oauthResult.data) {
              setAuthMode('authenticated');
              setUser(oauthResult.data);
              setSessionErrorMessage(null);
              setAuthFeedback(null);
            } else if (!oauthResult.ok) {
              setAuthFeedback({
                type: oauthResult.errorCode === 'OAUTH_CANCELLED' ? 'info' : 'error',
                message: oauthResult.message,
              });
            }
          }
          try {
            window.history.replaceState({}, document.title, window.location.pathname);
          } catch {
            // Ignore history restrictions
          }
        }
      }

      const snapshot = await authService.getCurrentSessionState();
      if (active) {
        applySessionSnapshot(snapshot);
      }
    };

    void initializeSession();

    const unsubscribe = authService.subscribeToAuthChanges((snapshot) => {
      if (!active) return;
      applySessionSnapshot(snapshot);
    });

    let removeAppUrlListener: (() => void) | undefined;
    if (deviceService.runtime === 'capacitor_android') {
      void App.addListener('appUrlOpen', (event) => {
        if (!active || !event.url) return;
        if (!event.url.startsWith('com.manas.qreza://auth-callback')) {
          return;
        }
        void Browser.close().catch(() => {});
        setIsSubmitting(true);
        void authService.handleOAuthCallbackUrl(event.url).then((result) => {
          if (!active) return;
          setIsSubmitting(false);
          if (result.ok && result.data) {
            setAuthMode('authenticated');
            setUser(result.data);
            setSessionErrorMessage(null);
            setAuthFeedback(null);
          } else {
            setAuthFeedback({
              type: result.errorCode === 'OAUTH_CANCELLED' ? 'info' : 'error',
              message: result.message,
            });
          }
        });
      }).then((handle) => {
        removeAppUrlListener = () => {
          void handle.remove();
        };
      });
    }

    return () => {
      active = false;
      unsubscribe();
      removeAppUrlListener?.();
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

  const attemptGoogleSignIn = useCallback(async () => {
    setIsSubmitting(true);
    setAuthFeedback(null);
    const result = await authService.signInWithGoogle();
    setIsSubmitting(false);

    if (!result.ok) {
      setAuthFeedback({
        type:
          result.errorCode === 'ENV_NOT_CONFIGURED' || result.errorCode === 'OAUTH_ERROR'
            ? 'warning'
            : 'error',
        message: result.message,
      });
    }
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

  const refreshProfile = useCallback(async () => {
    const snapshot = await authService.getCurrentSessionState();
    applySessionSnapshot(snapshot);
  }, [applySessionSnapshot]);

  const signOut = useCallback(async () => {
    await performSignOutWithPushDisable(
      () => pushNotificationsService.disableCurrentDevice(user?.id),
      () => authService.signOut(),
      PUSH_DISABLE_TIMEOUT_MS
    );
    setAuthMode('unauthenticated');
    setUser(null);
    setSessionErrorMessage(null);
    setAuthFeedback(null);
  }, [user?.id]);

  const clearLocalSessionAfterAccountDeletion = useCallback(async () => {
    try {
      await pushNotificationsService.stop();
    } catch {
      // Ignore push listener cleanup errors after deletion
    }
    try {
      await authService.signOut();
    } catch {
      // Auth user is already deleted on backend
    }
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {
      // Ignore storage access errors
    }
    setAuthMode('unauthenticated');
    setUser(null);
    setSessionErrorMessage(null);
    setAuthFeedback({
      type: 'info',
      message: 'تم حذف حسابك نهائيًا وإيقاف جميع الكروت المرتبطة به.',
    });
  }, []);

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
    refreshProfile,
    attemptSignIn,
    attemptGoogleSignIn,
    attemptSignUp,
    attemptPasswordReset,
    signOut,
    clearLocalSessionAfterAccountDeletion,
  };
}
