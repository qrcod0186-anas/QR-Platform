import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, CreditCard, RefreshCw, ShieldCheck, Unlock } from 'lucide-react';
import { VisitorVisualFingerprint } from '../../components/cards/VisitorVisualFingerprint';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { databaseService } from '../../services/database/databaseService';
import type { CarCardVisitorBlock, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AsyncViewState } from '../../types/ui.types';
import { formatArabicDateTime } from '../../utils/formatters';

interface BlockedVisitorsPageProps {
  cards: QrCard[];
  onNavigate: (route: AppRoute) => void;
  onOpenCardDetails: (cardId: string) => void;
}

export const BlockedVisitorsPage: React.FC<BlockedVisitorsPageProps> = ({
  cards,
  onNavigate,
  onOpenCardDetails,
}) => {
  const [viewState, setViewState] = useState<AsyncViewState>('loading');
  const [blocks, setBlocks] = useState<CarCardVisitorBlock[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const [liftTarget, setLiftTarget] = useState<CarCardVisitorBlock | null>(null);
  const [liftError, setLiftError] = useState<string | null>(null);
  const [isLifting, setIsLifting] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const cardsById = useMemo(() => {
    const map = new Map<string, QrCard>();
    for (const card of cards) {
      map.set(card.id, card);
    }
    return map;
  }, [cards]);

  const loadBlocks = useCallback(async () => {
    setViewState('loading');
    setLoadError(null);

    const res = await databaseService.fetchMyActiveCarVisitorBlocks();
    if (!isMountedRef.current) return;

    if (!res.ok) {
      setBlocks([]);
      setLoadError(res.message);
      setViewState('error');
      return;
    }

    const nextBlocks = res.data ?? [];
    setBlocks(nextBlocks);
    setViewState(nextBlocks.length === 0 ? 'empty' : 'ready');
  }, []);

  useEffect(() => {
    void loadBlocks();
  }, [loadBlocks]);

  const handleConfirmLift = async () => {
    if (!liftTarget || isLifting) return;

    setIsLifting(true);
    setLiftError(null);

    try {
      const target = liftTarget;
      const res = await databaseService.liftCarVisitorBlock(target.blockId);
      if (!isMountedRef.current) return;

      if (!res.ok) {
        setLiftError(res.message);
        return;
      }

      const linkedCard = cardsById.get(target.cardId);
      const cardLabel = linkedCard
        ? `${linkedCard.title} (${linkedCard.serialNumber})`
        : 'الكارت المرتبط';
      const visitorLabel = target.displayCode ?? 'رمز غير متاح';

      setLiftTarget(null);
      setFeedback({
        type: 'success',
        title: 'تم فك الحظر المحلي عن هذا الكارت فقط',
        message: `تم فك حظر الزائر (${visitorLabel}) على الكارت (${cardLabel}) فقط. لن يؤثر ذلك على أي حظر مسجّل على كروتك الأخرى أو على مستوى المنصة.`,
      });

      // Re-fetch authoritative active blocks from database
      await loadBlocks();
    } finally {
      if (isMountedRef.current) {
        setIsLifting(false);
      }
    }
  };

  return (
    <div className="space-y-5">
      <SurfaceCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/15 pb-3">
          <div className="flex items-start gap-2.5">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-[#F3D578]">
                إدارة الزوار المحظورين محليًا
              </h2>
              <p className="text-xs leading-relaxed text-[#A69E88]">
                تُعرض هنا حالات الحظر المحلي النشطة على كروتك فقط، دون كشف أي بيانات تقنية
                أو التأثير على الحظر العام في المنصة.
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="md"
            onClick={() => void loadBlocks()}
            disabled={viewState === 'loading'}
            leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
        </div>

        <AlertBanner
          variant="info"
          message="فك الحظر هنا يخص الكارت المحدد فقط؛ إذا كان الزائر محظورًا على كارت آخر أو على مستوى المنصة، فلن يتأثر ذلك الحظر."
        />

        {feedback && (
          <AlertBanner
            variant={feedback.type}
            title={feedback.title}
            message={feedback.message}
          />
        )}

        {viewState === 'loading' ? (
          <LoadingState message="جارٍ تحميل الزوار المحظورين من قاعدة البيانات..." />
        ) : viewState === 'error' ? (
          <ErrorState
            title="تعذر تحميل قائمة الزوار المحظورين"
            description={loadError ?? 'حدث خطأ أثناء قراءة سجلات الحظر المحلية من الخادم.'}
            actionLabel="إعادة المحاولة"
            onAction={() => void loadBlocks()}
          />
        ) : viewState === 'empty' || blocks.length === 0 ? (
          <EmptyState
            title="لا يوجد زوار محظورون حاليًا"
            description="عند حظر أي زائر من داخل تفاصيل كارت المركبة، سيظهر هنا مع إمكانية فك الحظر المحلي عن ذلك الكارت وحده."
            actionLabel="عرض كروتي"
            onAction={() => onNavigate('my_cards')}
          />
        ) : (
          <div className="space-y-3">
            {blocks.map((block) => {
              const linkedCard = cardsById.get(block.cardId);
              const displayLabel = block.displayCode ?? 'رمز غير متاح';

              return (
                <div
                  key={block.blockId}
                  className="rounded-2xl border border-rose-500/30 bg-rose-950/12 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <VisitorVisualFingerprint
                        visitorDeviceId={block.visitorDeviceId}
                        size={44}
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <ShieldCheck
                            className="h-4 w-4 shrink-0 text-[#D4AF37]"
                            aria-hidden="true"
                          />
                          <code
                            className="font-mono text-sm font-bold tracking-wide text-[#F3D578] tabular-nums"
                            dir="ltr"
                          >
                            {displayLabel}
                          </code>
                        </div>
                        <p className="text-[11px] text-[#A69E88]">
                          حظر محلي لهذا الكارت فقط · بصمة رسومية للتمييز البصري فقط
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 shrink-0">
                      محظور محليًا
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#D4AF37]/12 bg-[#09090B]/70 p-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <span className="flex items-center gap-1.5 text-[11px] text-[#A69E88]">
                        <CreditCard className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                        <span>الكارت المرتبط</span>
                      </span>
                      {linkedCard ? (
                        <button
                          type="button"
                          onClick={() => onOpenCardDetails(linkedCard.id)}
                          className="text-right text-sm font-bold text-[#F5F0E1] hover:text-[#F3D578] transition-colors cursor-pointer"
                        >
                          <span>{linkedCard.title}</span>{' '}
                          <code className="font-mono text-xs text-[#C8C0AA]" dir="ltr">
                            ({linkedCard.serialNumber})
                          </code>
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-[#C8C0AA]">
                          كارت مرتبط بحسابك
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 sm:border-r sm:border-[#D4AF37]/12 sm:pr-3">
                      <span className="block text-[11px] text-[#A69E88]">تاريخ الحظر</span>
                      <span className="block text-xs font-semibold text-[#E5C76B]">
                        {formatArabicDateTime(block.createdAt)}
                      </span>
                    </div>
                  </div>

                  {block.reason && (
                    <div className="rounded-xl border border-[#D4AF37]/12 bg-[#09090B]/55 px-3 py-2 text-xs">
                      <span className="font-semibold text-[#E5C76B]">سبب الحظر: </span>
                      <span className="text-[#F5F0E1] whitespace-pre-wrap">{block.reason}</span>
                    </div>
                  )}

                  <div className="flex justify-end border-t border-[#D4AF37]/15 pt-3">
                    <Button
                      variant="outline"
                      size="md"
                      onClick={() => {
                        setLiftTarget(block);
                        setLiftError(null);
                      }}
                      leadingIcon={<Unlock className="h-4 w-4" aria-hidden="true" />}
                    >
                      فك الحظر
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Lift Local Block Confirmation Modal */}
      <ModalSheet
        isOpen={liftTarget !== null}
        onClose={() => {
          if (!isLifting) {
            setLiftTarget(null);
            setLiftError(null);
          }
        }}
        title="تأكيد فك الحظر المحلي"
      >
        {liftTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#D4AF37]/20 bg-[#09090B] p-3 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <VisitorVisualFingerprint
                    visitorDeviceId={liftTarget.visitorDeviceId}
                    size={30}
                  />
                  <span className="text-[#A69E88]">رمز الزائر:</span>
                </div>
                <code className="font-mono font-bold text-[#F3D578]" dir="ltr">
                  {liftTarget.displayCode ?? 'رمز غير متاح'}
                </code>
              </div>
              <p className="text-[#C8C0AA] leading-relaxed">
                سيتم فك الحظر المحلي عن هذا الكارت فقط
                {cardsById.get(liftTarget.cardId)
                  ? ` (${cardsById.get(liftTarget.cardId)?.title})`
                  : ''}
                . لن يتأثر أي حظر مسجّل على كروتك الأخرى أو الحظر العام في المنصة.
              </p>
            </div>

            {liftError && (
              <AlertBanner
                variant="error"
                title="تعذر فك الحظر المحلي"
                message={liftError}
              />
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setLiftTarget(null);
                  setLiftError(null);
                }}
                disabled={isLifting}
              >
                تراجع
              </Button>
              <Button
                type="button"
                isLoading={isLifting}
                onClick={() => void handleConfirmLift()}
                leadingIcon={<Unlock className="h-4 w-4" aria-hidden="true" />}
              >
                تأكيد فك الحظر
              </Button>
            </div>
          </div>
        )}
      </ModalSheet>
    </div>
  );
};
