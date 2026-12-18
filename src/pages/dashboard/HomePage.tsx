import React from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { CardListTile } from '../../components/cards/CardListTile';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { EmptyState, LoadingState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import type { CardSummaryMetrics, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AsyncViewState } from '../../types/ui.types';

interface HomePageProps {
  userName: string;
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
            أضف كرتك عبر مسح QR، وعدّل بيانات المركبة، وتابع حالة كل كارت بوضوح.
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

      {/* Recent Cards List */}
      <section className="space-y-3" aria-labelledby="recent-cards-heading">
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
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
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
    </div>
  );
};
