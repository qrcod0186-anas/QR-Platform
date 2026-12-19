import React, { useCallback, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Gift,
  Globe,
  QrCode,
  UserPlus,
} from 'lucide-react';
import { CardTypeIcon } from '../../components/cards/CardTypeIcon';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { AuthRoute } from '../../types/navigation.types';
import { cn } from '../../utils/cn';

interface WelcomePageProps {
  isSupabaseConfigured: boolean;
  configErrorMessage: string | null;
  onNavigateAuth: (route: AuthRoute) => void;
}

const PUBLIC_SITE_URL = 'https://qreza.pages.dev/';

export const WelcomePage: React.FC<WelcomePageProps> = ({
  isSupabaseConfigured,
  configErrorMessage,
  onNavigateAuth,
}) => {
  const catalog = cardServiceRegistry.getAll();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const shineRef = useRef<HTMLDivElement | null>(null);

  const applyCardTilt = useCallback((clientX: number, clientY: number) => {
    const card = cardRef.current;
    const shine = shineRef.current;
    if (!card || !shine) return;

    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const rect = card.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const rotateX = ((y - centerY) / centerY) * -10;
    const rotateY = ((x - centerX) / centerX) * 10;

    card.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    shine.style.setProperty('--mouse-x', `${(x / rect.width) * 100}%`);
    shine.style.setProperty('--mouse-y', `${(y / rect.height) * 100}%`);
  }, []);

  const resetCardTilt = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    card.style.transform = 'rotateX(0deg) rotateY(0deg)';
  }, []);

  const currentYear = new Date().getFullYear();

  return (
    <div
      className="font-cairo relative flex min-h-dvh flex-col overflow-x-clip bg-[#080808] text-[#F5F5F5] selection:bg-[#D4AF37]/30 selection:text-[#F4DF8F]"
      dir="rtl"
    >
      {/* Ambient Royal Gold Grid & Glows */}
      <div
        className="qreza-grid-bg pointer-events-none fixed inset-0 z-0"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed top-[-10%] right-[-5%] z-0 h-[500px] w-[500px] rounded-full bg-[#D4AF37]/10 blur-[140px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed bottom-[10%] left-[-10%] z-0 h-[450px] w-[450px] rounded-full bg-[#AA820A]/10 blur-[130px]"
        aria-hidden="true"
      />

      {/* Sticky Header */}
      <header className="pt-safe sticky top-0 z-40 w-full border-b border-[#D4AF37]/15 bg-[#080808]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:px-8">
          {/* Brand Mark */}
          <div className="flex shrink-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-gradient-to-br from-[#141414] to-[#080808] shadow-[0_0_15px_rgba(212,175,55,0.2)]">
              <svg
                className="h-6 w-6 text-[#D4AF37]"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
                <rect x="5.5" y="5.5" width="2" height="2" fill="currentColor" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
                <rect x="16.5" y="5.5" width="2" height="2" fill="currentColor" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" stroke="currentColor" strokeWidth="2" />
                <rect x="5.5" y="16.5" width="2" height="2" fill="currentColor" />
                <path
                  d="M14 14H17V17H14V14ZM18 18H21V21H18V18ZM18 14H21V16H18V14ZM14 19H16V21H14V19Z"
                  fill="currentColor"
                />
              </svg>
            </div>
            <div className="flex flex-col">
              <span className="qreza-gold-text text-2xl font-black leading-none tracking-widest whitespace-nowrap">
                QREZA
              </span>
              <span className="mt-1 hidden text-[10px] font-medium tracking-[0.2em] text-[#D4AF37]/70 whitespace-nowrap sm:block">
                SMART QR PLATFORM
              </span>
            </div>
          </div>

          {/* Header Actions */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <a
              href={PUBLIC_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden min-h-[42px] items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-neutral-200 transition-colors duration-200 hover:border-[#D4AF37]/50 hover:text-[#F4DF8F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]/70 whitespace-nowrap sm:text-sm md:inline-flex"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
              <span>فتح الموقع</span>
            </a>

            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="min-h-[42px] shrink-0 cursor-pointer rounded-xl border border-[#D4AF37]/30 px-3 py-2 text-xs font-bold text-[#F4DF8F] transition-colors duration-200 hover:border-[#D4AF37] hover:bg-[#D4AF37]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]/70 whitespace-nowrap sm:px-5 sm:text-sm"
            >
              تسجيل الدخول
            </button>

            <button
              type="button"
              onClick={() => onNavigateAuth('register')}
              className="qreza-gold-bg min-h-[42px] shrink-0 cursor-pointer rounded-xl px-3 py-2 text-xs font-bold text-[#080808] shadow-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4DF8F] whitespace-nowrap sm:px-5 sm:text-sm"
            >
              إنشاء حساب جديد
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-grow">
        {!isSupabaseConfigured && configErrorMessage && (
          <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
            <AlertBanner
              variant="warning"
              title="إعدادات الاتصال غير مكتملة"
              message={configErrorMessage}
            />
          </div>
        )}

        {/* Hero Section */}
        <section className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 md:pt-20 md:pb-24 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-8">
            {/* Copy & CTAs */}
            <div className="space-y-6 text-center lg:col-span-7 lg:text-right">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-[#D4AF37]/35 bg-[#141414]/90 px-4 py-2 shadow-[0_0_20px_rgba(212,175,55,0.12)]">
                <QrCode className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#F4DF8F] sm:text-sm">
                  منصة الكروت الذكية متعددة الخدمات
                </span>
              </div>

              <h1 className="text-3xl font-black leading-[1.25] tracking-tight text-white sm:text-4xl md:text-5xl xl:text-[54px]">
                أدر جميع كروت <span className="qreza-gold-text">QR</span> الخاصة بك من حساب واحد
                موحد
              </h1>

              <p className="mx-auto max-w-2xl text-base font-normal leading-relaxed text-neutral-300 sm:text-lg lg:mx-0">
                تمنحك منصة QREZA التحكم الكامل في كروتك المطبوعة بمختلف أنواعها. يحمل كل كارت هوية
                QR مستقلة وبيانات وإعدادات خاصة به، مع إمكانية التفعيل أو الإهداء لمستخدم آخر في أي
                وقت.
              </p>

              <div className="flex flex-col flex-wrap items-center justify-center gap-4 pt-4 sm:flex-row lg:justify-start">
                <button
                  type="button"
                  onClick={() => onNavigateAuth('login')}
                  className="qreza-gold-bg group flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-3 rounded-2xl px-8 py-4 text-base font-extrabold text-[#080808] shadow-lg transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4DF8F] whitespace-nowrap sm:w-auto"
                >
                  <span>تسجيل الدخول</span>
                  <ArrowLeft
                    className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:-translate-x-1"
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onNavigateAuth('register')}
                  className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-3 rounded-2xl border border-[#D4AF37]/45 bg-[#0D0D0D]/80 px-8 py-4 text-base font-bold text-[#F4DF8F] transition-colors duration-200 hover:border-[#F4DF8F] hover:bg-[#D4AF37]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]/70 whitespace-nowrap sm:w-auto"
                >
                  <UserPlus className="h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                  <span>إنشاء حساب جديد</span>
                </button>

                <a
                  href={PUBLIC_SITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[52px] w-full items-center justify-center gap-3 rounded-2xl border border-white/15 bg-[#141414]/80 px-8 py-4 text-base font-bold text-white transition-colors duration-200 hover:border-[#D4AF37]/50 hover:text-[#F4DF8F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]/70 whitespace-nowrap sm:w-auto"
                >
                  <Globe className="h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                  <span>فتح الموقع</span>
                </a>
              </div>
            </div>

            {/* Interactive 3D Royal Black & Gold QR Card */}
            <div className="flex items-center justify-center py-6 lg:col-span-5">
              <div className="qreza-card-3d-wrapper qreza-animate-float w-full max-w-[380px]">
                <div
                  ref={cardRef}
                  onMouseMove={(e) => applyCardTilt(e.clientX, e.clientY)}
                  onMouseLeave={resetCardTilt}
                  onTouchMove={(e) => {
                    if (e.touches.length > 0) {
                      applyCardTilt(e.touches[0].clientX, e.touches[0].clientY);
                    }
                  }}
                  onTouchEnd={resetCardTilt}
                  className="qreza-card-3d relative flex aspect-[1.6/1] w-full select-none flex-col justify-between overflow-hidden rounded-3xl p-6 sm:p-7"
                  aria-label="معاينة بطاقة QREZA الذكية"
                >
                  <div
                    ref={shineRef}
                    className="qreza-card-shine pointer-events-none absolute inset-0 rounded-3xl transition-opacity duration-300"
                    aria-hidden="true"
                  />

                  {/* Subtle geometric gold rings */}
                  <div
                    className="pointer-events-none absolute -bottom-10 -left-10 h-44 w-44 rounded-full border border-[#D4AF37]/15"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute -bottom-4 -left-4 h-32 w-32 rounded-full border border-[#D4AF37]/20"
                    aria-hidden="true"
                  />

                  {/* Card Header */}
                  <div className="relative z-10 flex items-start justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/35 bg-[#D4AF37]/15 px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#F4DF8F] whitespace-nowrap">
                      <QrCode className="h-3 w-3 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                      <span>SMART QR</span>
                    </span>
                    <span className="qreza-gold-text text-xl font-black tracking-widest">
                      QREZA
                    </span>
                  </div>

                  {/* Card Middle */}
                  <div className="relative z-10 my-auto flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#D4AF37]/75">
                        Smart Identity Card
                      </p>
                      <p className="text-sm font-bold tracking-wide text-white sm:text-base">
                        هوية QR مستقلة
                      </p>
                    </div>
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/50 bg-[#080808]/90 p-2 shadow-[0_0_20px_rgba(212,175,55,0.25)] sm:h-20 sm:w-20">
                      <svg
                        className="h-full w-full text-[#F4DF8F]"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <rect x="2" y="2" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
                        <rect x="4.5" y="4.5" width="3" height="3" fill="currentColor" />
                        <rect x="14" y="2" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
                        <rect x="16.5" y="4.5" width="3" height="3" fill="currentColor" />
                        <rect x="2" y="14" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
                        <rect x="4.5" y="16.5" width="3" height="3" fill="currentColor" />
                        <rect x="14" y="14" width="3" height="3" fill="currentColor" />
                        <rect x="19" y="14" width="3" height="3" fill="currentColor" />
                        <rect x="14" y="19" width="3" height="3" fill="currentColor" />
                        <rect x="18" y="18" width="4" height="4" rx="0.5" fill="currentColor" />
                      </svg>
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[#D4AF37]/15 pt-3 text-xs text-neutral-400">
                    <span className="font-mono tabular-nums tracking-widest text-[#F4DF8F]/90">
                      QRZ • 8842 • {currentYear}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400 whitespace-nowrap">
                      <span>قابلة للإهداء والتفعيل</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Features (2 Glass Cards) */}
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-8">
            <div className="qreza-glass-card group relative overflow-hidden rounded-3xl p-7 sm:p-9">
              <div
                className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-[#D4AF37]/10 blur-2xl transition-colors duration-300 group-hover:bg-[#D4AF37]/20"
                aria-hidden="true"
              />
              <div className="relative z-10 flex flex-col items-start gap-5 sm:flex-row">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-br from-[#D4AF37]/20 to-[#AA820A]/10 text-[#F4DF8F] shadow-[0_0_15px_rgba(212,175,55,0.15)]">
                  <QrCode className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-2.5">
                  <h3 className="text-xl font-bold text-white transition-colors duration-200 group-hover:text-[#F4DF8F] sm:text-2xl">
                    هوية مستقلة لكل كارت
                  </h3>
                  <p className="text-sm leading-relaxed text-neutral-300 sm:text-base">
                    مسح الكارت المطبوع يفتح صفحة الخدمة العامة مباشرة دون الحاجة لتطبيق أو تسجيل
                    دخول.
                  </p>
                </div>
              </div>
            </div>

            <div className="qreza-glass-card group relative overflow-hidden rounded-3xl p-7 sm:p-9">
              <div
                className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-[#D4AF37]/10 blur-2xl transition-colors duration-300 group-hover:bg-[#D4AF37]/20"
                aria-hidden="true"
              />
              <div className="relative z-10 flex flex-col items-start gap-5 sm:flex-row">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-gradient-to-br from-[#D4AF37]/20 to-[#AA820A]/10 text-[#F4DF8F] shadow-[0_0_15px_rgba(212,175,55,0.15)]">
                  <Gift className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-2.5">
                  <h3 className="text-xl font-bold text-white transition-colors duration-200 group-hover:text-[#F4DF8F] sm:text-2xl">
                    شراء وإهداء بمرونة تامة
                  </h3>
                  <p className="text-sm leading-relaxed text-neutral-300 sm:text-base">
                    اقتناء الكارت لا يعني تفعيله تلقائيًا؛ يمكن إهداؤه ليقوم المستلم بتفعيله على
                    حسابه.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Supported Services Grid */}
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
          <div className="mx-auto mb-12 max-w-2xl space-y-3 text-center">
            <h2 className="text-2xl font-black text-white sm:text-3xl md:text-4xl">
              الخدمات المدعومة في <span className="qreza-gold-text">المنصة</span>
            </h2>
            <p className="text-sm font-medium text-[#F4DF8F]/85 sm:text-base">
              بنية قابلة للتوسع دون قيود على عدد الكروت
            </p>
            <div className="qreza-gold-bg mx-auto mt-4 h-1 w-24 rounded-full opacity-80" />
          </div>

          <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-3">
            {catalog.map((service) => {
              const isFuture = service.typeId === 'future_service';
              return (
                <div
                  key={service.typeId}
                  className={cn(
                    'qreza-glass-card group flex flex-col items-center justify-center gap-4 rounded-2xl p-5 text-center sm:p-7',
                    isFuture && 'col-span-2 border-dashed border-[#D4AF37]/35 lg:col-span-2'
                  )}
                >
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-[#0D0D0D] text-[#D4AF37] shadow-inner transition-all duration-300 group-hover:border-transparent group-hover:bg-[linear-gradient(135deg,#F4DF8F_0%,#D4AF37_50%,#AA820A_100%)] group-hover:text-[#080808] sm:h-16 sm:w-16">
                    <CardTypeIcon iconName={service.iconName} className="h-6 w-6 sm:h-7 sm:w-7" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white transition-colors duration-200 group-hover:text-[#F4DF8F] sm:text-lg">
                      {service.titleAr}
                    </h3>
                    <p className="mt-1 text-xs text-neutral-400 sm:text-sm">
                      {service.categoryLabelAr}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Auth Status Banner (real configuration state) */}
        <section className="mx-auto max-w-4xl px-4 pb-16 sm:px-6 lg:px-8">
          <div
            className={cn(
              'flex flex-col items-center justify-center gap-3.5 rounded-2xl border px-5 py-4 text-center shadow-[0_8px_30px_rgba(0,0,0,0.6)] sm:flex-row sm:px-6 sm:py-5 sm:text-right',
              isSupabaseConfigured
                ? 'border-[#D4AF37]/30 bg-[#0D0D0D]/90'
                : 'border-amber-500/40 bg-amber-950/30'
            )}
          >
            {isSupabaseConfigured ? (
              <span className="relative flex h-3.5 w-3.5 shrink-0" aria-hidden="true">
                <span className="qreza-status-dot-glow absolute inline-flex h-full w-full rounded-full bg-emerald-500" />
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-emerald-400" />
              </span>
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
            )}

            <p className="text-sm font-medium leading-relaxed text-neutral-200 sm:text-base">
              {isSupabaseConfigured
                ? 'خدمة المصادقة مهيأة للاتصال. يمكنك تسجيل الدخول أو إنشاء حساب جديد للوصول إلى كروتك.'
                : 'يرجى ضبط إعدادات الاتصال بالخادم لتفعيل تسجيل الدخول وإدارة الكروت.'}
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="pb-safe relative z-10 border-t border-[#D4AF37]/15 bg-[#080808]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span className="qreza-gold-text text-xl font-black tracking-widest">QREZA</span>
            <span className="text-neutral-600" aria-hidden="true">
              |
            </span>
            <span className="text-xs text-neutral-400">منصة الكروت الذكية متعددة الخدمات</span>
          </div>
          <p className="text-xs text-neutral-400 sm:text-sm">
            &copy; <span className="tabular-nums">{currentYear}</span>{' '}
            <span className="font-semibold text-[#F4DF8F]">QREZA</span>. جميع الحقوق محفوظة.
          </p>
        </div>
      </footer>
    </div>
  );
};
