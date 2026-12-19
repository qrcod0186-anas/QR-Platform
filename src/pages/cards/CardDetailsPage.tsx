import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  PauseCircle,
  PlayCircle,
  QrCode,
  Shield,
  ShieldAlert,
  UserMinus,
} from 'lucide-react';
import { CarVehicleProfileForm } from '../../components/cards/CarVehicleProfileForm';
import { CarVisitorAlertsSection } from '../../components/cards/CarVisitorAlertsSection';
import { CardTypeIcon } from '../../components/cards/CardTypeIcon';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { EmptyState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import { databaseService } from '../../services/database/databaseService';
import type { CarVehicleProfileInput, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import { cn } from '../../utils/cn';
import {
  formatArabicDate,
  getCardStatusMeta,
  resolveEffectiveCardStatus,
} from '../../utils/formatters';

interface CardDetailsPageProps {
  card: QrCard | undefined;
  onNavigate: (route: AppRoute) => void;
  onCardsChanged: () => Promise<boolean>;
}

export const CardDetailsPage: React.FC<CardDetailsPageProps> = ({
  card,
  onNavigate,
  onCardsChanged,
}) => {
  const [copiedSerial, setCopiedSerial] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState(false);
  const [isRelinquishModalOpen, setIsRelinquishModalOpen] = useState(false);
  const [relinquishConfirmText, setRelinquishConfirmText] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);
  type CardAccordionSection =
    | 'visibility'
    | 'notifications'
    | 'visitor_alerts'
    | 'lifecycle';
  const [openSection, setOpenSection] = useState<CardAccordionSection | null>(null);

  useEffect(() => {
    setOpenSection(null);
  }, [card?.id]);

  const handleToggleSection = (section: CardAccordionSection) => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  if (!card) {
    return (
      <EmptyState
        title="الكارت غير موجود"
        description="لم يتم العثور على الكارت المطلوب ضمن قائمة الكروت الحالية."
        actionLabel="العودة إلى كروتي"
        onAction={() => onNavigate('my_cards')}
      />
    );
  }

  const serviceDef = cardServiceRegistry.getByType(card.type);
  const serviceTitle = card.serviceNameAr ?? serviceDef.titleAr;
  const effectiveStatus = resolveEffectiveCardStatus(card);
  const statusMeta = getCardStatusMeta(effectiveStatus, card.pauseReason);
  const isVehicleCard = card.type === 'vehicle' || card.serviceCode === 'car';
  const vehicleProfile = card.vehicleProfile ?? null;

  const handleCopySerial = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSerial(true);
      window.setTimeout(() => setCopiedSerial(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleSaveCarProfile = async (input: CarVehicleProfileInput) => {
    if (isBusy) return;
    setIsBusy(true);
    setActionFeedback(null);
    try {
      const result = await databaseService.updateCarVehicleProfile(card.id, input);
      if (result.ok) {
        await onCardsChanged();
        setIsEditModalOpen(false);
        setActionFeedback({
          type: 'success',
          title: 'تم تحديث بيانات الكارت',
          message: result.message,
        });
      } else {
        setActionFeedback({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'تعذر حفظ التعديلات',
          message: result.message,
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handlePauseOrResume = async (mode: 'pause' | 'resume') => {
    if (isBusy) return;
    setIsBusy(true);
    setActionFeedback(null);
    try {
      const result =
        mode === 'pause'
          ? await databaseService.pauseOwnedCard(card.id)
          : await databaseService.resumeOwnedCard(card.id);
      if (result.ok) {
        await onCardsChanged();
        setActionFeedback({
          type: 'success',
          title: mode === 'pause' ? 'تم إيقاف الكارت مؤقتًا' : 'تمت إعادة تنشيط الكارت',
          message: result.message,
        });
      } else {
        setActionFeedback({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: mode === 'pause' ? 'تعذر إيقاف الكارت' : 'تعذر إعادة التنشيط',
          message: result.message,
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setActionFeedback(null);
    try {
      const result = await databaseService.deactivateOwnedCard(card.id);
      setIsDeactivateModalOpen(false);
      if (result.ok) {
        await onCardsChanged();
        setActionFeedback({
          type: 'success',
          title: 'تم إلغاء تفعيل الكارت',
          message: result.message,
        });
      } else {
        setActionFeedback({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'تعذر إلغاء تفعيل الكارت',
          message: result.message,
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmRelinquish = async () => {
    if (isBusy || relinquishConfirmText.trim() !== 'تنازل') return;
    setIsBusy(true);
    setActionFeedback(null);
    try {
      const result = await databaseService.relinquishOwnedCard(card.id);
      setIsRelinquishModalOpen(false);
      setRelinquishConfirmText('');
      if (result.ok) {
        await onCardsChanged();
        onNavigate('my_cards');
      } else {
        setActionFeedback({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'تعذر التنازل عن الكارت',
          message: result.message,
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  const notifyOnVisitorAlert =
    card.notificationPreferences?.notifyOnVisitorAlert ??
    card.settings.notifyOnVisitorAlert ??
    true;
  const notifyOnQrScan =
    card.notificationPreferences?.notifyOnQrScan ?? card.settings.notifyOnScan;
  const hasSavedNotificationRecord = Boolean(
    card.notificationPreferences?.hasSavedRecord ??
      card.settings.preferencesSyncedFromDb
  );

  const handleToggleNotificationPref = async (
    field: 'notifyOnVisitorAlert' | 'notifyOnQrScan',
    nextValue: boolean
  ) => {
    if (isSavingPrefs || isBusy) return;

    const nextPrefs = {
      notifyOnVisitorAlert:
        field === 'notifyOnVisitorAlert' ? nextValue : notifyOnVisitorAlert,
      notifyOnQrScan: field === 'notifyOnQrScan' ? nextValue : notifyOnQrScan,
    };

    setIsSavingPrefs(true);
    setActionFeedback(null);
    try {
      const result = await databaseService.saveCardNotificationPreferences(
        card.id,
        nextPrefs
      );
      if (result.ok) {
        await onCardsChanged();
        setActionFeedback({
          type: 'success',
          title: 'تم حفظ تفضيلات إشعارات الكارت',
          message: result.message,
        });
      } else {
        setActionFeedback({
          type: result.errorCode === 'MIGRATION_REQUIRED' ? 'warning' : 'error',
          title: 'تعذر حفظ تفضيلات الإشعارات',
          message: result.message,
        });
      }
    } finally {
      setIsSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      {actionFeedback && (
        <AlertBanner
          variant={actionFeedback.type}
          title={actionFeedback.title}
          message={actionFeedback.message}
        />
      )}

      {statusMeta.isAdminLocked && (
        <AlertBanner
          variant="error"
          title="هذا الكارت موقوف إداريًا"
          message={statusMeta.descriptionAr}
        />
      )}

      {effectiveStatus === 'deactivated' && (
        <AlertBanner
          variant="warning"
          title="تم إلغاء تفعيل هذا الكارت"
          message="الكارت ما زال محفوظًا ضمن ملكيتك، وصفحته العامة متوقفة. يمكنك إعادة تفعيله لاحقًا من صفحة إضافة كارت بإدخال بيانات خدمة جديدة."
          action={
            <Button size="md" onClick={() => onNavigate('add_card')}>
              إعادة تفعيل الكارت
            </Button>
          }
        />
      )}

      {/* Primary Card Identity Header */}
      <SurfaceCard padding="lg" className="space-y-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="flex items-start gap-4">
            <div
              className={cn(
                'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl',
                serviceDef.surfaceTintClass,
                serviceDef.accentClass
              )}
            >
              <CardTypeIcon iconName={serviceDef.iconName} className="h-7 w-7" />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A69E88]">
                <span className="text-[#E5C76B]">{serviceTitle}</span>
                <span aria-hidden="true">·</span>
                <span className={cn('font-semibold', statusMeta.textClass)}>
                  {statusMeta.labelAr}
                </span>
              </div>
              <h2 className="text-xl font-extrabold text-[#F3D578] sm:text-2xl">
                {card.title}
              </h2>
              <p className="text-sm text-[#C8C0AA]">{statusMeta.descriptionAr}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {statusMeta.canUserEdit && isVehicleCard && (
              <Button
                variant="outline"
                onClick={() => setIsEditModalOpen(true)}
                disabled={isBusy}
                leadingIcon={<Edit3 className="h-4 w-4" aria-hidden="true" />}
              >
                تعديل بيانات الكارت
              </Button>
            )}

            {statusMeta.canUserPause && (
              <Button
                variant="secondary"
                onClick={() => void handlePauseOrResume('pause')}
                isLoading={isBusy}
                leadingIcon={<PauseCircle className="h-4 w-4" aria-hidden="true" />}
              >
                إيقاف الكارت مؤقتًا
              </Button>
            )}

            {statusMeta.canUserResume && !statusMeta.isAdminLocked && (
              <Button
                onClick={() => void handlePauseOrResume('resume')}
                isLoading={isBusy}
                leadingIcon={<PlayCircle className="h-4 w-4" aria-hidden="true" />}
              >
                إعادة تنشيط
              </Button>
            )}
          </div>
        </div>

        {/* Card Serial & Dates Metadata (never displays qr_token_hash) */}
        <div className="grid gap-4 border-t border-[#D4AF37]/15 pt-5 sm:grid-cols-3">
          <div className="space-y-1">
            <p className="text-xs text-[#A69E88]">الخدمة المرتبطة</p>
            <p className="text-sm font-bold text-[#F5F0E1]">
              {serviceTitle}
              {card.serviceCode && (
                <span className="mr-2 font-mono text-xs font-normal text-[#A69E88]" dir="ltr">
                  ({card.serviceCode})
                </span>
              )}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-[#A69E88]">الرقم التسلسلي المطبوع</p>
            <div className="flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-[#F5F0E1] tabular-nums" dir="ltr">
                {card.serialNumber}
              </code>
              <button
                type="button"
                onClick={() => handleCopySerial(card.serialNumber)}
                aria-label="نسخ الرقم التسلسلي"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A69E88] hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
              >
                {copiedSerial ? (
                  <Check className="h-4 w-4 text-emerald-300" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-[#A69E88]">تاريخ التفعيل والإنتاج</p>
            <p className="text-sm font-semibold text-[#F5F0E1]">
              {card.activatedAt
                ? `فُعّل ${formatArabicDate(card.activatedAt)}`
                : formatArabicDate(card.createdAt)}
              {card.producedAt && ` · أُنتج ${formatArabicDate(card.producedAt)}`}
            </p>
          </div>
        </div>
      </SurfaceCard>

      {/* Service-Specific Data Section */}
      <SurfaceCard padding="md" className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-3">
          <div className="flex items-center gap-2.5">
            <QrCode className="h-5 w-5 text-[#D4AF37]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#F3D578]">
              بيانات الخدمة ({serviceTitle})
            </h3>
          </div>
          {statusMeta.canUserEdit && isVehicleCard && (
            <button
              type="button"
              onClick={() => setIsEditModalOpen(true)}
              className="text-xs font-bold text-[#E5C76B] hover:text-[#F3D578] hover:underline cursor-pointer"
            >
              تعديل
            </button>
          )}
        </div>

        {vehicleProfile ? (
          <dl className="divide-y divide-[#D4AF37]/15 text-sm">
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[#A69E88]">اسم / وصف المركبة</dt>
              <dd className="font-semibold text-[#F5F0E1]">
                {vehicleProfile.vehicleLabel ?? 'غير محدد'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[#A69E88]">لون المركبة</dt>
              <dd className="font-semibold text-[#F5F0E1]">
                {vehicleProfile.vehicleColor ?? 'غير محدد'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <dt className="text-[#A69E88]">تلميح اللوحة</dt>
              <dd className="font-mono font-semibold text-[#F5F0E1] tabular-nums" dir="ltr">
                {vehicleProfile.plateHint ?? 'غير محدد'}
              </dd>
            </div>
          </dl>
        ) : isVehicleCard ? (
          <AlertBanner
            variant="info"
            title="ملف المركبة غير مضاف حاليًا"
            message="لم تُسجل بيانات مركبة نشطة لهذا الكارت حاليًا."
          />
        ) : (
          <p className="text-sm leading-relaxed text-[#C8C0AA]">
            {serviceDef.shortDescriptionAr}
          </p>
        )}
      </SurfaceCard>

      {/* Mutually-Exclusive Collapsible Service & Management Accordions */}
      <div className="space-y-4">
        {/* Independent Card Settings / Vehicle Visibility Flags */}
        <SurfaceCard
          padding="none"
          className={cn(
            'overflow-hidden transition-colors',
            openSection === 'visibility' && 'border-[#D4AF37]/40'
          )}
        >
          <button
            type="button"
            id="card-accordion-trigger-visibility"
            aria-expanded={openSection === 'visibility'}
            aria-controls="card-accordion-panel-visibility"
            onClick={() => handleToggleSection('visibility')}
            className="flex w-full items-center justify-between gap-3 px-4 py-4 text-right transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4AF37] cursor-pointer sm:px-5"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
              <div className="space-y-0.5 min-w-0">
                <h3 className="text-base font-bold text-[#F3D578]">
                  {vehicleProfile ? 'إعدادات الظهور للمركبة' : 'إعدادات الكارت المستقلة'}
                </h3>
                <p className="text-xs text-[#A69E88]">
                  {vehicleProfile
                    ? 'التحكم في البيانات التي تظهر للزائر عند مسح كارت المركبة.'
                    : 'إعدادات العرض والخصوصية الأساسية لهذا الكارت.'}
                </p>
              </div>
            </div>
            <ChevronDown
              className={cn(
                'h-5 w-5 shrink-0 text-[#D4AF37] transition-transform duration-200',
                openSection === 'visibility' && 'rotate-180'
              )}
              aria-hidden="true"
            />
          </button>

          <div
            id="card-accordion-panel-visibility"
            role="region"
            aria-labelledby="card-accordion-trigger-visibility"
            aria-hidden={openSection !== 'visibility'}
            className={cn(
              'grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out',
              openSection === 'visibility'
                ? 'grid-rows-[1fr] opacity-100 visible'
                : 'grid-rows-[0fr] opacity-0 invisible'
            )}
          >
            <div className="overflow-hidden">
              <div className="border-t border-[#D4AF37]/15 px-4 py-2 sm:px-5">
                {vehicleProfile ? (
                  <div className="divide-y divide-[#D4AF37]/15">
                    <ToggleSwitch
                      label="إظهار اسم المالك"
                      description="عرض اسم مالك الكارت في صفحة المركبة العامة."
                      checked={vehicleProfile.showOwnerName}
                      onChange={() => {}}
                      disabled
                    />
                    <ToggleSwitch
                      label="إظهار وصف المركبة"
                      description="عرض اسم أو نوع المركبة للزائر عند مسح الكارت."
                      checked={vehicleProfile.showVehicleLabel}
                      onChange={() => {}}
                      disabled
                    />
                    <ToggleSwitch
                      label="إظهار لون المركبة"
                      description="عرض لون المركبة ضمن بطاقة التعريف العامة."
                      checked={vehicleProfile.showVehicleColor}
                      onChange={() => {}}
                      disabled
                    />
                    <ToggleSwitch
                      label="إظهار تلميح اللوحة"
                      description="عرض تلميح رقم اللوحة لتأكيد المركبة الصحيحة."
                      checked={vehicleProfile.showPlateHint}
                      onChange={() => {}}
                      disabled
                    />
                    <ToggleSwitch
                      label="إظهار خيار التواصل الهاتفي"
                      description="إتاحة التواصل المرتبط برقم الهاتف في صفحة المركبة."
                      checked={vehicleProfile.showPhone}
                      onChange={() => {}}
                      disabled
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-[#D4AF37]/15">
                    <ToggleSwitch
                      label="تفعيل صفحة الخدمة العامة عند المسح"
                      description="يسمح بعرض صفحة الخدمة لمن يمسح الكارت المطبوع بكاميرا الهاتف."
                      checked={card.settings.publicPageEnabled}
                      onChange={() => {}}
                      disabled
                    />
                    <ToggleSwitch
                      label="تأكيد المسح قبل عرض وسائل التواصل"
                      description="خطوة تحقق لحماية الخصوصية في صفحة الزائر."
                      checked={card.settings.requireScannerConfirmation}
                      onChange={() => {}}
                      disabled
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </SurfaceCard>

        {/* Per-Card DB Notification Preferences */}
        <SurfaceCard
          padding="none"
          className={cn(
            'overflow-hidden transition-colors',
            openSection === 'notifications' && 'border-[#D4AF37]/40'
          )}
        >
          <button
            type="button"
            id="card-accordion-trigger-notifications"
            aria-expanded={openSection === 'notifications'}
            aria-controls="card-accordion-panel-notifications"
            onClick={() => handleToggleSection('notifications')}
            className="flex w-full items-center justify-between gap-3 px-4 py-4 text-right transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4AF37] cursor-pointer sm:px-5"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell className="mt-0.5 h-5 w-5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
              <div className="space-y-0.5 min-w-0">
                <h3 className="text-base font-bold text-[#F3D578]">
                  تفضيلات إشعارات هذا الكارت
                </h3>
                <p className="text-xs text-[#A69E88]">
                  محفوظة في قاعدة البيانات لهذا الكارت بشكل مستقل.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <span className="hidden text-xs text-[#A69E88] sm:inline">
                {isSavingPrefs
                  ? 'جارٍ الحفظ...'
                  : hasSavedNotificationRecord
                    ? 'محفوظ في قاعدة البيانات'
                    : 'الإعداد الافتراضي (لم يُخصّص بعد)'}
              </span>
              <ChevronDown
                className={cn(
                  'h-5 w-5 shrink-0 text-[#D4AF37] transition-transform duration-200',
                  openSection === 'notifications' && 'rotate-180'
                )}
                aria-hidden="true"
              />
            </div>
          </button>

          <div
            id="card-accordion-panel-notifications"
            role="region"
            aria-labelledby="card-accordion-trigger-notifications"
            aria-hidden={openSection !== 'notifications'}
            className={cn(
              'grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out',
              openSection === 'notifications'
                ? 'grid-rows-[1fr] opacity-100 visible'
                : 'grid-rows-[0fr] opacity-0 invisible'
            )}
          >
            <div className="overflow-hidden">
              <div className="space-y-1 border-t border-[#D4AF37]/15 px-4 py-3 sm:px-5">
                <div className="pb-1 text-xs text-[#A69E88] sm:hidden">
                  {isSavingPrefs
                    ? 'جارٍ الحفظ...'
                    : hasSavedNotificationRecord
                      ? 'محفوظ في قاعدة البيانات'
                      : 'الإعداد الافتراضي (لم يُخصّص بعد)'}
                </div>
                <div className="divide-y divide-[#D4AF37]/15">
                  <ToggleSwitch
                    label="تنبيه عند إرسال تنبيه من زائر"
                    description="إشعارك في مركز الإشعارات عندما يرسل الزائر تنبيهًا عبر صفحة هذا الكارت."
                    checked={notifyOnVisitorAlert}
                    onChange={(val) =>
                      void handleToggleNotificationPref('notifyOnVisitorAlert', val)
                    }
                    disabled={
                      isSavingPrefs ||
                      isBusy ||
                      statusMeta.isAdminLocked ||
                      effectiveStatus === 'transferred' ||
                      effectiveStatus === 'relinquished'
                    }
                  />
                  <ToggleSwitch
                    label="تنبيه عند مسح رمز QR"
                    description="إشعارك عند كل مسح لرمز QR الخاص بهذا الكارت حتى بدون رسالة زائر."
                    checked={notifyOnQrScan}
                    onChange={(val) =>
                      void handleToggleNotificationPref('notifyOnQrScan', val)
                    }
                    disabled={
                      isSavingPrefs ||
                      isBusy ||
                      statusMeta.isAdminLocked ||
                      effectiveStatus === 'transferred' ||
                      effectiveStatus === 'relinquished'
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>

        {isVehicleCard && (
          <CarVisitorAlertsSection
            cardId={card.id}
            cardSerialNumber={card.serialNumber}
            isCardLocked={statusMeta.isAdminLocked}
            isExpanded={openSection === 'visitor_alerts'}
            onToggle={() => handleToggleSection('visitor_alerts')}
          />
        )}

        {/* Card Lifecycle Danger / Ownership Actions */}
        {(statusMeta.canUserDeactivate || statusMeta.canUserRelinquish) && (
          <SurfaceCard
            padding="none"
            className={cn(
              'overflow-hidden border-rose-500/25 transition-colors',
              openSection === 'lifecycle' && 'border-rose-500/45'
            )}
          >
            <button
              type="button"
              id="card-accordion-trigger-lifecycle"
              aria-expanded={openSection === 'lifecycle'}
              aria-controls="card-accordion-panel-lifecycle"
              onClick={() => handleToggleSection('lifecycle')}
              className="flex w-full items-center justify-between gap-3 px-4 py-4 text-right transition-colors hover:bg-rose-500/[0.04] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4AF37] cursor-pointer sm:px-5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
                <div className="space-y-0.5 min-w-0">
                  <h3 className="text-base font-bold text-[#F3D578]">
                    إدارة صلاحية الكارت والملكية
                  </h3>
                  <p className="text-xs text-[#A69E88]">
                    إلغاء تفعيل الكارت مؤقتًا أو التنازل النهائي عن ملكيته.
                  </p>
                </div>
              </div>
              <ChevronDown
                className={cn(
                  'h-5 w-5 shrink-0 text-rose-300 transition-transform duration-200',
                  openSection === 'lifecycle' && 'rotate-180'
                )}
                aria-hidden="true"
              />
            </button>

            <div
              id="card-accordion-panel-lifecycle"
              role="region"
              aria-labelledby="card-accordion-trigger-lifecycle"
              aria-hidden={openSection !== 'lifecycle'}
              className={cn(
                'grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out',
                openSection === 'lifecycle'
                  ? 'grid-rows-[1fr] opacity-100 visible'
                  : 'grid-rows-[0fr] opacity-0 invisible'
              )}
            >
              <div className="overflow-hidden">
                <div className="grid gap-4 border-t border-rose-500/20 px-4 py-4 md:grid-cols-2 sm:px-5">
                  {statusMeta.canUserDeactivate && (
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#D4AF37]/20 bg-[#09090B]/70 p-4">
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-[#F5F0E1]">إلغاء تفعيل الكارت</p>
                        <p className="text-xs leading-relaxed text-[#A69E88]">
                          يوقف الصفحة العامة وينهي ربط بيانات المركبة النشطة مع الاحتفاظ بملكية
                          الكارت لك لإعادة تفعيله لاحقًا.
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        onClick={() => setIsDeactivateModalOpen(true)}
                        disabled={isBusy}
                        leadingIcon={<Ban className="h-4 w-4" aria-hidden="true" />}
                      >
                        إلغاء تفعيل الكارت
                      </Button>
                    </div>
                  )}

                  {statusMeta.canUserRelinquish && (
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-950/15 p-4">
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-rose-200">التنازل عن الكارت</p>
                        <p className="text-xs leading-relaxed text-rose-200/80">
                          إجراء نهائي يزيل الكارت من حسابك وقائمتك بشكل دائم ويوقفه عن العمل مع
                          حفظ سجل الملكية.
                        </p>
                      </div>
                      <Button
                        variant="danger"
                        onClick={() => {
                          setRelinquishConfirmText('');
                          setIsRelinquishModalOpen(true);
                        }}
                        disabled={isBusy}
                        leadingIcon={<UserMinus className="h-4 w-4" aria-hidden="true" />}
                      >
                        التنازل عن الكارت نهائيًا
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </SurfaceCard>
        )}
      </div>

      {/* Edit Vehicle Profile Modal */}
      <ModalSheet
        isOpen={isEditModalOpen}
        onClose={() => {
          if (!isBusy) setIsEditModalOpen(false);
        }}
        title="تعديل بيانات المركبة وإعدادات الظهور"
      >
        <CarVehicleProfileForm
          mode="edit"
          initialProfile={vehicleProfile}
          isSubmitting={isBusy}
          onSubmit={handleSaveCarProfile}
          onCancel={() => setIsEditModalOpen(false)}
        />
      </ModalSheet>

      {/* Deactivate Card Confirmation Modal */}
      <ModalSheet
        isOpen={isDeactivateModalOpen}
        onClose={() => {
          if (!isBusy) setIsDeactivateModalOpen(false);
        }}
        title="تأكيد إلغاء تفعيل الكارت"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setIsDeactivateModalOpen(false)}
              disabled={isBusy}
            >
              تراجع
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleConfirmDeactivate()}
              isLoading={isBusy}
            >
              تأكيد إلغاء التفعيل
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-[#C8C0AA]">
          <p>
            سيتم إيقاف الكارت (<strong className="text-[#F3D578]">{card.serialNumber}</strong>)
            وإنهاء ربط الخدمة النشطة مؤقتًا دون حذف السجل التاريخي.
          </p>
          <p>
            ستحتفظ بملكية هذا الكارت، ولن يتمكن أي زائر من الوصول لبياناته حتى تعيد تفعيله عبر
            مسح رمز QR وإدخال بيانات خدمة جديدة.
          </p>
        </div>
      </ModalSheet>

      {/* Relinquish Card Irreversible Confirmation Modal */}
      <ModalSheet
        isOpen={isRelinquishModalOpen}
        onClose={() => {
          if (!isBusy) setIsRelinquishModalOpen(false);
        }}
        title="تحذير: التنازل النهائي عن الكارت"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setIsRelinquishModalOpen(false)}
              disabled={isBusy}
            >
              إلغاء
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmRelinquish()}
              isLoading={isBusy}
              disabled={relinquishConfirmText.trim() !== 'تنازل'}
            >
              تأكيد التنازل النهائي
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm leading-relaxed text-[#C8C0AA]">
          <AlertBanner
            variant="error"
            title="إجراء غير قابل للتراجع"
            message="بمجرد تأكيد التنازل، سيتم إيقاف الكارت وفصل ارتباطه بحسابك وإزالته نهائيًا من قائمة كروتك."
          />
          <p>
            لتأكيد التنازل عن الكارت (
            <strong className="text-[#F3D578]">{card.serialNumber}</strong>)، اكتب كلمة{' '}
            <strong className="text-rose-200">تنازل</strong> في الحقل التالي:
          </p>
          <TextInput
            id="confirm-relinquish-input"
            label="كلمة التأكيد"
            placeholder="اكتب: تنازل"
            value={relinquishConfirmText}
            onChange={(e) => setRelinquishConfirmText(e.target.value)}
            disabled={isBusy}
          />
        </div>
      </ModalSheet>
    </div>
  );
};
