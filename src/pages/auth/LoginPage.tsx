import React, { useState } from 'react';
import { LogIn } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import type { AuthFeedback } from '../../hooks/useAuth';
import { AuthLayout } from '../../layouts/AuthLayout';
import type { AuthRoute } from '../../types/navigation.types';
import type { LoginPayload } from '../../types/user.types';
import { isValidEmail } from '../../utils/validators';

interface LoginPageProps {
  isSubmitting: boolean;
  isSupabaseConfigured: boolean;
  configErrorMessage: string | null;
  authFeedback: AuthFeedback | null;
  onSubmitLogin: (payload: LoginPayload) => Promise<unknown>;
  onGoogleSignIn: () => Promise<unknown>;
  onNavigateAuth: (route: AuthRoute) => void;
  onClearFeedback: () => void;
}

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
    />
    <path
      fill="#34A853"
      d="M12 22c2.7 0 4.97-.9 6.63-2.42l-3.3-2.56c-.91.61-2.08.98-3.33.98-2.56 0-4.73-1.73-5.51-4.05H3.09v2.64C4.74 19.86 8.11 22 12 22z"
    />
    <path
      fill="#4A90E2"
      d="M6.49 13.95A5.99 5.99 0 0 1 6.18 12c0-.68.12-1.33.31-1.95V7.41H3.09A9.99 9.99 0 0 0 2 12c0 1.61.39 3.14 1.09 4.59l3.4-2.64z"
    />
    <path
      fill="#FBBC05"
      d="M12 6c1.47 0 2.79.51 3.83 1.5l2.87-2.87C16.96 2.99 14.7 2 12 2 8.11 2 4.74 4.14 3.09 7.41l3.4 2.64C7.27 7.73 9.44 6 12 6z"
    />
  </svg>
);

export const LoginPage: React.FC<LoginPageProps> = ({
  isSubmitting,
  isSupabaseConfigured,
  configErrorMessage,
  authFeedback,
  onSubmitLogin,
  onGoogleSignIn,
  onNavigateAuth,
  onClearFeedback,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { email?: string; password?: string } = {};

    if (!isValidEmail(email)) {
      nextErrors.email = 'يرجى إدخال بريد إلكتروني صحيح.';
    }
    if (password.trim().length < 6) {
      nextErrors.password = 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    await onSubmitLogin({ email: email.trim(), password });
  };

  return (
    <AuthLayout
      title="تسجيل الدخول"
      subtitle="ادخل إلى حسابك الموحد لإدارة كروت QREZA الخاصة بك."
      onBack={() => {
        onClearFeedback();
        onNavigateAuth('welcome');
      }}
      backLabel="الترحيب"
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
              id="login-email"
              label="البريد الإلكتروني"
              type="email"
              dir="ltr"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={errors.email}
            />

            <TextInput
              id="login-password"
              label="كلمة المرور"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errors.password}
            />

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  onClearFeedback();
                  onNavigateAuth('forgot_password');
                }}
                className="min-h-[44px] px-1 text-xs font-semibold text-[#F3D578] hover:underline cursor-pointer"
              >
                نسيت كلمة المرور؟
              </button>
            </div>

            <Button
              type="submit"
              size="lg"
              fullWidth
              isLoading={isSubmitting}
              leadingIcon={<LogIn className="h-4 w-4" aria-hidden="true" />}
            >
              تسجيل الدخول
            </Button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#D4AF37]/20" />
            <span className="mx-3 shrink-0 text-xs text-[#A69E88]">أو</span>
            <div className="flex-grow border-t border-[#D4AF37]/20" />
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            fullWidth
            disabled={isSubmitting || !isSupabaseConfigured}
            onClick={() => void onGoogleSignIn()}
            leadingIcon={<GoogleMark />}
          >
            المتابعة باستخدام Google
          </Button>

          <div className="border-t border-[#D4AF37]/15 pt-4 text-center text-sm text-[#A69E88]">
            ليس لديك حساب بعد؟{' '}
            <button
              type="button"
              onClick={() => {
                onClearFeedback();
                onNavigateAuth('register');
              }}
              className="font-bold text-[#F3D578] hover:underline cursor-pointer"
            >
              إنشاء حساب جديد
            </button>
          </div>
        </SurfaceCard>
      </div>
    </AuthLayout>
  );
};
