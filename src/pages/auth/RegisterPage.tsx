import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import type { AuthFeedback } from '../../hooks/useAuth';
import { AuthLayout } from '../../layouts/AuthLayout';
import type { AuthRoute } from '../../types/navigation.types';
import type { RegisterPayload } from '../../types/user.types';
import { isValidEmail, normalizePhoneToE164 } from '../../utils/validators';

interface RegisterPageProps {
  isSubmitting: boolean;
  isSupabaseConfigured: boolean;
  configErrorMessage: string | null;
  authFeedback: AuthFeedback | null;
  onSubmitRegister: (payload: RegisterPayload) => Promise<unknown>;
  onNavigateAuth: (route: AuthRoute) => void;
  onClearFeedback: () => void;
}

export const RegisterPage: React.FC<RegisterPageProps> = ({
  isSubmitting,
  isSupabaseConfigured,
  configErrorMessage,
  authFeedback,
  onSubmitRegister,
  onNavigateAuth,
  onClearFeedback,
}) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof RegisterPayload, string>>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Partial<Record<keyof RegisterPayload, string>> = {};

    if (fullName.trim().length < 3) {
      nextErrors.fullName = 'يرجى إدخال الاسم الكامل (3 أحرف على الأقل).';
    }
    if (!isValidEmail(email)) {
      nextErrors.email = 'يرجى إدخال بريد إلكتروني صحيح.';
    }
    const normalizedPhone = normalizePhoneToE164(phone);
    if (!normalizedPhone) {
      nextErrors.phone = 'يرجى إدخال رقم الجوال بصيغة دولية مثل +966500000000.';
    }
    if (password.trim().length < 8) {
      nextErrors.password = 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !normalizedPhone) {
      return;
    }

    await onSubmitRegister({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: normalizedPhone,
      password,
    });
  };

  return (
    <AuthLayout
      title="إنشاء حساب جديد"
      subtitle="أنشئ حسابًا واحدًا لإدارة جميع كروت QR الخاصة بك بمرونة وأمان."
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
              id="reg-name"
              label="الاسم الكامل"
              autoComplete="name"
              placeholder="مثال: طارق المنصور"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              error={errors.fullName}
            />

            <TextInput
              id="reg-email"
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
              id="reg-phone"
              label="رقم الجوال (بالصيغة الدولية)"
              type="tel"
              dir="ltr"
              autoComplete="tel"
              placeholder="+966 50 000 0000"
              hint="يُحفظ بصيغة دولية قياسية مثل +966500000000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              error={errors.phone}
            />

            <TextInput
              id="reg-password"
              label="كلمة المرور"
              type="password"
              autoComplete="new-password"
              placeholder="8 أحرف على الأقل"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errors.password}
            />

            <Button
              type="submit"
              size="lg"
              fullWidth
              isLoading={isSubmitting}
              leadingIcon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              إنشاء الحساب
            </Button>
          </form>

          <div className="border-t border-slate-100 pt-4 text-center text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
            لديك حساب بالفعل؟{' '}
            <button
              type="button"
              onClick={() => {
                onClearFeedback();
                onNavigateAuth('login');
              }}
              className="font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
            >
              تسجيل الدخول
            </button>
          </div>
        </SurfaceCard>
      </div>
    </AuthLayout>
  );
};
