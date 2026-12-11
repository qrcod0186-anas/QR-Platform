import { useCallback, useState } from 'react';
import { authService } from '../services/auth/authService';
import { DEMO_USER_PROFILE } from '../services/demo/demoData';
import type {
  AuthMode,
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from '../types/user.types';

export function useAuth() {
  const [authMode, setAuthMode] = useState<AuthMode>('unauthenticated');
  const [demoUser, setDemoUser] = useState<UserProfile | null>(null);
  const [authFeedback, setAuthFeedback] = useState<{
    type: 'info' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearFeedback = useCallback(() => {
    setAuthFeedback(null);
  }, []);

  const attemptSignIn = useCallback(async (payload: LoginPayload) => {
    setIsSubmitting(true);
    const result = await authService.signIn(payload);
    setIsSubmitting(false);
    setAuthFeedback({
      type: 'info',
      message: result.message,
    });
    return result;
  }, []);

  const attemptSignUp = useCallback(async (payload: RegisterPayload) => {
    setIsSubmitting(true);
    const result = await authService.signUp(payload);
    setIsSubmitting(false);
    setAuthFeedback({
      type: 'info',
      message: result.message,
    });
    return result;
  }, []);

  const attemptPasswordReset = useCallback(async (payload: ForgotPasswordPayload) => {
    setIsSubmitting(true);
    const result = await authService.requestPasswordReset(payload);
    setIsSubmitting(false);
    setAuthFeedback({
      type: 'info',
      message: result.message,
    });
    return result;
  }, []);

  const enterDemoPreview = useCallback(() => {
    setAuthMode('demo_preview');
    setDemoUser(DEMO_USER_PROFILE);
    setAuthFeedback(null);
  }, []);

  const exitDemoPreview = useCallback(async () => {
    await authService.signOut();
    setAuthMode('unauthenticated');
    setDemoUser(null);
    setAuthFeedback(null);
  }, []);

  return {
    authMode,
    isBackendConnected: authService.isConnected,
    user: demoUser,
    isSubmitting,
    authFeedback,
    clearFeedback,
    attemptSignIn,
    attemptSignUp,
    attemptPasswordReset,
    enterDemoPreview,
    exitDemoPreview,
  };
}
