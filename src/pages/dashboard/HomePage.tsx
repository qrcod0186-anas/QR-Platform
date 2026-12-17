import React from 'react';
import { ArrowLeft, Plus, QrCode } from 'lucide-react';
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
  isDemoMode: boolean;
  summary: CardSummaryMetrics;
  cards: QrCard[];
  viewState: AsyncViewState;
  cardsErrorMessage: string | null;
  hideSensitiveSerial: boolean;
  onNavigate: (route: AppRoute) => void;
  onSelectCard: (cardId: string) => void;
  onReloadCards: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  userName,
  isDemoMode,
  summary,
  cards,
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
      {/* Greeting & Primary Action */}
      <SurfaceCard padding="lg" className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            حساب موحد لإدارة الكروت
          </p>
          <h2 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-100">
            مرحبًا، {userName}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            يمكنك متابعة حالة كروتك المطبوعة أو إضافة كارت جديد عبر مسح رمز QR الخاص به.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row">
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
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي الكروت</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {summary.total}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" className="space-y-1">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">كروت مفعّلة</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {summary.active}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" className="space-y-1">
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">بانتظار التفعيل</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {summary.unactivated}
          </p>
        </SurfaceCard>

        <SurfaceCard padding="sm" className="space-y-1">
          <p className="text-xs font-medium text-blue-700 dark:text-blue-400">مُهداة / موقوفة</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {summary.gifted + summary.paused}
          </p>
        </SurfaceCard>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent Cards List */}
        <section className="space-y-3 lg:col-span-7" aria-labelledby="recent-cards-heading">
          <div className="flex items-center justify-between">
            <h2
              id="recent-cards-heading"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              أحدث الكروت المسجلة
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('my_cards')}
              className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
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
              title="لا توجد كروت مسجلة بعد"
              description="حسابك لا يحتوي على كروت مفعلة حاليًا. يمكنك إضافة كارت عند تفعيل ربط الكروت."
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
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              أنواع الكروت المدعومة
            </h2>
            <QrCode className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>

          <SurfaceCard padding="sm" className="divide-y divide-slate-100 dark:divide-slate-800">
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
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {service.titleAr}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {service.shortDescriptionAr}
                  </p>
                </div>
              </div>
            ))}
          </SurfaceCard>
        </section>
      </div>

      {isDemoMode && (
        <AlertBanner
          variant="info"
          message="أنت تتصفح الآن وضع المعاينة المحلية ببيانات تجريبية معزولة تمامًا عن قاعدة البيانات الحقيقية."
        />
      )}
    </div>
  );
};
