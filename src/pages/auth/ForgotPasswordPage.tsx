import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import type { AuthFeedback } from '../../hooks/useAuth';
import { AuthLayout } from '../../layouts/AuthLayout';
import type { AuthRoute } from '../../types/navigation.types';
import type { ForgotPasswordPayload } from '../../types/user.types';
import { isValidEmail } from '../../utils/validators';

interface ForgotPasswordPageProps {
  isSubmitting: boolean;
  isSupabaseConfigured: boolean;
  configErrorMessage: string | null;
  authFeedback: AuthFeedback | null;
  onSubmitRecovery: (payload: ForgotPasswordPayload) => Promise<unknown>;
  onNavigateAuth: (route: AuthRoute) => void;
  onClearFeedback: () => void;
}

export const ForgotPasswordPage: React.FC<ForgotPasswordPageProps> = ({
  isSubmitting,
  isSupabaseConfigured,
  configErrorMessage,
  authFeedback,
  onSubmitRecovery,
  onNavigateAuth,
  onClearFeedback,
}) => {
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setEmailError('يرجى إدخال بريد إلكتروني صحيح لاستعادة الحساب.');
      return;
    }
    setEmailError(undefined);
    await onSubmitRecovery({ email: email.trim() });
  };

  return (
    <AuthLayout
      title="استعادة كلمة المرور"
      subtitle="أدخل بريدك الإلكتروني المسجل لاستلام تعليمات إعادة تعيين كلمة المرور."
      onBack={() => {
        onClearFeedback();
        onNavigateAuth('login');
      }}
      backLabel="تسجيل الدخول"
    >
      <div className="mx-auto w-full max-w-md space-y-4">
        <SurfaceCard padding="lg" className="space-y-5">
          {!isSupabaseConfigured && configErrorMessage && (
            <AlertBanner
              variant="warning"
              title="إعدادات الاتصال غير مكتملة"
              message={configErrorMessage}
            />
          )}

          {authFeedback && (
            <AlertBanner
              variant={authFeedback.type}
              message={authFeedback.message}
            />
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <TextInput
              id="forgot-email"
              label="البريد الإلكتروني"
              type="email"
              dir="ltr"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={emailError}
            />

            <Button
              type="submit"
              size="lg"
              fullWidth
              isLoading={isSubmitting}
              leadingIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
            >
              إرسال طلب الاستعادة
            </Button>
          </form>

          <div className="border-t border-slate-100 pt-4 text-center">
            <button
              type="button"
              onClick={() => {
                onClearFeedback();
                onNavigateAuth('login');
              }}
              className="min-h-[44px] px-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
            >
              العودة إلى تسجيل الدخول
            </button>
          </div>
        </SurfaceCard>
      </div>
    </AuthLayout>
  );
};
