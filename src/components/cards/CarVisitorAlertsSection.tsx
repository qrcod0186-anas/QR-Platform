import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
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
  CarVisitorAlert,
  CarVisitorReportCategory,
} from '../../types/card.types';
import type { AsyncViewState } from '../../types/ui.types';
import { cn } from '../../utils/cn';
import { formatArabicDateTime } from '../../utils/formatters';
import { AlertBanner } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { ModalSheet } from '../ui/ModalSheet';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';
import { TextInput } from '../ui/TextInput';

interface CarVisitorAlertsSectionProps {
  cardId: string;
  cardSerialNumber: string;
  isCardLocked?: boolean;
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

interface AlertVisitorEntry {
  status: 'loading' | 'ready' | 'error';
  summary: CarAlertVisitorSummary | null;
  errorMessage?: string;
}

export const CarVisitorAlertsSection: React.FC<CarVisitorAlertsSectionProps> = ({
  cardId,
  cardSerialNumber,
  isCardLocked = false,
}) => {
  const [viewState, setViewState] = useState<AsyncViewState>('loading');
  const [alerts, setAlerts] = useState<CarVisitorAlert[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [visitorMap, setVisitorMap] = useState<Record<string, AlertVisitorEntry>>({});
  const [blockedVisitorIds, setBlockedVisitorIds] = useState<Record<string, boolean>>({});
  const [sectionFeedback, setSectionFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    alert: CarVisitorAlert;
    visitorCode: string;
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
    alert: CarVisitorAlert;
    visitorCode: string;
  } | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [blockError, setBlockError] = useState<string | null>(null);
  const [isBlockingVisitor, setIsBlockingVisitor] = useState(false);

  const activeCardIdRef = useRef(cardId);
  activeCardIdRef.current = cardId;

  const loadVisitorSummaries = useCallback(
    async (targetCardId: string, loadedAlerts: CarVisitorAlert[]) => {
      if (loadedAlerts.length === 0) {
        setVisitorMap({});
        return;
      }

      const initialMap: Record<string, AlertVisitorEntry> = {};
      for (const alert of loadedAlerts) {
        initialMap[alert.id] = { status: 'loading', summary: null };
      }
      setVisitorMap(initialMap);

      await Promise.all(
        loadedAlerts.map(async (alert) => {
          const res = await databaseService.fetchCarAlertVisitorSummary(alert.id);
          if (activeCardIdRef.current !== targetCardId) {
            return;
          }
          setVisitorMap((prev) => ({
            ...prev,
            [alert.id]:
              res.ok && res.data
                ? { status: 'ready', summary: res.data }
                : {
                    status: 'error',
                    summary: null,
                    errorMessage: res.message || 'تعذر تحميل ملخص الزائر.',
                  },
          }));
        })
      );
    },
    []
  );

  const loadAlerts = useCallback(async () => {
    const targetCardId = cardId;
    setViewState('loading');
    setLoadError(null);

    const res = await databaseService.fetchCarVisitorAlerts(targetCardId);
    if (activeCardIdRef.current !== targetCardId) {
      return;
    }

    if (!res.ok) {
      setAlerts([]);
      setVisitorMap({});
      setLoadError(res.message);
      setViewState('error');
      return;
    }

    const nextAlerts = res.data ?? [];
    setAlerts(nextAlerts);
    setViewState(nextAlerts.length === 0 ? 'empty' : 'ready');

    await loadVisitorSummaries(targetCardId, nextAlerts);
  }, [cardId, loadVisitorSummaries]);

  useEffect(() => {
    setBlockedVisitorIds({});
    setSectionFeedback(null);
    setReportTarget(null);
    setBlockTarget(null);
    void loadAlerts();
  }, [cardId, loadAlerts]);

  const openReportModal = (alert: CarVisitorAlert, visitorCode: string) => {
    setReportTarget({ alert, visitorCode });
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
        visitorDeviceId: reportTarget.alert.visitorDeviceId,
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

      const reportedVisitorId = reportTarget.alert.visitorDeviceId;
      const reportedVisitorCode = reportTarget.visitorCode;
      setReportTarget(null);
      setReportDetails('');
      setSectionFeedback({
        type: 'success',
        title: 'تم إرسال البلاغ بنجاح',
        message: `تم تسجيل البلاغ عن الزائر (${reportedVisitorCode}) للمراجعة. لا يؤدي البلاغ إلى حظر تلقائي.`,
      });

      // Refresh previous_report_count from the server RPC for alerts by the same visitor
      const matchingAlerts = alerts.filter(
        (item) => item.visitorDeviceId === reportedVisitorId
      );
      if (matchingAlerts.length > 0) {
        void loadVisitorSummaries(cardId, matchingAlerts);
      }
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const openBlockModal = (alert: CarVisitorAlert, visitorCode: string) => {
    setBlockTarget({ alert, visitorCode });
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
        visitorDeviceId: blockTarget.alert.visitorDeviceId,
        reason: trimmedReason || undefined,
      });

      if (!res.ok) {
        setBlockError(res.message);
        return;
      }

      const blockedVisitorId = blockTarget.alert.visitorDeviceId;
      const blockedVisitorCode = blockTarget.visitorCode;
      setBlockedVisitorIds((prev) => ({
        ...prev,
        [blockedVisitorId]: true,
      }));
      setBlockTarget(null);
      setBlockReason('');
      setSectionFeedback({
        type: 'success',
        title: 'تم حظر الزائر على هذا الكارت فقط',
        message: `تم منع الزائر (${blockedVisitorCode}) من إرسال تنبيهات على الكارت (${cardSerialNumber}) فقط دون التأثير على كروتك الأخرى.`,
      });
    } finally {
      setIsBlockingVisitor(false);
    }
  };

  return (
    <SurfaceCard padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/15 pb-3">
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
              تُعرض التنبيهات المرتبطة بهذا الكارت فقط مع رمز زائر موحّد دون كشف أي بيانات تقنية
              أو شخصية.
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

      <AlertBanner
        variant="info"
        message="عدد البلاغات السابقة هو مؤشر بلاغات مسجّلة فقط ولا يُعد دليلًا على ثبوت إساءة، كما لا يفعّل أي حظر تلقائي."
      />

      {isCardLocked && (
        <AlertBanner
          variant="warning"
          title="إجراءات الإبلاغ والحظر متوقفة مؤقتًا"
          message="هذا الكارت موقوف إداريًا حاليًا، لذا تم تعطيل إجراءات الإبلاغ والحظر المحلي عليه."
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
      ) : viewState === 'empty' || alerts.length === 0 ? (
        <EmptyState
          title="لا توجد تنبيهات زوار لهذا الكارت"
          description="عند إرسال أي زائر تنبيهًا بخصوص هذه المركبة، سيظهر هنا مع رمز الزائر الموحّد وخيارات الإبلاغ أو الحظر المحلي."
        />
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const visitorEntry = visitorMap[alert.id];
            const summary = visitorEntry?.summary ?? null;
            const visitorCode = summary?.visitorCode ?? 'QZ-—';
            const isLocallyBlocked =
              Boolean(blockedVisitorIds[alert.visitorDeviceId]) ||
              alert.status.toLowerCase().includes('blocked');
            const alertLabel = ALERT_TYPE_LABELS_AR[alert.alertType] ?? alert.alertType;
            const statusLabel = isLocallyBlocked
              ? 'محظور على هذا الكارت'
              : (ALERT_STATUS_LABELS_AR[alert.status.toLowerCase()] ?? alert.status);

            return (
              <div
                key={alert.id}
                className={cn(
                  'rounded-2xl border p-4 space-y-3',
                  isLocallyBlocked
                    ? 'border-rose-500/35 bg-rose-950/15'
                    : 'border-[#D4AF37]/20 bg-[#09090B]/70'
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-bold text-[#F3D578]">{alertLabel}</span>
                      <span aria-hidden="true" className="text-[#78715E]">
                        ·
                      </span>
                      <span className="text-[#A69E88]">
                        {formatArabicDateTime(alert.createdAt)}
                      </span>
                    </div>
                    {alert.customDetails && (
                      <p className="text-sm leading-relaxed text-[#F5F0E1] whitespace-pre-wrap">
                        {alert.customDetails}
                      </p>
                    )}
                  </div>

                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold',
                      isLocallyBlocked
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                        : 'border-[#D4AF37]/25 bg-[#D4AF37]/10 text-[#E5C76B]'
                    )}
                  >
                    {isLocallyBlocked && (
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{statusLabel}</span>
                  </span>
                </div>

                {/* Anonymized Visitor Identity Summary */}
                <div className="flex flex-col justify-between gap-3 border-t border-[#D4AF37]/15 pt-3 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck
                        className="h-4 w-4 text-[#D4AF37]"
                        aria-hidden="true"
                      />
                      <span className="text-[#A69E88]">رمز الزائر:</span>
                      {visitorEntry?.status === 'loading' ? (
                        <span className="text-[#C8C0AA]">جارٍ التحميل...</span>
                      ) : summary ? (
                        <code
                          className="font-mono font-bold text-[#F5F0E1] tabular-nums"
                          dir="ltr"
                        >
                          {summary.visitorCode}
                        </code>
                      ) : (
                        <span className="text-amber-300">
                          {visitorEntry?.errorMessage ?? 'غير متاح'}
                        </span>
                      )}
                    </div>

                    {summary && (
                      <div className="flex items-center gap-1.5 text-[#C8C0AA]">
                        <span className="text-[#A69E88]">البلاغات السابقة:</span>
                        <span className="font-bold text-[#F5F0E1] tabular-nums">
                          {summary.previousReportCount}
                        </span>
                        <span className="text-[11px] text-[#78715E]">
                          (بلاغات سابقة فقط)
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="md"
                      disabled={isCardLocked}
                      onClick={() => openReportModal(alert, visitorCode)}
                      leadingIcon={<Flag className="h-4 w-4" aria-hidden="true" />}
                    >
                      إبلاغ عن الزائر
                    </Button>

                    <Button
                      variant={isLocallyBlocked ? 'secondary' : 'danger'}
                      size="md"
                      disabled={isCardLocked || isLocallyBlocked}
                      onClick={() => openBlockModal(alert, visitorCode)}
                      leadingIcon={<Ban className="h-4 w-4" aria-hidden="true" />}
                    >
                      {isLocallyBlocked ? 'محظور على هذا الكارت' : 'حظر على هذا الكارت'}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
            <div className="rounded-xl border border-[#D4AF37]/20 bg-[#09090B] p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A69E88]">رمز الزائر (غير قابل للتعديل):</span>
                <code className="font-mono font-bold text-[#F3D578]" dir="ltr">
                  {reportTarget.visitorCode}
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
              message={`سيتم حظر الزائر (${blockTarget.visitorCode}) من التفاعل مع الكارت (${cardSerialNumber}) فقط. لن يؤثر هذا الحظر على كروتك الأخرى ولن يُعد حظرًا عامًا على المنصة.`}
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
