import React from 'react';
import { LogOut, Mail, MapPin, Phone, Settings, User as UserIcon } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import type { CardSummaryMetrics } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { UserProfile } from '../../types/user.types';
import { formatArabicDate } from '../../utils/formatters';

interface ProfilePageProps {
  user: UserProfile;
  isDemoMode: boolean;
  summary: CardSummaryMetrics;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  isDemoMode,
  summary,
  onNavigate,
  onSignOut,
}) => {
  return (
    <div className="space-y-6">
      {isDemoMode && (
        <AlertBanner
          variant="info"
          title="ملف شخصي تجريبي محلي"
          message="البيانات المعروضة هنا هي بيانات محلية للمعاينة فقط، وليست بيانات حساب حقيقي."
        />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <SurfaceCard padding="lg" className="space-y-5 lg:col-span-7">
          <div className="flex items-center gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
              <UserIcon className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="truncate text-lg font-bold text-slate-900 dark:text-slate-100">
                {user.fullName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                عضو منذ {formatArabicDate(user.createdAt)} ·{' '}
                {isDemoMode
                  ? 'حساب تجريبي'
                  : user.accountStatus === 'active'
                    ? 'حساب نشط'
                    : user.accountStatus}
              </p>
            </div>
          </div>

          <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>البريد الإلكتروني</span>
              </dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100" dir="ltr">
                {user.email}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>رقم الجوال</span>
              </dt>
              <dd className="text-end space-y-1">
                <span className="block font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100" dir="ltr">
                  {user.phone || 'غير محدد'}
                </span>
                {!isDemoMode && user.phoneSource === 'metadata_temp' && (
                  <span className="block text-xs text-amber-700 dark:text-amber-400">
                    عرض مؤقت من بيانات التسجيل — غير محفوظ في سجل الملف الشخصي
                  </span>
                )}
              </dd>
            </div>

            {user.city && (
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>المدينة</span>
                </dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{user.city}</dd>
              </div>
            )}
          </dl>
        </SurfaceCard>

        <div className="space-y-4 lg:col-span-5">
          <SurfaceCard padding="md" className="space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              ملخص الحساب والكروت
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">الكروت المملوكة</p>
                <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {summary.total}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500 dark:text-slate-400">الكروت النشطة</p>
                <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {summary.active}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-2">
              <Button
                variant="outline"
                fullWidth
                onClick={() => onNavigate('settings')}
                leadingIcon={<Settings className="h-4 w-4" aria-hidden="true" />}
              >
                إعدادات التطبيق والخصوصية
              </Button>
              <Button
                variant="ghost"
                fullWidth
                onClick={onSignOut}
                leadingIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              >
                {isDemoMode ? 'العودة إلى شاشات الدخول' : 'تسجيل الخروج'}
              </Button>
            </div>
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
};
