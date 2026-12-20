import React, { useMemo, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { CardListTile } from '../../components/cards/CardListTile';
import { Button } from '../../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateViews';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardTypeId, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AsyncViewState } from '../../types/ui.types';
import { cn } from '../../utils/cn';
import { resolveEffectiveCardStatus } from '../../utils/formatters';

interface MyCardsPageProps {
  cards: QrCard[];
  viewState: AsyncViewState;
  cardsErrorMessage: string | null;
  hideSensitiveSerial: boolean;
  onReload: () => void;
  onSelectCard: (cardId: string) => void;
  onNavigate: (route: AppRoute) => void;
}

type StatusFilterKey =
  | 'all'
  | 'active'
  | 'user_paused'
  | 'admin_suspended'
  | 'pending_or_unactivated'
  | 'deactivated';

const STATUS_FILTERS: Array<{ value: StatusFilterKey; labelAr: string }> = [
  { value: 'all', labelAr: 'الكل' },
  { value: 'active', labelAr: 'مفعّل' },
  { value: 'user_paused', labelAr: 'موقوف مؤقتًا' },
  { value: 'admin_suspended', labelAr: 'موقوف إداريًا' },
  { value: 'pending_or_unactivated', labelAr: 'بانتظار التفعيل' },
  { value: 'deactivated', labelAr: 'ملغى التفعيل' },
];

export const MyCardsPage: React.FC<MyCardsPageProps> = ({
  cards,
  viewState,
  cardsErrorMessage,
  hideSensitiveSerial,
  onReload,
  onSelectCard,
  onNavigate,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CardTypeId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const serviceTypes = cardServiceRegistry.getActiveCatalog();

  const visibleOwnedCards = useMemo(
    () =>
      cards.filter((card) => {
        const eff = resolveEffectiveCardStatus(card);
        return eff !== 'transferred' && eff !== 'relinquished';
      }),
    [cards]
  );

  const filteredCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleOwnedCards.filter((card) => {
      const effectiveStatus = resolveEffectiveCardStatus(card);

      if (statusFilter !== 'all') {
        if (statusFilter === 'user_paused') {
          if (effectiveStatus !== 'user_paused' && effectiveStatus !== 'paused') return false;
        } else if (statusFilter === 'admin_suspended') {
          if (
            effectiveStatus !== 'admin_suspended' &&
            effectiveStatus !== 'suspended' &&
            effectiveStatus !== 'revoked'
          ) {
            return false;
          }
        } else if (statusFilter === 'pending_or_unactivated') {
          if (
            effectiveStatus !== 'unactivated' &&
            effectiveStatus !== 'inactive' &&
            effectiveStatus !== 'pending_activation'
          ) {
            return false;
          }
        } else if (effectiveStatus !== statusFilter) {
          return false;
        }
      }

      const normalizedType =
        card.type === 'car'
          ? 'vehicle'
          : card.type === 'personal'
            ? 'personal_card'
            : card.type;
      if (typeFilter !== 'all' && normalizedType !== typeFilter) return false;
      if (query) {
        const matchesTitle = card.title.toLowerCase().includes(query);
        const matchesSerial = card.serialNumber.toLowerCase().includes(query);
        if (!matchesTitle && !matchesSerial) return false;
      }
      return true;
    });
  }, [visibleOwnedCards, statusFilter, typeFilter, searchQuery]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-lg font-extrabold text-[#F3D578]">
            قائمة الكروت المسجلة
          </h2>
          <p className="text-xs text-[#A69E88]">
            يمكنك امتلاك عدد غير محدود من الكروت أو أكثر من كارت من النوع نفسه.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={onReload}
            leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
          <Button
            onClick={() => onNavigate('add_card')}
            leadingIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            إضافة كارت
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-12">
        <div className="relative md:col-span-7">
          <Search
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-[#D4AF37]/75"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الكارت أو الرقم التسلسلي..."
            aria-label="ابحث في كروتي"
            className="min-h-[44px] w-full rounded-xl border border-[#D4AF37]/30 bg-[#09090B] pr-10 pl-4 text-sm text-[#F5F0E1] placeholder:text-[#78715E] transition-colors focus:border-[#D4AF37] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
          />
        </div>

        <div className="md:col-span-5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | CardTypeId)}
            aria-label="تصفية حسب نوع الكارت"
            className="min-h-[44px] w-full rounded-xl border border-[#D4AF37]/30 bg-[#09090B] px-3.5 text-sm text-[#F5F0E1] transition-colors focus:border-[#D4AF37] focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
          >
            <option value="all">جميع أنواع الكروت</option>
            {serviceTypes.map((service) => (
              <option key={service.typeId} value={service.typeId}>
                {service.titleAr}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="تصفية حسب الحالة"
          className="flex items-center gap-1 overflow-x-auto rounded-xl border border-[#D4AF37]/20 bg-[#121216] p-1"
        >
          {STATUS_FILTERS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.value)}
                className={cn(
                  'min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                  active
                    ? 'bg-[#D4AF37] text-[#09090B] font-bold'
                    : 'text-[#C8C0AA] hover:bg-white/5 hover:text-[#F3D578]'
                )}
              >
                {tab.labelAr}
              </button>
            );
          })}
        </div>
      </div>

      {viewState === 'loading' ? (
        <LoadingState message="جارٍ استرجاع قائمة الكروت..." />
      ) : viewState === 'error' ? (
        <ErrorState
          title="تعذر تحميل الكروت"
          description={
            cardsErrorMessage ??
            'تعذر جلب قائمة الكروت حاليًا. يرجى التحقق من الاتصال والمحاولة مرة أخرى.'
          }
          onAction={onReload}
          actionLabel="إعادة المحاولة"
        />
      ) : viewState === 'empty' || filteredCards.length === 0 ? (
        <EmptyState
          title={
            visibleOwnedCards.length === 0 || viewState === 'empty'
              ? 'لا توجد كروت مفعّلة في حسابك حاليًا'
              : 'لا توجد نتائج مطابقة'
          }
          description={
            visibleOwnedCards.length === 0 || viewState === 'empty'
              ? 'عند تفعيل كارت QR جديد على حسابك سيظهر في هذه القائمة.'
              : 'جرّب تغيير معايير البحث أو إزالة التصفية لعرض جميع الكروت.'
          }
          actionLabel={
            visibleOwnedCards.length === 0 || viewState === 'empty'
              ? 'إضافة كارت جديد'
              : 'إعادة ضبط التصفية'
          }
          onAction={() => {
            if (visibleOwnedCards.length === 0 || viewState === 'empty') {
              onNavigate('add_card');
            } else {
              setStatusFilter('all');
              setTypeFilter('all');
              setSearchQuery('');
            }
          }}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredCards.map((card) => (
            <CardListTile
              key={card.id}
              card={card}
              hideSensitiveSerial={hideSensitiveSerial}
              onSelect={onSelectCard}
            />
          ))}
        </div>
      )}
    </div>
  );
};
