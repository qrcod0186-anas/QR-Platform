import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  MessageSquareWarning,
  RefreshCw,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import {
  databaseService,
  MAX_VISITOR_BLOCK_REASON_LENGTH,
  MAX_VISITOR_REPORT_DETAILS_LENGTH,
} from '../../services/database/databaseService';
import type {
  CarAlertVisitorSummary,
  CarCardVisitorBlock,
  CarVisitorAlert,
  CarVisitorReportCategory,
} from '../../types/card.types';
import type { AsyncViewState } from '../../types/ui.types';
import {
  groupCarVisitorAlerts,
  type GroupedCarVisitorAlerts,
} from '../../utils/carVisitorGrouping';
import { cn } from '../../utils/cn';
import { formatArabicDateTime } from '../../utils/formatters';
import { AlertBanner } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { ModalSheet } from '../ui/ModalSheet';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';
import { TextInput } from '../ui/TextInput';
import { VisitorVisualFingerprint } from './VisitorVisualFingerprint';

interface CarVisitorAlertsSectionProps {
  cardId: string;
  cardSerialNumber: string;
  isCardLocked?: boolean;
  isExpanded?: boolean;
  onToggle?: () => void;
}

const ALERT_TYPE_LABELS_AR: Record<string, string> = {
  blocking_vehicle: 'السيارة تعيق الحركة',
  blocked_in: 'السيارة محاصرة أو تغلق المخرج',
  lights_on: 'المصابيح مضاءة',
  window_open: 'النافذة مفتوحة',
  parking_issue: 'مشكلة في الوقوف',
  emergency: 'حالة طارئة',
  damage_notice: 'تنبيه بخصوص أضرار أو خدش',
  wrong_parking: 'وقوف غير مناسب',
  custom: 'تنبيه مخصّص',
  other: 'تنبيه عام',
};

const ALERT_STATUS_LABELS_AR: Record<string, string> = {
  open: 'جديد',
  pending: 'قيد المراجعة',
  new: 'جديد',
  seen: 'تم الاطلاع',
  resolved: 'تم التعامل معه',
  closed: 'مغلق',
  blocked: 'محظور على هذا الكارت',
};

const REPORT_CATEGORY_OPTIONS: Array<{
  value: CarVisitorReportCategory;
  labelAr: string;
  descriptionAr: string;
}> = [
  {
    value: 'spam',
    labelAr: 'إزعاج أو رسائل متكررة',
    descriptionAr: 'إرسال تنبيهات متكررة دون حاجة فعلية.',
  },
  {
    value: 'harassment',
    labelAr: 'مضايقة أو سلوك مسيء',
    descriptionAr: 'استخدام لغة غير لائقة أو محاولة مضايقة.',
  },
  {
    value: 'false_alert',
    labelAr: 'تنبيه كاذب أو غير صحيح',
    descriptionAr: 'الإبلاغ عن مشكلة غير موجودة في الواقع.',
  },
  {
    value: 'automation',
    labelAr: 'استخدام آلي أو مشبوه',
    descriptionAr: 'نشاط يبدو آليًا أو غير بشري.',
  },
  {
    value: 'other',
    labelAr: 'أخرى',
    descriptionAr: 'سبب آخر يحتاج إلى مراجعة.',
  },
];

interface VisitorSummaryEntry {
  status: 'loading' | 'ready' | 'error';
  summary: CarAlertVisitorSummary | null;
  errorMessage?: string;
}

function formatAlertCountLabel(count: number): string {
  if (count === 1) return 'تنبيه واحد';
  if (count === 2) return 'تنبيهان';
  if (count >= 3 && count <= 10) return `${count} تنبيهات`;
  return `${count} تنبيهًا`;
}

export const CarVisitorAlertsSection: React.FC<CarVisitorAlertsSectionProps> = ({
  cardId,
  cardSerialNumber,
  isCardLocked = false,
  isExpanded = true,
  onToggle,
}) => {
  const [viewState, setViewState] = useState<AsyncViewState>('loading');
  const [alerts, setAlerts] = useState<CarVisitorAlert[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Keyed strictly by exact visitorDeviceId (one summary fetch per visitor group)
  const [visitorMap, setVisitorMap] = useState<Record<string, VisitorSummaryEntry>>({});
  const [expandedVisitorIds, setExpandedVisitorIds] = useState<Record<string, boolean>>({});
  const [activeBlockByVisitorId, setActiveBlockByVisitorId] = useState<
    Record<string, CarCardVisitorBlock>
  >({});
  const [blockStatusState, setBlockStatusState] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );
  const [blockStatusError, setBlockStatusError] = useState<string | null>(null);
  const [sectionFeedback, setSectionFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  // Report modal state (retains original visitorDeviceId for RPC submission only)
  const [reportTarget, setReportTarget] = useState<{
    visitorDeviceId: string;
    displayLabel: string;
    isShortCode: boolean;
  } | null>(null);
  const [reportCategory, setReportCategory] = useState<CarVisitorReportCategory>('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState<{
    variant: 'error' | 'warning';
    message: string;
  } | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  // Local block confirmation modal state
  const [blockTarget, setBlockTarget] = useState<{
    visitorDeviceId: string;
    displayLabel: string;
    isShortCode: boolean;
  } | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [blockError, setBlockError] = useState<string | null>(null);
  const [isBlockingVisitor, setIsBlockingVisitor] = useState(false);

  const activeCardIdRef = useRef(cardId);
  activeCardIdRef.current = cardId;
  // Prevents repeating fallback display-code RPC calls when migration is not yet applied
  const displayCodeRpcUnavailableRef = useRef(false);

  const visitorGroups = useMemo(() => groupCarVisitorAlerts(alerts), [alerts]);

  const loadVisitorSummaries = useCallback(
    async (targetCardId: string, groups: GroupedCarVisitorAlerts[]) => {
      if (groups.length === 0) {
        setVisitorMap({});
        return;
      }

      setVisitorMap((prev) => {
        const next = { ...prev };
        for (const group of groups) {
          next[group.visitorDeviceId] = {
            status: 'loading',
            summary: prev[group.visitorDeviceId]?.summary ?? null,
          };
        }
        return next;
      });

      await Promise.all(
        groups.map(async (group) => {
          const summaryRes = await databaseService.fetchCarAlertVisitorSummary(
            group.latestAlert.id
          );
          if (activeCardIdRef.current !== targetCardId) {
            return;
          }

          if (!summaryRes.ok || !summaryRes.data) {
            setVisitorMap((prev) => ({
              ...prev,
              [group.visitorDeviceId]: {
                status: 'error',
                summary: null,
                errorMessage: summaryRes.message || 'تعذر تحميل ملخص الزائر.',
              },
            }));
            return;
          }

          let resolvedSummary: CarAlertVisitorSummary = summaryRes.data;

          // Backward-compatible companion lookup if get_car_alert_visitor_summary
          // does not yet include `display_code`. Never fabricates a client-side code.
          if (!resolvedSummary.displayCode && !displayCodeRpcUnavailableRef.current) {
            const displayRes = await databaseService.fetchCarAlertVisitorDisplayCode(
              group.latestAlert.id
            );
            if (activeCardIdRef.current !== targetCardId) {
              return;
            }

            if (displayRes.ok && displayRes.data) {
              if (displayRes.data.visitorDeviceId === resolvedSummary.visitorDeviceId) {
                resolvedSummary = {
                  ...resolvedSummary,
                  displayCode: displayRes.data.displayCode,
                };
              }
            } else if (
              displayRes.errorCode === 'MIGRATION_REQUIRED' ||
              displayRes.errorCode === 'RPC_ACCESS_DENIED'
            ) {
              displayCodeRpcUnavailableRef.current = true;
            }
          }

          setVisitorMap((prev) => ({
            ...prev,
            [group.visitorDeviceId]: {
              status: 'ready',
              summary: resolvedSummary,
            },
          }));
        })
      );
    },
    []
  );

  const loadActiveBlocks = useCallback(async (targetCardId: string) => {
    setBlockStatusState('loading');
    setBlockStatusError(null);

    const blocksRes = await databaseService.fetchMyActiveCarVisitorBlocks(targetCardId);
    if (activeCardIdRef.current !== targetCardId) {
      return false;
    }

    if (!blocksRes.ok) {
      setActiveBlockByVisitorId({});
      setBlockStatusError(
        blocksRes.message ||
          'تعذر التحقق من حالة الحظر الحالية من قاعدة البيانات. لن يُفترض أن الزائر غير محظور.'
      );
      setBlockStatusState('error');
      return false;
    }

    const nextMap: Record<string, CarCardVisitorBlock> = {};
    for (const block of blocksRes.data ?? []) {
      if (block.cardId === targetCardId && block.status === 'active') {
        nextMap[block.visitorDeviceId] = block;
      }
    }
    setActiveBlockByVisitorId(nextMap);
    setBlockStatusState('ready');
    return true;
  }, []);

  const loadAlerts = useCallback(async () => {
    const targetCardId = cardId;
    setViewState('loading');
    setLoadError(null);

    const [alertsRes] = await Promise.all([
      databaseService.fetchCarVisitorAlerts(targetCardId),
      loadActiveBlocks(targetCardId),
    ]);

    if (activeCardIdRef.current !== targetCardId) {
      return;
    }

    if (!alertsRes.ok) {
      setAlerts([]);
      setVisitorMap({});
      setLoadError(alertsRes.message);
      setViewState('error');
      return;
    }

    const nextAlerts = alertsRes.data ?? [];
    setAlerts(nextAlerts);
    setViewState(nextAlerts.length === 0 ? 'empty' : 'ready');

    const groups = groupCarVisitorAlerts(nextAlerts);
    await loadVisitorSummaries(targetCardId, groups);
  }, [cardId, loadActiveBlocks, loadVisitorSummaries]);

  useEffect(() => {
    displayCodeRpcUnavailableRef.current = false;
    setActiveBlockByVisitorId({});
    setBlockStatusState('loading');
    setBlockStatusError(null);
    setExpandedVisitorIds({});
    setVisitorMap({});
    setSectionFeedback(null);
    setReportTarget(null);
    setBlockTarget(null);
    void loadAlerts();
  }, [cardId, loadAlerts]);

  const toggleVisitorHistory = (visitorDeviceId: string) => {
    setExpandedVisitorIds((prev) => ({
      ...prev,
      [visitorDeviceId]: !prev[visitorDeviceId],
    }));
  };

  const openReportModal = (
    visitorDeviceId: string,
    displayLabel: string,
    isShortCode: boolean
  ) => {
    setReportTarget({ visitorDeviceId, displayLabel, isShortCode });
    setReportCategory('spam');
    setReportDetails('');
    setReportError(null);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || isSubmittingReport) return;

    const trimmedDetails = reportDetails.trim();
    if (trimmedDetails.length > MAX_VISITOR_REPORT_DETAILS_LENGTH) {
      setReportError({
        variant: 'error',
        message: `تفاصيل البلاغ يجب ألا تتجاوز ${MAX_VISITOR_REPORT_DETAILS_LENGTH} حرفًا.`,
      });
      return;
    }

    setIsSubmittingReport(true);
    setReportError(null);

    try {
      const res = await databaseService.submitCarVisitorReport({
        cardId,
        visitorDeviceId: reportTarget.visitorDeviceId,
        category: reportCategory,
        details: trimmedDetails || undefined,
      });

      if (!res.ok) {
        setReportError({
          variant:
            res.errorCode === 'RPC_ACCESS_DENIED' ||
            res.errorCode === 'MIGRATION_REQUIRED'
              ? 'warning'
              : 'error',
          message: res.message,
        });
        return;
      }

      const reportedVisitorId = reportTarget.visitorDeviceId;
      const reportedLabel = reportTarget.displayLabel;
      setReportTarget(null);
      setReportDetails('');
      setSectionFeedback({
        type: 'success',
        title: 'تم إرسال البلاغ بنجاح',
        message: `تم تسجيل البلاغ عن الزائر (${reportedLabel}) للمراجعة. لا يؤدي البلاغ إلى حظر تلقائي.`,
      });

      const matchingGroup = visitorGroups.find(
        (group) => group.visitorDeviceId === reportedVisitorId
      );
      if (matchingGroup) {
        void loadVisitorSummaries(cardId, [matchingGroup]);
      }
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const openBlockModal = (
    visitorDeviceId: string,
    displayLabel: string,
    isShortCode: boolean
  ) => {
    setBlockTarget({ visitorDeviceId, displayLabel, isShortCode });
    setBlockReason('');
    setBlockError(null);
  };

  const handleConfirmLocalBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTarget || isBlockingVisitor) return;

    const trimmedReason = blockReason.trim();
    if (trimmedReason.length > MAX_VISITOR_BLOCK_REASON_LENGTH) {
      setBlockError(`سبب الحظر يجب ألا يتجاوز ${MAX_VISITOR_BLOCK_REASON_LENGTH} حرفًا.`);
      return;
    }

    setIsBlockingVisitor(true);
    setBlockError(null);

    try {
      const res = await databaseService.blockCarVisitorByCardOwner({
        cardId,
        visitorDeviceId: blockTarget.visitorDeviceId,
        reason: trimmedReason || undefined,
      });

      if (!res.ok) {
        setBlockError(res.message);
        return;
      }

      const blockedLabel = blockTarget.displayLabel;
      setBlockTarget(null);
      setBlockReason('');

      // Re-fetch authoritative persisted block state from database
      const refreshed = await loadActiveBlocks(cardId);
      setSectionFeedback(
        refreshed
          ? {
              type: 'success',
              title: 'تم حظر الزائر على هذا الكارت فقط',
              message: `تم منع الزائر (${blockedLabel}) من إرسال تنبيهات على الكارت (${cardSerialNumber}) فقط دون التأثير على كروتك الأخرى.`,
            }
          : {
              type: 'warning',
              title: 'تم تنفيذ الحظر وتعذر إعادة جلب القائمة',
              message: `تم تسجيل حظر الزائر (${blockedLabel}) على الكارت (${cardSerialNumber})، لكن تعذر تحديث حالة الحظر من قاعدة البيانات حاليًا. يرجى الضغط على "تحديث".`,
            }
      );
    } finally {
      setIsBlockingVisitor(false);
    }
  };

  return (
    <SurfaceCard
      padding="none"
      className={cn(
        'overflow-hidden transition-colors',
        onToggle && isExpanded && 'border-[#D4AF37]/40'
      )}
    >
      {onToggle ? (
        <button
          type="button"
          id="card-accordion-trigger-visitor-alerts"
          aria-expanded={isExpanded}
          aria-controls="card-accordion-panel-visitor-alerts"
          onClick={onToggle}
          className="flex w-full items-center justify-between gap-3 px-4 py-4 text-right transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4AF37] cursor-pointer sm:px-5"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <MessageSquareWarning
              className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]"
              aria-hidden="true"
            />
            <div className="space-y-0.5 min-w-0">
              <h3 className="text-base font-bold text-[#F3D578]">
                تنبيهات زوار المركبة وإدارة الزوار
              </h3>
              <p className="text-xs text-[#A69E88]">
                تُجمَّع تنبيهات كل زائر في بطاقة واحدة مع بصمة رسومية ورمز عرض موحّد دون كشف أي
                بيانات تقنية أو شخصية.
              </p>
            </div>
          </div>
          <ChevronDown
            className={cn(
              'h-5 w-5 shrink-0 text-[#D4AF37] transition-transform duration-200',
              isExpanded && 'rotate-180'
            )}
            aria-hidden="true"
          />
        </button>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/15 px-4 py-4 sm:px-5">
          <div className="flex items-start gap-2.5">
            <MessageSquareWarning
              className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <h3 className="text-base font-bold text-[#F3D578]">
                تنبيهات زوار المركبة وإدارة الزوار
              </h3>
              <p className="text-xs text-[#A69E88]">
                تُجمَّع تنبيهات كل زائر في بطاقة واحدة مع بصمة رسومية ورمز عرض موحّد دون كشف أي
                بيانات تقنية أو شخصية.
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="md"
            onClick={() => void loadAlerts()}
            disabled={viewState === 'loading'}
            leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
        </div>
      )}

      <div
        id="card-accordion-panel-visitor-alerts"
        role={onToggle ? 'region' : undefined}
        aria-labelledby={onToggle ? 'card-accordion-trigger-visitor-alerts' : undefined}
        aria-hidden={onToggle ? !isExpanded : undefined}
        className={cn(
          'grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out',
          !onToggle || isExpanded
            ? 'grid-rows-[1fr] opacity-100 visible'
            : 'grid-rows-[0fr] opacity-0 invisible'
        )}
      >
        <div className="overflow-hidden">
          <div
            className={cn(
              'space-y-4 px-4 py-4 sm:px-5',
              onToggle && 'border-t border-[#D4AF37]/15'
            )}
          >
            {onToggle && (
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => void loadAlerts()}
                  disabled={viewState === 'loading'}
                  leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                >
                  تحديث
                </Button>
              </div>
            )}

      <AlertBanner
        variant="info"
        message="عدد التنبيهات يعكس التنبيهات المرسلة لهذا الكارت فقط وليس عدد الزيارات أو دليل إساءة. عدد البلاغات السابقة هو مؤشر بلاغات مسجّلة فقط ولا يفعّل أي حظر تلقائي."
      />

      {isCardLocked && (
        <AlertBanner
          variant="warning"
          title="إجراءات الإبلاغ والحظر متوقفة مؤقتًا"
          message="هذا الكارت موقوف إداريًا حاليًا، لذا تم تعطيل إجراءات الإبلاغ والحظر المحلي عليه."
        />
      )}

      {blockStatusState === 'error' && blockStatusError && (
        <AlertBanner
          variant="warning"
          title="تعذر التحقق من حالة الحظر المحلية"
          message={`${blockStatusError} تم تعطيل إظهار الزوار كغير محظورين أو تنفيذ حظر جديد حتى تنجح إعادة القراءة.`}
        />
      )}

      {sectionFeedback && (
        <AlertBanner
          variant={sectionFeedback.type}
          title={sectionFeedback.title}
          message={sectionFeedback.message}
        />
      )}

      {viewState === 'loading' ? (
        <LoadingState message="جارٍ تحميل تنبيهات زوار هذا الكارت..." />
      ) : viewState === 'error' ? (
        <ErrorState
          title="تعذر تحميل تنبيهات الزوار"
          description={loadError ?? 'حدث خطأ أثناء قراءة تنبيهات الزوار من الخادم.'}
          actionLabel="إعادة المحاولة"
          onAction={() => void loadAlerts()}
        />
      ) : viewState === 'empty' || visitorGroups.length === 0 ? (
        <EmptyState
          title="لا توجد تنبيهات زوار لهذا الكارت"
          description="عند إرسال أي زائر تنبيهًا بخصوص هذه المركبة، سيظهر هنا مجمَّعًا مع بصمته الرسومية ورمز العرض وخيارات الإبلاغ أو الحظر المحلي."
        />
      ) : (
        <div className="space-y-3">
          {visitorGroups.map((group) => {
            const visitorEntry = visitorMap[group.visitorDeviceId];
            const summary = visitorEntry?.summary ?? null;
            const hasShortCode = Boolean(summary?.displayCode);
            const displayLabel = summary?.displayCode ?? summary?.visitorCode ?? 'QZ-—';
            const isBlockStateUnknown = blockStatusState !== 'ready';
            const isLocallyBlocked =
              blockStatusState === 'ready' &&
              Boolean(activeBlockByVisitorId[group.visitorDeviceId]);
            const isExpanded = Boolean(expandedVisitorIds[group.visitorDeviceId]);
            const extraAlerts = group.alerts.slice(1);
            const latestAlertLabel =
              ALERT_TYPE_LABELS_AR[group.latestAlert.alertType] ??
              group.latestAlert.alertType;
            const latestStatusLabel = isLocallyBlocked
              ? 'محظور على هذا الكارت'
              : isBlockStateUnknown
                ? blockStatusState === 'loading'
                  ? 'جارٍ التحقق من الحظر'
                  : 'حالة الحظر غير متاحة'
                : (ALERT_STATUS_LABELS_AR[group.latestAlert.status.toLowerCase()] ??
                  group.latestAlert.status);

            return (
              <div
                key={group.visitorDeviceId}
                className={cn(
                  'rounded-2xl border p-4 space-y-3.5',
                  isLocallyBlocked
                    ? 'border-rose-500/35 bg-rose-950/15'
                    : isBlockStateUnknown
                      ? 'border-amber-500/25 bg-[#09090B]/75'
                      : 'border-[#D4AF37]/20 bg-[#09090B]/75'
                )}
              >
                {/* Visitor Identity Header: Visual Fingerprint + Short Display Code */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <VisitorVisualFingerprint
                      visitorDeviceId={group.visitorDeviceId}
                      size={46}
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShieldCheck
                          className="h-4 w-4 shrink-0 text-[#D4AF37]"
                          aria-hidden="true"
                        />
                        {visitorEntry?.status === 'loading' && !summary ? (
                          <span className="text-xs text-[#C8C0AA]">
                            جارٍ تحميل رمز الزائر...
                          </span>
                        ) : summary ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <code
                              className="font-mono text-sm font-bold tracking-wide text-[#F3D578] tabular-nums"
                              dir="ltr"
                            >
                              {displayLabel}
                            </code>
                            {!hasShortCode && (
                              <span className="text-[10px] text-[#A69E88]">
                                (رمز سابق)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-amber-300">
                            {visitorEntry?.errorMessage ?? 'رمز الزائر غير متاح'}
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-[#A69E88]">
                        بصمة رسومية ثابتة للتمييز البصري فقط — ليست إثباتًا لهوية الشخص.
                      </p>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold shrink-0',
                      isLocallyBlocked
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                        : isBlockStateUnknown
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                          : 'border-[#D4AF37]/25 bg-[#D4AF37]/10 text-[#E5C76B]'
                    )}
                  >
                    {isLocallyBlocked && (
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isLocallyBlocked
                        ? 'محظور على هذا الكارت'
                        : blockStatusState === 'loading'
                          ? 'جارٍ التحقق من الحظر...'
                          : blockStatusState === 'error'
                            ? 'حالة الحظر غير متاحة'
                            : formatAlertCountLabel(group.alertCountOnCard)}
                    </span>
                  </span>
                </div>

                {/* Separated Metrics: Alerts on Card vs Previous Reports vs Last Alert Timestamp */}
                <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#D4AF37]/12 bg-[#111114]/80 p-3 sm:grid-cols-3">
                  <div className="space-y-0.5">
                    <span className="block text-[11px] text-[#A69E88]">
                      تنبيهات هذا الكارت
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-sm font-bold text-[#F5F0E1] tabular-nums">
                        {group.alertCountOnCard}
                      </span>
                      <span className="text-[10px] text-[#78715E]">
                        (ليست عدد زيارات)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-0.5 sm:border-r sm:border-[#D4AF37]/12 sm:pr-3">
                    <span className="block text-[11px] text-[#A69E88]">
                      البلاغات السابقة
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-sm font-bold text-[#F5F0E1] tabular-nums">
                        {summary ? summary.previousReportCount : '—'}
                      </span>
                      <span className="text-[10px] text-[#78715E]">
                        (مؤشر بلاغات فقط)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-0.5 sm:border-r sm:border-[#D4AF37]/12 sm:pr-3">
                    <span className="flex items-center gap-1 text-[11px] text-[#A69E88]">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>آخر تنبيه على الكارت</span>
                    </span>
                    <span className="block text-xs font-semibold text-[#E5C76B]">
                      {formatArabicDateTime(group.lastAlertAt)}
                    </span>
                  </div>
                </div>

                {/* Latest Alert Summary */}
                <div className="rounded-xl border border-[#D4AF37]/15 bg-[#09090B]/60 p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-bold text-[#F3D578]">
                        {latestAlertLabel}
                      </span>
                      <span aria-hidden="true" className="text-[#78715E]">
                        ·
                      </span>
                      <span className="text-[#A69E88]">
                        {formatArabicDateTime(group.latestAlert.createdAt)}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#C8C0AA]">
                      {latestStatusLabel}
                    </span>
                  </div>
                  {group.latestAlert.customDetails && (
                    <p className="text-sm leading-relaxed text-[#F5F0E1] whitespace-pre-wrap">
                      {group.latestAlert.customDetails}
                    </p>
                  )}
                </div>

                {/* Expandable Alert History when Visitor Has Multiple Alerts */}
                {extraAlerts.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleVisitorHistory(group.visitorDeviceId)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5C76B] hover:text-[#F3D578] transition-colors cursor-pointer"
                      aria-expanded={isExpanded}
                    >
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {isExpanded
                          ? 'إخفاء التنبيهات السابقة'
                          : `عرض التنبيهات السابقة (${extraAlerts.length})`}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="space-y-2 border-r-2 border-[#D4AF37]/25 pr-3">
                        {extraAlerts.map((item) => {
                          const itemLabel =
                            ALERT_TYPE_LABELS_AR[item.alertType] ?? item.alertType;
                          const itemStatus =
                            ALERT_STATUS_LABELS_AR[item.status.toLowerCase()] ??
                            item.status;
                          return (
                            <div
                              key={item.id}
                              className="rounded-lg border border-[#D4AF37]/12 bg-[#09090B]/50 p-2.5 space-y-1 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-semibold text-[#E5C76B]">
                                    {itemLabel}
                                  </span>
                                  <span aria-hidden="true" className="text-[#78715E]">
                                    ·
                                  </span>
                                  <span className="text-[#A69E88]">
                                    {formatArabicDateTime(item.createdAt)}
                                  </span>
                                </div>
                                <span className="text-[11px] text-[#A69E88]">
                                  {itemStatus}
                                </span>
                              </div>
                              {item.customDetails && (
                                <p className="text-[#E5DEC9] leading-relaxed whitespace-pre-wrap">
                                  {item.customDetails}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Owner Actions (always use original visitorDeviceId for RPCs) */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#D4AF37]/15 pt-3">
                  <Button
                    variant="outline"
                    size="md"
                    disabled={isCardLocked}
                    onClick={() =>
                      openReportModal(
                        group.visitorDeviceId,
                        displayLabel,
                        hasShortCode
                      )
                    }
                    leadingIcon={<Flag className="h-4 w-4" aria-hidden="true" />}
                  >
                    إبلاغ عن الزائر
                  </Button>

                  <Button
                    variant={isLocallyBlocked || isBlockStateUnknown ? 'secondary' : 'danger'}
                    size="md"
                    disabled={isCardLocked || isLocallyBlocked || isBlockStateUnknown}
                    onClick={() =>
                      openBlockModal(
                        group.visitorDeviceId,
                        displayLabel,
                        hasShortCode
                      )
                    }
                    leadingIcon={<Ban className="h-4 w-4" aria-hidden="true" />}
                  >
                    {isLocallyBlocked
                      ? 'محظور على هذا الكارت'
                      : blockStatusState === 'loading'
                        ? 'جارٍ التحقق من الحظر...'
                        : blockStatusState === 'error'
                          ? 'حالة الحظر غير متاحة'
                          : 'حظر على هذا الكارت'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

          </div>
        </div>
      </div>

      {/* Report Visitor Modal */}
      <ModalSheet
        isOpen={reportTarget !== null}
        onClose={() => {
          if (!isSubmittingReport) {
            setReportTarget(null);
            setReportError(null);
          }
        }}
        title="الإبلاغ عن زائر للمراجعة"
      >
        {reportTarget && (
          <form onSubmit={handleSubmitReport} className="space-y-4" noValidate>
            <div className="rounded-xl border border-[#D4AF37]/20 bg-[#09090B] p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <VisitorVisualFingerprint
                    visitorDeviceId={reportTarget.visitorDeviceId}
                    size={28}
                  />
                  <span className="text-[#A69E88]">
                    {reportTarget.isShortCode
                      ? 'رمز الزائر المختصر:'
                      : 'رمز الزائر (سابق):'}
                  </span>
                </div>
                <code className="font-mono font-bold text-[#F3D578]" dir="ltr">
                  {reportTarget.displayLabel}
                </code>
              </div>
              <p className="text-[#A69E88] leading-relaxed">
                يُرسل البلاغ للمراجعة فقط ولا يؤدي إلى حظر تلقائي، كما لا يُعد إثباتًا لإساءة.
              </p>
            </div>

            {reportError && (
              <AlertBanner
                variant={reportError.variant}
                title={
                  reportError.variant === 'warning'
                    ? 'الإبلاغ غير مفعّل حاليًا على قاعدة البيانات'
                    : 'تعذر إرسال البلاغ'
                }
                message={reportError.message}
              />
            )}

            <fieldset className="space-y-2" disabled={isSubmittingReport}>
              <legend className="text-sm font-semibold text-[#E5C76B] mb-2">
                اختر فئة البلاغ
              </legend>
              <div className="space-y-2">
                {REPORT_CATEGORY_OPTIONS.map((option) => {
                  const selected = reportCategory === option.value;
                  return (
                    <label
                      key={option.value}
                      className={cn(
                        'flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors',
                        selected
                          ? 'border-[#D4AF37] bg-[#D4AF37]/12'
                          : 'border-[#D4AF37]/20 bg-[#09090B]/70 hover:border-[#D4AF37]/45'
                      )}
                    >
                      <input
                        type="radio"
                        name="visitor-report-category"
                        value={option.value}
                        checked={selected}
                        onChange={() => setReportCategory(option.value)}
                        className="mt-1 accent-[#D4AF37]"
                      />
                      <span className="space-y-0.5">
                        <span className="block text-sm font-semibold text-[#F5F0E1]">
                          {option.labelAr}
                        </span>
                        <span className="block text-xs text-[#A69E88]">
                          {option.descriptionAr}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="visitor-report-details"
                  className="text-sm font-semibold text-[#E5C76B]"
                >
                  تفاصيل إضافية (اختياري)
                </label>
                <span
                  className={cn(
                    'text-[11px] tabular-nums',
                    reportDetails.length > MAX_VISITOR_REPORT_DETAILS_LENGTH
                      ? 'text-rose-300 font-bold'
                      : 'text-[#A69E88]'
                  )}
                  dir="ltr"
                >
                  {reportDetails.length} / {MAX_VISITOR_REPORT_DETAILS_LENGTH}
                </span>
              </div>
              <textarea
                id="visitor-report-details"
                rows={4}
                maxLength={MAX_VISITOR_REPORT_DETAILS_LENGTH}
                value={reportDetails}
                onChange={(e) => {
                  setReportDetails(e.target.value);
                  if (reportError) setReportError(null);
                }}
                disabled={isSubmittingReport}
                placeholder="اكتب وصفًا مختصرًا للواقعة إن رغبت (حد أقصى 2000 حرف)..."
                className="w-full rounded-xl border border-[#D4AF37]/30 bg-[#09090B] px-4 py-2.5 text-sm text-[#F5F0E1] placeholder:text-[#78715E] transition-colors hover:border-[#D4AF37]/55 focus:border-[#D4AF37] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#D4AF37]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setReportTarget(null);
                  setReportError(null);
                }}
                disabled={isSubmittingReport}
              >
                إلغاء
              </Button>
              <Button type="submit" isLoading={isSubmittingReport}>
                إرسال البلاغ
              </Button>
            </div>
          </form>
        )}
      </ModalSheet>

      {/* Local Card-Only Block Confirmation Modal */}
      <ModalSheet
        isOpen={blockTarget !== null}
        onClose={() => {
          if (!isBlockingVisitor) {
            setBlockTarget(null);
            setBlockError(null);
          }
        }}
        title="تأكيد حظر الزائر على هذا الكارت فقط"
      >
        {blockTarget && (
          <form onSubmit={handleConfirmLocalBlock} className="space-y-4" noValidate>
            <AlertBanner
              variant="warning"
              title="حظر محلي لهذا الكارت فقط"
              message={`سيتم حظر الزائر (${blockTarget.displayLabel}) من التفاعل مع الكارت (${cardSerialNumber}) فقط. لن يؤثر هذا الحظر على كروتك الأخرى ولن يُعد حظرًا عامًا على المنصة.`}
            />

            {blockError && (
              <AlertBanner
                variant="error"
                title="تعذر تنفيذ الحظر المحلي"
                message={blockError}
              />
            )}

            <TextInput
              id="visitor-block-reason"
              label="سبب الحظر (اختياري)"
              placeholder="مثال: تكرار تنبيهات غير صحيحة"
              value={blockReason}
              maxLength={MAX_VISITOR_BLOCK_REASON_LENGTH}
              onChange={(e) => {
                setBlockReason(e.target.value);
                if (blockError) setBlockError(null);
              }}
              disabled={isBlockingVisitor}
              hint={`اختياري — حد أقصى ${MAX_VISITOR_BLOCK_REASON_LENGTH} حرفًا.`}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setBlockTarget(null);
                  setBlockError(null);
                }}
                disabled={isBlockingVisitor}
              >
                تراجع
              </Button>
              <Button type="submit" variant="danger" isLoading={isBlockingVisitor}>
                تأكيد الحظر على هذا الكارت
              </Button>
            </div>
          </form>
        )}
      </ModalSheet>
    </SurfaceCard>
  );
};
