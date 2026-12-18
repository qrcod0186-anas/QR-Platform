import React from 'react';
import { ArrowLeft, Bell, Plus, QrCode, User } from 'lucide-react';
import { CardListTile } from '../../components/cards/CardListTile';
import { CardTypeIcon } from '../../components/cards/CardTypeIcon';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { EmptyState, LoadingState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardSummaryMetrics, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AsyncViewState } from '../../types/ui.types';
import { cn } from '../../utils/cn';

interface HomePageProps {
  userName: string;
  summary: CardSummaryMetrics;
  cards: QrCard[];
  unreadNotificationsCount: number;
  viewState: AsyncViewState;
  cardsErrorMessage: string | null;
  hideSensitiveSerial: boolean;
  onNavigate: (route: AppRoute) => void;
  onSelectCard: (cardId: string) => void;
  onReloadCards: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  userName,
  summary,
  cards,
  unreadNotificationsCount,
  viewState,
  cardsErrorMessage,
  hideSensitiveSerial,
  onNavigate,
  onSelectCard,
  onReloadCards,
}) => {
  const recentCards = cards.slice(0, 3);
  const serviceCatalog = cardServiceRegistry.getActiveCatalog();

  return (
    <div className="space-y-6">
      {/* Greeting & Primary Actions */}
      <SurfaceCard padding="lg" className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#D4AF37]">
            حساب موحد لإدارة كروت QREZA
          </p>
          <h2 className="text-xl font-extrabold text-[#F3D578] sm:text-2xl">
            مرحبًا، {userName}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-[#C8C0AA]">
            أضف كرتك عبر مسح QR، وعدّل بيانات المركبة، وتابع التنبيهات وحالة كل كارت بوضوح.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2.5">
          <Button
            size="lg"
            onClick={() => onNavigate('add_card')}
            leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            إضافة كارت
          </Button>
          <Button
            size="lg"
            variant="outline"
            onClick={() => onNavigate('my_cards')}
          >
            عرض كروتي
          </Button>
        </div>
      </SurfaceCard>

      {/* Cards Summary Strip */}
      <section aria-label="ملخص الكروت" className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <SurfaceCard padding="sm" className="space-y-1">
          <p className="text-xs font-semibold text-[#A69E88]">إجمالي الكروت</p>
          <p className="text-2xl font-extrabold text-[#F5F0E1] tabular-nums">
            {summary.total}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" tone="emerald" className="space-y-1">
          <p className="text-xs font-semibold text-emerald-300">كروت مفعّلة</p>
          <p className="text-2xl font-extrabold text-emerald-200 tabular-nums">
            {summary.active}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" tone="gold" className="space-y-1">
          <p className="text-xs font-semibold text-[#F3D578]">موقوفة مؤقتًا</p>
          <p className="text-2xl font-extrabold text-[#F5E6B8] tabular-nums">
            {summary.userPaused}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" tone="indigo" className="space-y-1">
          <p className="text-xs font-semibold text-indigo-300">بانتظار / متوقفة</p>
          <p className="text-2xl font-extrabold text-indigo-200 tabular-nums">
            {summary.unactivated + summary.adminSuspended + summary.deactivated + summary.gifted}
          </p>
        </SurfaceCard>
      </section>

      {/* Quick Access Strip for Notifications & Profile */}
      <section aria-label="اختصارات سريعة" className="grid gap-3 sm:grid-cols-2">
        <SurfaceCard
          padding="sm"
          className="flex items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#D4AF37]/50"
          onClick={() => onNavigate('notifications')}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/15 text-[#F3D578]">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F5F0E1]">الإشعارات والتنبيهات</p>
              <p className="text-xs text-[#A69E88]">
                {unreadNotificationsCount > 0
                  ? `لديك ${unreadNotificationsCount} إشعار غير مقروء`
                  : 'مراجعة إشعارات النظام والكروت'}
              </p>
            </div>
          </div>
          {unreadNotificationsCount > 0 && (
            <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#D4AF37] px-2 text-xs font-extrabold text-[#09090B] tabular-nums">
              {unreadNotificationsCount}
            </span>
          )}
        </SurfaceCard>

        <SurfaceCard
          padding="sm"
          className="flex items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#D4AF37]/50"
          onClick={() => onNavigate('profile')}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/15 text-[#F3D578]">
              <User className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F5F0E1]">إدارة الملف الشخصي</p>
              <p className="text-xs text-[#A69E88]">تحديث الاسم أو رقم الجوال أو البريد</p>
            </div>
          </div>
          <ArrowLeft className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
        </SurfaceCard>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Cards List */}
        <section className="space-y-3 lg:col-span-7" aria-labelledby="recent-cards-heading">
          <div className="flex items-center justify-between">
            <h2
              id="recent-cards-heading"
              className="text-base font-bold text-[#F3D578]"
            >
              أحدث الكروت المسجلة
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('my_cards')}
              className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-bold text-[#E5C76B] hover:text-[#F3D578] hover:underline cursor-pointer"
            >
              <span>كل الكروت</span>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {viewState === 'loading' ? (
            <LoadingState message="جارٍ تحميل كروتك..." />
          ) : viewState === 'error' && cardsErrorMessage ? (
            <AlertBanner
              variant="warning"
              title="تعذر جلب الكروت من قاعدة البيانات"
              message={cardsErrorMessage}
              action={
                <Button size="md" variant="outline" onClick={onReloadCards}>
                  إعادة المحاولة
                </Button>
              }
            />
          ) : recentCards.length === 0 ? (
            <EmptyState
              title="لا توجد كروت مفعّلة في حسابك حاليًا"
              description="عند تفعيل كارت QR جديد على حسابك سيظهر هنا مباشرة."
              actionLabel="الانتقال إلى إضافة كارت"
              onAction={() => onNavigate('add_card')}
            />
          ) : (
            <div className="space-y-2.5">
              {recentCards.map((card) => (
                <CardListTile
                  key={card.id}
                  card={card}
                  hideSensitiveSerial={hideSensitiveSerial}
                  onSelect={onSelectCard}
                />
              ))}
            </div>
          )}
        </section>

        {/* Supported Card Types Overview */}
        <section className="space-y-3 lg:col-span-5" aria-labelledby="card-types-heading">
          <div className="flex min-h-[44px] items-center justify-between">
            <h2
              id="card-types-heading"
              className="text-base font-bold text-[#F3D578]"
            >
              أنواع الكروت المدعومة
            </h2>
            <QrCode className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          </div>

          <SurfaceCard padding="sm" className="divide-y divide-[#D4AF37]/15">
            {serviceCatalog.map((service) => (
              <div key={service.typeId} className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                    service.surfaceTintClass,
                    service.accentClass
                  )}
                >
                  <CardTypeIcon iconName={service.iconName} className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-sm font-bold text-[#F5F0E1]">
                    {service.titleAr}
                  </p>
                  <p className="text-xs leading-relaxed text-[#A69E88]">
                    {service.shortDescriptionAr}
                  </p>
                </div>
              </div>
            ))}
          </SurfaceCard>
        </section>
      </div>
    </div>
  );
};
