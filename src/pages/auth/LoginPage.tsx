import React, { useState } from 'react';
import { Eye, LogIn } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import { AuthLayout } from '../../layouts/AuthLayout';
import type { AuthRoute } from '../../types/navigation.types';
import type { LoginPayload } from '../../types/user.types';
import { isValidEmail } from '../../utils/validators';

interface LoginPageProps {
  isSubmitting: boolean;
  authFeedback: { type: 'info' | 'warning' | 'error'; message: string } | null;
  onSubmitLogin: (payload: LoginPayload) => Promise<unknown>;
  onNavigateAuth: (route: AuthRoute) => void;
  onEnterDemoPreview: () => void;
  onClearFeedback: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  isSubmitting,
  authFeedback,
  onSubmitLogin,
  onNavigateAuth,
  onEnterDemoPreview,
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
      subtitle="ادخل إلى حسابك الموحد لإدارة كروت QR Cod الخاصة بك."
      onBack={() => {
        onClearFeedback();
        onNavigateAuth('welcome');
      }}
      backLabel="الترحيب"
    >
      <div className="mx-auto w-full max-w-md space-y-4">
        <SurfaceCard padding="lg" className="space-y-5">
          {authFeedback && (
            <AlertBanner
              variant="info"
              title="الربط الخلفي غير متصل"
              message={authFeedback.message}
              action={
                <Button
                  size="md"
                  variant="outline"
                  onClick={onEnterDemoPreview}
                  leadingIcon={<Eye className="h-4 w-4" aria-hidden="true" />}
                >
                  فتح المعاينة المحلية للواجهات
                </Button>
              }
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
                className="min-h-[44px] px-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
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

          <div className="border-t border-slate-100 pt-4 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
            ليس لديك حساب بعد؟{' '}
            <button
              type="button"
              onClick={() => {
                onClearFeedback();
                onNavigateAuth('register');
              }}
              className="font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
            >
              إنشاء حساب جديد
            </button>
          </div>
        </SurfaceCard>
      </div>
    </AuthLayout>
  );
};
