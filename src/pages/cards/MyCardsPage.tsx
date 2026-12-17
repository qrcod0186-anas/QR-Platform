import React, { useMemo, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { CardListTile } from '../../components/cards/CardListTile';
import { Button } from '../../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateViews';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardStatus, CardTypeId, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AsyncViewState } from '../../types/ui.types';
import { cn } from '../../utils/cn';

interface MyCardsPageProps {
  isDemoMode: boolean;
  cards: QrCard[];
  viewState: AsyncViewState;
  cardsErrorMessage: string | null;
  hideSensitiveSerial: boolean;
  onChangeViewState: (state: AsyncViewState) => void;
  onReload: () => void;
  onSelectCard: (cardId: string) => void;
  onNavigate: (route: AppRoute) => void;
}

const STATUS_FILTERS: Array<{ value: 'all' | CardStatus; labelAr: string }> = [
  { value: 'all', labelAr: 'الكل' },
  { value: 'active', labelAr: 'مفعّل' },
  { value: 'unactivated', labelAr: 'غير مفعّل' },
  { value: 'paused', labelAr: 'موقوف' },
  { value: 'gifted', labelAr: 'مُهدى' },
];

export const MyCardsPage: React.FC<MyCardsPageProps> = ({
  isDemoMode,
  cards,
  viewState,
  cardsErrorMessage,
  hideSensitiveSerial,
  onChangeViewState,
  onReload,
  onSelectCard,
  onNavigate,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | CardStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | CardTypeId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const serviceTypes = cardServiceRegistry.getActiveCatalog();

  const filteredCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'paused') {
          if (card.status !== 'paused' && card.status !== 'suspended') return false;
        } else if (card.status !== statusFilter) {
          return false;
        }
      }
      const normalizedType = card.type === 'car' ? 'vehicle' : card.type;
      if (typeFilter !== 'all' && normalizedType !== typeFilter) return false;
      if (query) {
        const matchesTitle = card.title.toLowerCase().includes(query);
        const matchesSerial = card.serialNumber.toLowerCase().includes(query);
        const matchesQr = (card.qrIdentity ?? '').toLowerCase().includes(query);
        if (!matchesTitle && !matchesSerial && !matchesQr) return false;
      }
      return true;
    });
  }, [cards, statusFilter, typeFilter, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Header & Add Card CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            قائمة الكروت المسجلة
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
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

      {/* Search & Filters */}
      <div className="grid gap-3 md:grid-cols-12">
        <div className="relative md:col-span-7">
          <Search
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الكارت أو الرقم التسلسلي..."
            aria-label="ابحث في كروتي"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pr-10 pl-4 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | CardTypeId)}
            aria-label="تصفية حسب نوع الكارت"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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

      {/* Interactive Status Filter Tabs & Optional Demo State Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="تصفية حسب الحالة"
          className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800/80"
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
                  'min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                )}
              >
                {tab.labelAr}
              </button>
            );
          })}
        </div>

        {isDemoMode && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="view-state-preview" className="text-slate-500 whitespace-nowrap dark:text-slate-400">
              حالة العرض:
            </label>
            <select
              id="view-state-preview"
              value={viewState}
              onChange={(e) => onChangeViewState(e.target.value as AsyncViewState)}
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="ready">بيانات تجريبية</option>
              <option value="loading">حالة التحميل</option>
              <option value="empty">حالة الفراغ</option>
              <option value="error">حالة الخطأ</option>
            </select>
          </div>
        )}
      </div>

      {/* Main Content Area by View State */}
      {viewState === 'loading' ? (
        <LoadingState message="جارٍ استرجاع قائمة الكروت..." />
      ) : viewState === 'error' ? (
        <ErrorState
          title="تعذر تحميل الكروت"
          description={
            cardsErrorMessage ??
            'تعذر جلب قائمة الكروت حاليًا. يرجى التحقق من الاتصال والمحاولة مرة أخرى.'
          }
          onAction={() => (isDemoMode ? onChangeViewState('ready') : onReload())}
          actionLabel={isDemoMode ? 'العودة للبيانات التجريبية' : 'إعادة المحاولة'}
        />
      ) : viewState === 'empty' || filteredCards.length === 0 ? (
        <EmptyState
          title={
            cards.length === 0 || viewState === 'empty'
              ? 'لا توجد كروت مفعّلة في حسابك حاليًا'
              : 'لا توجد نتائج مطابقة'
          }
          description={
            cards.length === 0 || viewState === 'empty'
              ? 'عند تفعيل كارت QR جديد على حسابك سيظهر في هذه القائمة.'
              : 'جرّب تغيير معايير البحث أو إزالة التصفية لعرض جميع الكروت.'
          }
          actionLabel={cards.length === 0 || viewState === 'empty' ? 'إضافة كارت جديد' : 'إعادة ضبط التصفية'}
          onAction={() => {
            if (cards.length === 0 || viewState === 'empty') {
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
