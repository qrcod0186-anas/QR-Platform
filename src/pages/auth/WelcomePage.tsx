import React from 'react';
import { ArrowLeft, Eye, QrCode, ShieldCheck, Gift } from 'lucide-react';
import { QrCodMark } from '../../assets/QrCodMark';
import { CardTypeIcon } from '../../components/cards/CardTypeIcon';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { AuthLayout } from '../../layouts/AuthLayout';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { AuthRoute } from '../../types/navigation.types';
import { cn } from '../../utils/cn';

interface WelcomePageProps {
  isSupabaseConfigured: boolean;
  configErrorMessage: string | null;
  onNavigateAuth: (route: AuthRoute) => void;
  onEnterDemoPreview: () => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({
  isSupabaseConfigured,
  configErrorMessage,
  onNavigateAuth,
  onEnterDemoPreview,
}) => {
  const catalog = cardServiceRegistry.getAll();

  return (
    <AuthLayout>
      <div className="space-y-6">
        {!isSupabaseConfigured && configErrorMessage && (
          <AlertBanner
            variant="warning"
            title="إعدادات الاتصال غير مكتملة"
            message={configErrorMessage}
          />
        )}

        <div className="grid items-stretch gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Main Hero Introduction */}
          <div className="flex flex-col justify-between space-y-6 lg:col-span-7">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>منصة الكروت الذكية متعددة الخدمات</span>
              </div>

              <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl dark:text-slate-100">
                أدر جميع كروت QR الخاصة بك من حساب واحد موحد
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-400">
                تمنحك منصة <strong className="font-semibold text-slate-900 dark:text-slate-100">QR Cod</strong>{' '}
                التحكم الكامل في كروتك المطبوعة بمختلف أنواعها. يحمل كل كارت هوية QR مستقلة وبيانات
                وإعدادات خاصة به، مع إمكانية التفعيل أو الإهداء لمستخدم آخر في أي وقت.
              </p>
            </div>

            <div className="grid gap-3 border-t border-slate-200 pt-5 sm:grid-cols-2 dark:border-slate-800">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    هوية مستقلة لكل كارت
                  </p>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    مسح الكارت المطبوع يفتح صفحة الخدمة العامة مباشرة دون الحاجة لتطبيق أو تسجيل دخول.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Gift className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    شراء وإهداء بمرونة تامة
                  </p>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    اقتناء الكارت لا يعني تفعيله تلقائيًا؛ يمكن إهداؤه ليقوم المستلم بتفعيله على حسابه.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap">
              <Button
                size="lg"
                onClick={() => onNavigateAuth('login')}
                leadingIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                className="sm:min-w-[180px]"
              >
                تسجيل الدخول
              </Button>

              <Button
                size="lg"
                variant="outline"
                onClick={() => onNavigateAuth('register')}
              >
                إنشاء حساب جديد
              </Button>

              <Button
                size="lg"
                variant="ghost"
                onClick={onEnterDemoPreview}
                leadingIcon={<Eye className="h-4 w-4" aria-hidden="true" />}
              >
                معاينة واجهات التطبيق (تجريبي)
              </Button>
            </div>
          </div>

          {/* Supported Services Overview Panel */}
          <SurfaceCard padding="md" className="flex flex-col justify-between space-y-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="space-y-0.5">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  الخدمات المدعومة في المنصة
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  بنية قابلة للتوسع دون قيود على عدد الكروت
                </p>
              </div>
              <QrCodMark className="h-8 w-8" />
            </div>

            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {catalog.map((service) => (
                <li key={service.typeId} className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      service.surfaceTintClass,
                      service.accentClass
                    )}
                  >
                    <CardTypeIcon iconName={service.iconName} className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {service.titleAr}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {service.categoryLabelAr}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <p className="border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {isSupabaseConfigured
                ? 'خدمة المصادقة مهيأة للاتصال. يمكنك تسجيل الدخول أو استكشاف وضع المعاينة المنفصل.'
                : 'بيئة المعاينة التجريبية متاحة بشكل منفصل تمامًا عن حسابات المستخدمين الحقيقية.'}
            </p>
          </SurfaceCard>
        </div>
      </div>
    </AuthLayout>
  );
};
