import React, { useCallback, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CameraOff,
  CarFront,
  CheckCircle2,
  Clock,
  CreditCard,
  IdCard,
  Loader2,
  QrCode,
  RotateCw,
  ScanLine,
  ShieldAlert,
} from 'lucide-react';
import { CarVehicleProfileForm } from '../../components/cards/CarVehicleProfileForm';
import { PersonalCardProfileForm } from '../../components/cards/PersonalCardProfileForm';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useCameraScanner } from '../../hooks/useCameraScanner';
import { useCarAlertTypes } from '../../hooks/useCarAlertTypes';
import { databaseService } from '../../services/database/databaseService';
import type {
  CardReservation,
  CarVehicleProfileInput,
  PersonalCardProfileInput,
  QrCard,
} from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import { formatArabicDateTime } from '../../utils/formatters';
import { extractQrToken } from '../../utils/validators';

interface AddCardPageProps {
  onCardActivated: () => Promise<boolean>;
  onNavigate: (route: AppRoute) => void;
  onOpenCardDetails: (cardId: string) => void;
}

export const AddCardPage: React.FC<AddCardPageProps> = ({
  onCardActivated,
  onNavigate,
  onOpenCardDetails,
}) => {
  const [isReserving, setIsReserving] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [reservation, setReservation] = useState<CardReservation | null>(null);
  const [activationResult, setActivationResult] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
    card?: QrCard;
  } | null>(null);
  const [activatedCard, setActivatedCard] = useState<QrCard | null>(null);
  const [notifyOnVisitorAlert, setNotifyOnVisitorAlert] = useState(true);
  const [notifyOnQrScan, setNotifyOnQrScan] = useState(false);
  const [prefSaveState, setPrefSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [prefErrorMessage, setPrefErrorMessage] = useState<string | null>(null);

  const isReservingRef = useRef(false);
  const lastSubmittedTokenRef = useRef<{ token: string; at: number } | null>(null);

  const isCarReservationActive = reservation?.serviceCode === 'car';
  const {
    alertTypes: carAlertTypes,
    status: carAlertTypesStatus,
    errorMessage: carAlertTypesError,
    reloadAlertTypes: reloadCarAlertTypes,
  } = useCarAlertTypes(isCarReservationActive);

  const reserveCard = useCallback(async (rawInput: string) => {
    if (isReservingRef.current) {
      return;
    }

    const parsed = extractQrToken(rawInput);
    if (!parsed.ok) {
      setActivationResult({
        type: 'error',
        title: 'تعذر قبول رمز QR الممسوح',
        message: parsed.message,
      });
      return;
    }

    const now = Date.now();
    if (
      lastSubmittedTokenRef.current &&
      lastSubmittedTokenRef.current.token === parsed.token &&
      now - lastSubmittedTokenRef.current.at < 2500
    ) {
      return;
    }

    isReservingRef.current = true;
    lastSubmittedTokenRef.current = { token: parsed.token, at: now };
    setIsReserving(true);
    setActivationResult(null);

    try {
      const result = await databaseService.reserveCardByQrToken(parsed.token);

      if (result.ok && result.data) {
        setReservation(result.data);
      } else {
        setActivationResult({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'تعذر التحقق من الكارت للتفعيل',
          message: result.message,
        });
      }
    } finally {
      isReservingRef.current = false;
      setIsReserving(false);
    }
  }, []);

  const handleQrDetected = useCallback(
    (rawValue: string) => {
      void reserveCard(rawValue);
    },
    [reserveCard]
  );

  const {
    videoRef,
    availability,
    scannerStatus,
    isStreaming,
    errorMessage,
    startCamera,
    stopCamera,
  } = useCameraScanner({
    onQrDetected: handleQrDetected,
    disabled: isReserving || isCompleting || reservation !== null || activatedCard !== null,
  });

  const isCameraUnavailable =
    scannerStatus === 'permission_denied' ||
    scannerStatus === 'no_device' ||
    scannerStatus === 'unsupported' ||
    scannerStatus === 'error' ||
    availability === 'unsupported' ||
    availability === 'no_device' ||
    availability === 'permission_denied';

  const handleStartScan = () => {
    if (isReservingRef.current || isCompleting || prefSaveState === 'saving') {
      return;
    }
    setReservation(null);
    setActivationResult(null);
    setActivatedCard(null);
    setNotifyOnVisitorAlert(true);
    setNotifyOnQrScan(false);
    setPrefSaveState('idle');
    setPrefErrorMessage(null);
    void startCamera();
  };

  const handleCancelReservation = async () => {
    if (!reservation || isCompleting) return;
    const current = reservation;
    setReservation(null);
    setActivationResult(null);
    await databaseService.releaseCardReservation(current.cardId, current.reservationId);
  };

  const handleSaveActivatedCardPreferences = async () => {
    if (!activatedCard || prefSaveState === 'saving') {
      return;
    }

    setPrefSaveState('saving');
    setPrefErrorMessage(null);

    try {
      const saveRes = await databaseService.saveCardNotificationPreferences(
        activatedCard.id,
        {
          notifyOnVisitorAlert,
          notifyOnQrScan,
        }
      );

      if (saveRes.ok && saveRes.data) {
        setPrefSaveState('saved');
        setNotifyOnVisitorAlert(saveRes.data.notifyOnVisitorAlert);
        setNotifyOnQrScan(saveRes.data.notifyOnQrScan);
        await onCardActivated();
      } else {
        setPrefSaveState('error');
        setPrefErrorMessage(saveRes.message);
      }
    } catch {
      setPrefSaveState('error');
      setPrefErrorMessage('تعذر الاتصال بالخادم لحفظ تفضيلات إشعارات الكارت.');
    }
  };

  const handleCompleteCarActivation = async (
    profileInput: CarVehicleProfileInput,
    allowedAlertTypeKeys: string[]
  ) => {
    if (!reservation || isCompleting) return;

    setIsCompleting(true);
    setActivationResult(null);

    try {
      const result = await databaseService.completeCarCardActivationV2(
        reservation.cardId,
        reservation.reservationId,
        profileInput,
        allowedAlertTypeKeys
      );

      if (result.ok && result.data) {
        const refreshed = await onCardActivated();
        const cardPrefs = result.data.notificationPreferences;
        setReservation(null);
        setActivatedCard(result.data);
        setNotifyOnVisitorAlert(cardPrefs?.notifyOnVisitorAlert ?? true);
        setNotifyOnQrScan(cardPrefs?.notifyOnQrScan ?? false);
        setPrefSaveState(cardPrefs?.hasSavedRecord ? 'saved' : 'idle');
        setPrefErrorMessage(null);
        setActivationResult({
          type: 'success',
          title: 'تم حفظ بيانات المركبة وتفعيل الكارت بنجاح',
          message: refreshed
            ? `أصبح الكارت (${result.data.serialNumber}) نشطًا الآن ومرتبطًا بملف المركبة في حسابك.`
            : `تم تفعيل الكارت (${result.data.serialNumber}) على الخادم. يمكنك ضبط تفضيلات الإشعارات أدناه أو فتح الكارت مباشرة.`,
          card: result.data,
        });
      } else {
        if (result.errorCode === 'RESERVATION_EXPIRED') {
          setReservation(null);
        }
        setActivationResult({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'لم يتم تفعيل الكارت',
          message: result.message,
        });
      }
    } finally {
      setIsCompleting(false);
    }
  };

  const handleCompletePersonalActivation = async (
    profileInput: PersonalCardProfileInput
  ) => {
    if (!reservation || isCompleting || reservation.serviceCode !== 'personal') return;

    setIsCompleting(true);
    setActivationResult(null);

    try {
      const result = await databaseService.completePersonalCardActivationV1(
        reservation.cardId,
        reservation.reservationId,
        profileInput
      );

      if (result.ok && result.data) {
        const refreshed = await onCardActivated();
        const cardPrefs = result.data.notificationPreferences;
        setReservation(null);
        setActivatedCard(result.data);
        setNotifyOnVisitorAlert(cardPrefs?.notifyOnVisitorAlert ?? true);
        setNotifyOnQrScan(cardPrefs?.notifyOnQrScan ?? false);
        setPrefSaveState(cardPrefs?.hasSavedRecord ? 'saved' : 'idle');
        setPrefErrorMessage(null);
        setActivationResult({
          type: 'success',
          title: 'تم حفظ بيانات الكارت الشخصي وتفعيله بنجاح',
          message: refreshed
            ? `أصبح الكارت الشخصي (${result.data.serialNumber}) نشطًا الآن ومرتبطًا بملفك في حسابك.`
            : `تم تفعيل الكارت الشخصي (${result.data.serialNumber}) على الخادم. يمكنك ضبط تفضيلات الإشعارات أدناه أو فتح الكارت مباشرة.`,
          card: result.data,
        });
      } else {
        if (result.errorCode === 'RESERVATION_EXPIRED') {
          setReservation(null);
        }
        setActivationResult({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'لم يتم تفعيل الكارت الشخصي',
          message: result.message,
        });
      }
    } finally {
      setIsCompleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {activationResult && (
        <AlertBanner
          variant={activationResult.type}
          title={activationResult.title}
          message={activationResult.message}
          action={
            activationResult.type === 'success' ? (
              <div className="flex flex-wrap gap-2">
                {activationResult.card && (
                  <Button
                    size="md"
                    onClick={() => onOpenCardDetails(activationResult.card!.id)}
                    leadingIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                  >
                    عرض تفاصيل الكارت
                  </Button>
                )}
                <Button
                  size="md"
                  variant="outline"
                  onClick={() => onNavigate('my_cards')}
                >
                  عرض كروتي
                </Button>
                <Button size="md" variant="ghost" onClick={handleStartScan}>
                  مسح كارت آخر
                </Button>
              </div>
            ) : !reservation ? (
              <Button size="md" variant="outline" onClick={handleStartScan}>
                إعادة المسح بالكاميرا
              </Button>
            ) : undefined
          }
        />
      )}

      {activatedCard ? (
        <SurfaceCard padding="lg" className="mx-auto max-w-2xl space-y-5">
          <div className="flex items-start gap-3 border-b border-[#D4AF37]/15 pb-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <span className="inline-block text-xs font-bold text-[#D4AF37]">
                خطوة ما بعد التفعيل · تفضيلات إشعارات هذا الكارت
              </span>
              <h2 className="text-lg font-extrabold text-[#F3D578]">
                ضبط إشعارات الكارت ({activatedCard.serialNumber})
              </h2>
              <p className="text-xs leading-relaxed text-[#A69E88]">
                تُحفظ هذه التفضيلات في قاعدة البيانات لهذا الكارت فقط، ويمكنك تعديلها لاحقًا في أي
                وقت من تفاصيل الكارت أو الإعدادات.
              </p>
            </div>
          </div>

          {prefSaveState === 'saved' && (
            <AlertBanner
              variant="success"
              title="تم حفظ تفضيلات الإشعارات في قاعدة البيانات"
              message="تم ربط تفضيلات هذا الكارت بنجاح."
            />
          )}

          {prefSaveState === 'error' && (
            <AlertBanner
              variant="warning"
              title="الكارت مفعّل، لكن لم يتم حفظ تفضيلات الإشعارات بعد"
              message={
                prefErrorMessage ??
                'تعذر حفظ تفضيلات الإشعارات في قاعدة البيانات. يمكنك إعادة المحاولة أو المتابعة إلى تفاصيل الكارت.'
              }
            />
          )}

          {prefSaveState === 'idle' && (
            <AlertBanner
              variant="info"
              title="التفضيلات الافتراضية جاهزة للحفظ"
              message="افتراضيًا: تنبيهات الزائر مفعّلة وتنبيهات مسح QR متوقفة. اضغط حفظ لتثبيت اختيارك في قاعدة البيانات."
            />
          )}

          <div className="divide-y divide-[#D4AF37]/15 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/70 px-4">
            <ToggleSwitch
              label="تنبيه عند إرسال رسالة أو تنبيه من زائر"
              description="إشعارك فورًا عندما يرسل الزائر تنبيهًا بخصوص هذا الكارت (مفعّل افتراضيًا)."
              checked={notifyOnVisitorAlert}
              onChange={(val) => {
                setNotifyOnVisitorAlert(val);
                if (prefSaveState === 'saved') setPrefSaveState('idle');
              }}
              disabled={prefSaveState === 'saving'}
            />
            <ToggleSwitch
              label="تنبيه عند مسح رمز QR للكارت"
              description="إشعارك عند كل عملية مسح لرمز QR الخاص بهذا الكارت حتى دون إرسال تنبيه زائر."
              checked={notifyOnQrScan}
              onChange={(val) => {
                setNotifyOnQrScan(val);
                if (prefSaveState === 'saved') setPrefSaveState('idle');
              }}
              disabled={prefSaveState === 'saving'}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D4AF37]/15 pt-4">
            <Button
              onClick={() => void handleSaveActivatedCardPreferences()}
              isLoading={prefSaveState === 'saving'}
              leadingIcon={
                prefSaveState === 'error' ? (
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )
              }
            >
              {prefSaveState === 'error'
                ? 'إعادة محاولة حفظ التفضيلات'
                : prefSaveState === 'saved'
                  ? 'تحديث التفضيلات المحفوظة'
                  : 'حفظ تفضيلات إشعارات الكارت'}
            </Button>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => onOpenCardDetails(activatedCard.id)}
                leadingIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
              >
                عرض تفاصيل الكارت
              </Button>
              <Button variant="ghost" onClick={() => onNavigate('my_cards')}>
                عرض كروتي
              </Button>
            </div>
          </div>
        </SurfaceCard>
      ) : reservation ? (
        <SurfaceCard padding="lg" className="space-y-5">
          <div className="flex flex-col justify-between gap-4 border-b border-[#D4AF37]/15 pb-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
                {reservation.serviceCode === 'personal' ? (
                  <IdCard className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <CarFront className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1">
                <span className="inline-block text-xs font-bold text-[#D4AF37]">
                  الخطوة 2 من 2 · إكمال بيانات الخدمة
                </span>
                <h2 className="text-lg font-extrabold text-[#F3D578]">
                  {reservation.serviceNameAr ??
                    (reservation.serviceCode === 'personal'
                      ? 'الكارت الشخصي'
                      : 'كارت سيارة')}{' '}
                  ({reservation.serialNumber})
                </h2>
                <p className="text-xs text-[#A69E88]">
                  تم حجز الكارت مؤقتًا لحسابك ولن يتفعل حتى تحفظ بيانات الخدمة المطلوبة.
                </p>
              </div>
            </div>

            {reservation.reservedUntil && (
              <div className="flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#09090B] px-3 py-2 text-xs text-[#E5C76B]">
                <Clock className="h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
                <span>الحجز صالح حتى {formatArabicDateTime(reservation.reservedUntil)}</span>
              </div>
            )}
          </div>

          {reservation.serviceCode === 'car' ? (
            <CarVehicleProfileForm
              mode="activate"
              alertTypes={carAlertTypes}
              alertTypesStatus={carAlertTypesStatus}
              alertTypesError={carAlertTypesError}
              onRetryAlertTypes={() => void reloadCarAlertTypes()}
              isSubmitting={isCompleting}
              onSubmit={handleCompleteCarActivation}
              onCancel={() => void handleCancelReservation()}
            />
          ) : reservation.serviceCode === 'personal' ? (
            <PersonalCardProfileForm
              mode="activate"
              isSubmitting={isCompleting}
              onSubmit={handleCompletePersonalActivation}
              onCancel={() => void handleCancelReservation()}
            />
          ) : (
            <div className="space-y-4">
              <AlertBanner
                variant="info"
                title="نموذج هذه الخدمة غير متوفر بعد في هذا الإصدار"
                message={`نوع الخدمة المرتبط بهذا الكارت (${reservation.serviceCode}) يتطلب نموذج بيانات خاصًا به قبل التفعيل.`}
              />
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => void handleCancelReservation()}>
                  إلغاء الحجز والعودة
                </Button>
              </div>
            </div>
          )}
        </SurfaceCard>
      ) : (
        <SurfaceCard padding="md" className="mx-auto max-w-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-3">
            <div className="space-y-0.5">
              <span className="text-[11px] font-bold text-[#D4AF37]">
                الخطوة 1 من 2 · مسح والتحقق من رمز QR
              </span>
              <h2 className="text-base font-extrabold text-[#F3D578]">
                مسح رمز QR المطبوع على الكارت
              </h2>
              <p className="text-xs text-[#A69E88]">
                وجّه الكاميرا الخلفية نحو رمز QR للتحقق من الكارت والانتقال لإدخال بيانات الخدمة.
              </p>
            </div>
            <QrCode className="h-5 w-5 text-[#D4AF37]" aria-hidden="true" />
          </div>

          <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#D4AF37]/30 bg-[#09090B]">
            <video
              ref={videoRef}
              playsInline
              muted
              className={isStreaming ? 'h-full w-full object-cover' : 'hidden'}
            />

            {isReserving ? (
              <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-bold text-[#F3D578]">
                  تم التقاط رمز QR — جارٍ التحقق والحجز المؤقت
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A69E88]">
                  نتحقق الآن من صلاحية الكارت وتحديد خدمته قبل عرض نموذج البيانات.
                </p>
              </div>
            ) : isStreaming ? (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <div className="h-44 w-44 rounded-2xl border-2 border-[#D4AF37] shadow-[0_0_0_9999px_rgba(9,9,11,0.65)]" />
                </div>
                <div className="absolute top-3 right-3 left-3 flex justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/35 bg-[#09090B]/85 px-3 py-1.5 text-xs font-semibold text-[#F5E6B8] backdrop-blur-sm">
                    <ScanLine className="h-3.5 w-3.5 text-[#D4AF37]" aria-hidden="true" />
                    {scannerStatus === 'no_code_yet'
                      ? 'لم يُعثر على رمز QR بعد — قرّب الكود وثبّت الهاتف'
                      : 'الكاميرا تعمل — جارٍ البحث التلقائي عن رمز QR'}
                  </span>
                </div>
                <div className="absolute right-4 bottom-4 left-4 flex justify-center">
                  <Button variant="secondary" onClick={() => stopCamera('idle')}>
                    إيقاف الكاميرا
                  </Button>
                </div>
              </>
            ) : scannerStatus === 'requesting_permission' ? (
              <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-bold text-[#F5E6B8]">
                  جارٍ طلب إذن الكاميرا
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A69E88]">
                  يرجى الموافقة على صلاحية الكاميرا عند ظهور نافذة الإذن لتشغيل المسح التلقائي.
                </p>
              </div>
            ) : isCameraUnavailable ? (
              <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
                  {scannerStatus === 'permission_denied' ||
                  availability === 'permission_denied' ? (
                    <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <CameraOff className="h-6 w-6" aria-hidden="true" />
                  )}
                </div>
                <h3 className="text-sm font-bold text-[#F5E6B8]">
                  {scannerStatus === 'permission_denied' ||
                  availability === 'permission_denied'
                    ? 'إذن الكاميرا غير مفعّل'
                    : scannerStatus === 'no_device' || availability === 'no_device'
                      ? 'لا توجد كاميرا متصلة'
                      : scannerStatus === 'error'
                        ? 'تعذر تشغيل الكاميرا'
                        : 'الكاميرا غير متاحة في هذه البيئة'}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A69E88]">
                  {errorMessage ??
                    'قد تكون الكاميرا محجوبة في هذه البيئة أو غير مدعومة في هذا المتصفح. تأكد من منح صلاحية الكاميرا ثم أعد المحاولة.'}
                </p>
                <div className="mt-4">
                  <Button
                    variant="outline"
                    onClick={handleStartScan}
                    leadingIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                  >
                    إعادة تشغيل الكاميرا
                  </Button>
                </div>
              </div>
            ) : activationResult?.type === 'success' ? (
              <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-950/50 text-emerald-300">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-bold text-emerald-200">
                  تم تفعيل الكارت بنجاح
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A69E88]">
                  أُضيف الكارت وملف المركبة إلى قائمة كروتك بنجاح، وتم إيقاف الكاميرا تلقائيًا.
                </p>
                <div className="mt-4">
                  <Button
                    variant="outline"
                    onClick={handleStartScan}
                    leadingIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                  >
                    مسح كارت جديد
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex max-w-sm flex-col items-center px-6 py-8 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#F3D578]">
                  <Camera className="h-6 w-6" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-bold text-[#F5E6B8]">
                  الكاميرا جاهزة للتشغيل
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A69E88]">
                  اضغط على زر تشغيل الكاميرا لفتح العدسة الخلفية وقراءة رمز QR تلقائيًا.
                </p>
                <div className="mt-4">
                  <Button
                    onClick={handleStartScan}
                    isLoading={availability === 'checking'}
                    leadingIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
                  >
                    تشغيل الكاميرا للمسح
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[#D4AF37]/15 pt-3 text-xs leading-relaxed text-[#A69E88]">
            لا يتفعل الكارت بمجرد مسحه؛ يجب إكمال وحفظ بيانات الخدمة المطلوبة ليصبح الكارت نشطًا
            وجاهزًا للاستخدام.
          </div>
        </SurfaceCard>
      )}
    </div>
  );
};
