import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  CarFront,
  Check,
  Loader2,
  RotateCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { CarAlertTypesStatus } from '../../hooks/useCarAlertTypes';
import type {
  CarAlertTypeCatalogItem,
  CarVehicleProfileInput,
  VehicleProfile,
} from '../../types/card.types';
import { cn } from '../../utils/cn';
import { normalizeOptionalContactPhoneToE164 } from '../../utils/validators';
import { AlertBanner } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { ToggleSwitch } from '../ui/ToggleSwitch';

export interface CarFormFeedbackBanner {
  type: 'error' | 'warning';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface CarVehicleProfileFormProps {
  mode: 'activate' | 'edit';
  initialProfile?: VehicleProfile | null;
  alertTypes: CarAlertTypeCatalogItem[];
  alertTypesStatus: CarAlertTypesStatus;
  alertTypesError?: string | null;
  onRetryAlertTypes?: () => void;
  isSubmitting: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  feedbackBanner?: CarFormFeedbackBanner | null;
  onProfileFieldChanged?: () => void;
  onSubmit: (
    input: CarVehicleProfileInput,
    allowedAlertTypeKeys: string[]
  ) => Promise<void> | void;
  onCancel?: () => void;
}

export const CarVehicleProfileForm: React.FC<CarVehicleProfileFormProps> = ({
  mode,
  initialProfile,
  alertTypes,
  alertTypesStatus,
  alertTypesError,
  onRetryAlertTypes,
  isSubmitting,
  submitLabel,
  cancelLabel,
  feedbackBanner,
  onProfileFieldChanged,
  onSubmit,
  onCancel,
}) => {
  const [ownerDisplayName, setOwnerDisplayName] = useState(
    initialProfile?.ownerDisplayName ?? ''
  );
  const [contactPhone, setContactPhone] = useState(
    initialProfile?.contactPhoneE164 ?? ''
  );
  const [whatsappPhone, setWhatsappPhone] = useState(
    initialProfile?.whatsappPhoneE164 ?? ''
  );
  const [vehicleLabel, setVehicleLabel] = useState(initialProfile?.vehicleLabel ?? '');
  const [vehicleColor, setVehicleColor] = useState(initialProfile?.vehicleColor ?? '');
  const [plateHint, setPlateHint] = useState(initialProfile?.plateHint ?? '');

  const [showOwnerName, setShowOwnerName] = useState(
    initialProfile?.showOwnerName ?? true
  );
  const [showVehicleLabel, setShowVehicleLabel] = useState(
    initialProfile?.showVehicleLabel ?? true
  );
  const [showVehicleColor, setShowVehicleColor] = useState(
    initialProfile?.showVehicleColor ?? true
  );
  const [showPlateHint, setShowPlateHint] = useState(
    initialProfile?.showPlateHint ?? true
  );
  const [showPhone, setShowPhone] = useState(
    mode === 'edit' ? Boolean(initialProfile?.showPhone) : false
  );
  const [showWhatsapp, setShowWhatsapp] = useState(
    mode === 'edit' ? Boolean(initialProfile?.showWhatsapp) : false
  );

  const [selectedAlertKeys, setSelectedAlertKeys] = useState<string[]>(
    () => initialProfile?.enabledAlertTypeKeys ?? []
  );
  const hasUserTouchedAlertsRef = useRef(false);
  const hasInitializedDefaultAlertsRef = useRef(mode === 'edit');

  const [errors, setErrors] = useState<{
    ownerDisplayName?: string;
    contactPhone?: string;
    whatsappPhone?: string;
    vehicleLabel?: string;
    vehicleColor?: string;
    plateHint?: string;
    showPhone?: string;
    showWhatsapp?: string;
  }>({});
  const lockRef = useRef(false);

  const activeAlertKeySet = useMemo(
    () => new Set(alertTypes.filter((item) => item.isActive).map((item) => item.alertTypeKey)),
    [alertTypes]
  );

  const allowedAlertKeys = useMemo(
    () => Array.from(activeAlertKeySet),
    [activeAlertKeySet]
  );

  // Pre-select active alert types once on fresh activation when catalog finishes loading
  useEffect(() => {
    if (
      mode === 'activate' &&
      alertTypesStatus === 'ready' &&
      alertTypes.length > 0 &&
      !hasInitializedDefaultAlertsRef.current &&
      !hasUserTouchedAlertsRef.current
    ) {
      hasInitializedDefaultAlertsRef.current = true;
      setSelectedAlertKeys(alertTypes.map((item) => item.alertTypeKey));
    }
  }, [mode, alertTypesStatus, alertTypes]);

  const effectiveSelectedKeys = useMemo(
    () => selectedAlertKeys.filter((key) => activeAlertKeySet.has(key)),
    [selectedAlertKeys, activeAlertKeySet]
  );

  const markProfileChanged = () => {
    onProfileFieldChanged?.();
  };

  const handleToggleAlertKey = (key: string) => {
    if (isSubmitting) return;
    hasUserTouchedAlertsRef.current = true;
    setSelectedAlertKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const handleSelectAllAlerts = () => {
    if (isSubmitting) return;
    hasUserTouchedAlertsRef.current = true;
    setSelectedAlertKeys(allowedAlertKeys);
  };

  const handleClearAllAlerts = () => {
    if (isSubmitting) return;
    hasUserTouchedAlertsRef.current = true;
    setSelectedAlertKeys([]);
  };

  const handleToggleShowPhone = (nextValue: boolean) => {
    if (nextValue) {
      const normalized = normalizeOptionalContactPhoneToE164(contactPhone, 'رقم الهاتف');
      if (!normalized.ok || !normalized.value) {
        setErrors((prev) => ({
          ...prev,
          showPhone: 'أدخل رقم هاتف صالحًا أولًا قبل تفعيل إظهار زر الاتصال.',
          contactPhone: !normalized.ok ? normalized.message : prev.contactPhone,
        }));
        return;
      }
    }
    setErrors((prev) => ({ ...prev, showPhone: undefined }));
    setShowPhone(nextValue);
    markProfileChanged();
  };

  const handleToggleShowWhatsapp = (nextValue: boolean) => {
    if (nextValue) {
      const normalized = normalizeOptionalContactPhoneToE164(
        whatsappPhone,
        'رقم WhatsApp'
      );
      if (!normalized.ok || !normalized.value) {
        setErrors((prev) => ({
          ...prev,
          showWhatsapp: 'أدخل رقم WhatsApp صالحًا أولًا قبل تفعيل إظهار زر WhatsApp.',
          whatsappPhone: !normalized.ok ? normalized.message : prev.whatsappPhone,
        }));
        return;
      }
    }
    setErrors((prev) => ({ ...prev, showWhatsapp: undefined }));
    setShowWhatsapp(nextValue);
    markProfileChanged();
  };

  const isCatalogBlockingSubmit =
    alertTypesStatus === 'loading' || alertTypesStatus === 'error';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || lockRef.current || isCatalogBlockingSubmit) {
      return;
    }

    const nextErrors: typeof errors = {};
    const cleanOwnerName = ownerDisplayName.trim();
    const cleanLabel = vehicleLabel.trim();
    const cleanColor = vehicleColor.trim();
    const cleanPlate = plateHint.trim();

    if (cleanOwnerName.length < 2) {
      nextErrors.ownerDisplayName = 'اسم المالك للعرض مطلوب (حرفان على الأقل).';
    } else if (cleanOwnerName.length > 100) {
      nextErrors.ownerDisplayName = 'اسم المالك للعرض يجب ألا يتجاوز 100 حرف.';
    }

    if (cleanLabel.length < 2) {
      nextErrors.vehicleLabel = 'أدخل اسم أو وصف المركبة (حرفان على الأقل).';
    } else if (cleanLabel.length > 120) {
      nextErrors.vehicleLabel = 'اسم أو وصف المركبة يجب ألا يتجاوز 120 حرفًا.';
    }

    if (cleanColor.length > 40) {
      nextErrors.vehicleColor = 'لون المركبة يجب ألا يتجاوز 40 حرفًا.';
    }

    if (cleanPlate.length > 24) {
      nextErrors.plateHint = 'تلميح اللوحة يجب ألا يتجاوز 24 حرفًا.';
    }

    const phoneRes = normalizeOptionalContactPhoneToE164(contactPhone, 'رقم الهاتف');
    if (!phoneRes.ok) {
      nextErrors.contactPhone = phoneRes.message;
    }

    const whatsappRes = normalizeOptionalContactPhoneToE164(
      whatsappPhone,
      'رقم WhatsApp'
    );
    if (!whatsappRes.ok) {
      nextErrors.whatsappPhone = whatsappRes.message;
    }

    if (showPhone && (!phoneRes.ok || !phoneRes.value)) {
      nextErrors.showPhone = 'لا يمكن تفعيل إظهار زر الاتصال دون إدخال رقم هاتف صالح.';
    }

    if (showWhatsapp && (!whatsappRes.ok || !whatsappRes.value)) {
      nextErrors.showWhatsapp =
        'لا يمكن تفعيل إظهار زر WhatsApp دون إدخال رقم WhatsApp صالح.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    lockRef.current = true;
    try {
      await onSubmit(
        {
          ownerDisplayName: cleanOwnerName,
          vehicleLabel: cleanLabel,
          vehicleColor: cleanColor,
          plateHint: cleanPlate,
          contactPhone,
          whatsappPhone,
          contactPhoneE164: phoneRes.ok ? phoneRes.value : null,
          whatsappPhoneE164: whatsappRes.ok ? whatsappRes.value : null,
          showOwnerName,
          showVehicleLabel,
          showVehicleColor,
          showPlateHint,
          showPhone,
          showWhatsapp,
          enabledAlertTypeKeys: effectiveSelectedKeys,
        },
        allowedAlertKeys
      );
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {feedbackBanner && (
        <AlertBanner
          variant={feedbackBanner.type}
          title={feedbackBanner.title}
          message={feedbackBanner.message}
          action={
            feedbackBanner.actionLabel && feedbackBanner.onAction ? (
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={feedbackBanner.onAction}
                disabled={isSubmitting}
                leadingIcon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
              >
                {feedbackBanner.actionLabel}
              </Button>
            ) : undefined
          }
        />
      )}

      {/* Owner & Contact Info */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
          <UserRound className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <span>بيانات المالك والتواصل</span>
        </div>

        <TextInput
          id="car-owner-display-name"
          label="اسم المالك للعرض *"
          placeholder="مثال: أحمد محمد"
          value={ownerDisplayName}
          onChange={(e) => {
            setOwnerDisplayName(e.target.value);
            markProfileChanged();
            if (errors.ownerDisplayName) {
              setErrors((prev) => ({ ...prev, ownerDisplayName: undefined }));
            }
          }}
          error={errors.ownerDisplayName}
          disabled={isSubmitting}
          maxLength={100}
          hint="الاسم الذي يظهر للزائر عند تفعيل خيار إظهار اسم المالك (من 2 إلى 100 حرف)."
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="car-contact-phone"
            label="رقم الهاتف للاتصال (اختياري)"
            type="tel"
            dir="ltr"
            placeholder="01012345678 أو +201012345678"
            value={contactPhone}
            onChange={(e) => {
              const nextVal = e.target.value;
              setContactPhone(nextVal);
              markProfileChanged();
              if (!nextVal.trim() && showPhone) {
                setShowPhone(false);
              }
              if (errors.contactPhone || errors.showPhone) {
                setErrors((prev) => ({
                  ...prev,
                  contactPhone: undefined,
                  showPhone: undefined,
                }));
              }
            }}
            error={errors.contactPhone}
            disabled={isSubmitting}
            hint="يُحفظ بصيغة دولية E.164 (يدعم الأرقام المصرية المحلية والدولية)."
          />

          <TextInput
            id="car-whatsapp-phone"
            label="رقم WhatsApp (اختياري)"
            type="tel"
            dir="ltr"
            placeholder="01012345678 أو +201012345678"
            value={whatsappPhone}
            onChange={(e) => {
              const nextVal = e.target.value;
              setWhatsappPhone(nextVal);
              markProfileChanged();
              if (!nextVal.trim() && showWhatsapp) {
                setShowWhatsapp(false);
              }
              if (errors.whatsappPhone || errors.showWhatsapp) {
                setErrors((prev) => ({
                  ...prev,
                  whatsappPhone: undefined,
                  showWhatsapp: undefined,
                }));
              }
            }}
            error={errors.whatsappPhone}
            disabled={isSubmitting}
            hint="يُستخدم لزر WhatsApp فقط عند تفعيل خيار إظهاره أدناه."
          />
        </div>
      </div>

      {/* Vehicle Info */}
      <div className="space-y-4 border-t border-[#D4AF37]/15 pt-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
          <CarFront className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <span>بيانات المركبة الأساسية</span>
        </div>

        <TextInput
          id="car-vehicle-label"
          label="اسم / وصف المركبة *"
          placeholder="مثال: تويوتا كامري 2024"
          value={vehicleLabel}
          onChange={(e) => {
            setVehicleLabel(e.target.value);
            markProfileChanged();
            if (errors.vehicleLabel) {
              setErrors((prev) => ({ ...prev, vehicleLabel: undefined }));
            }
          }}
          error={errors.vehicleLabel}
          disabled={isSubmitting}
          maxLength={120}
          hint="يُستخدم لتمييز المركبة داخل كروتك وفي صفحة الزائر عند تفعيله (من 2 إلى 120 حرفًا)."
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="car-vehicle-color"
            label="لون المركبة (اختياري)"
            placeholder="مثال: أبيض لؤلؤي"
            value={vehicleColor}
            onChange={(e) => {
              setVehicleColor(e.target.value);
              markProfileChanged();
              if (errors.vehicleColor) {
                setErrors((prev) => ({ ...prev, vehicleColor: undefined }));
              }
            }}
            error={errors.vehicleColor}
            disabled={isSubmitting}
            maxLength={40}
          />

          <TextInput
            id="car-plate-hint"
            label="تلميح رقم اللوحة (اختياري)"
            dir="ltr"
            placeholder="مثال: أ ب ج · **42"
            value={plateHint}
            onChange={(e) => {
              setPlateHint(e.target.value);
              markProfileChanged();
              if (errors.plateHint) {
                setErrors((prev) => ({ ...prev, plateHint: undefined }));
              }
            }}
            error={errors.plateHint}
            disabled={isSubmitting}
            maxLength={24}
          />
        </div>
      </div>

      {/* Visitor Visibility Flags */}
      <div className="space-y-2 border-t border-[#D4AF37]/15 pt-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
          <ShieldCheck className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <span>إعدادات الظهور للزائر عند المسح</span>
        </div>

        <div className="divide-y divide-[#D4AF37]/15">
          <ToggleSwitch
            label="إظهار اسم المالك"
            description="عرض اسم العرض الخاص بك في صفحة الكارت العامة."
            checked={showOwnerName}
            onChange={(val) => {
              setShowOwnerName(val);
              markProfileChanged();
            }}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار وصف المركبة"
            description="عرض اسم أو نوع المركبة للزائر."
            checked={showVehicleLabel}
            onChange={(val) => {
              setShowVehicleLabel(val);
              markProfileChanged();
            }}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار لون المركبة"
            description="عرض لون المركبة لتسهيل التعرف عليها."
            checked={showVehicleColor}
            onChange={(val) => {
              setShowVehicleColor(val);
              markProfileChanged();
            }}
            disabled={isSubmitting}
          />
          <ToggleSwitch
            label="إظهار تلميح اللوحة"
            description="عرض التلميح الجزئي للوحة لتأكيد المركبة الصحيحة."
            checked={showPlateHint}
            onChange={(val) => {
              setShowPlateHint(val);
              markProfileChanged();
            }}
            disabled={isSubmitting}
          />
          <div>
            <ToggleSwitch
              label="إظهار زر الاتصال الهاتفي"
              description={
                contactPhone.trim()
                  ? 'السماح للزائر بالاتصال على رقم الهاتف المدخل.'
                  : 'أدخل رقم هاتف صالحًا أولًا لتفعيل هذا الخيار.'
              }
              checked={showPhone}
              onChange={handleToggleShowPhone}
              disabled={isSubmitting}
            />
            {errors.showPhone && (
              <p className="pb-2 text-xs font-medium text-rose-300">{errors.showPhone}</p>
            )}
          </div>
          <div>
            <ToggleSwitch
              label="إظهار زر WhatsApp"
              description={
                whatsappPhone.trim()
                  ? 'السماح للزائر بمراسلتك عبر رقم WhatsApp المدخل.'
                  : 'أدخل رقم WhatsApp صالحًا أولًا لتفعيل هذا الخيار.'
              }
              checked={showWhatsapp}
              onChange={handleToggleShowWhatsapp}
              disabled={isSubmitting}
            />
            {errors.showWhatsapp && (
              <p className="pb-2 text-xs font-medium text-rose-300">
                {errors.showWhatsapp}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Alert Types Catalog */}
      <div className="space-y-3 border-t border-[#D4AF37]/15 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#E5C76B]">
            <BellRing className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
            <span>أنواع التنبيهات المسموح باستقبالها على هذا الكارت</span>
          </div>

          {alertTypesStatus === 'ready' && alertTypes.length > 1 && (
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={handleSelectAllAlerts}
                disabled={isSubmitting}
                className="font-semibold text-[#E5C76B] hover:text-[#F3D578] hover:underline disabled:opacity-50 cursor-pointer"
              >
                تحديد الكل
              </button>
              <button
                type="button"
                onClick={handleClearAllAlerts}
                disabled={isSubmitting}
                className="font-semibold text-[#A69E88] hover:text-[#F5F0E1] hover:underline disabled:opacity-50 cursor-pointer"
              >
                إلغاء التحديد
              </button>
            </div>
          )}
        </div>

        {alertTypesStatus === 'loading' && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/70 px-4 py-4 text-xs text-[#C8C0AA]">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#D4AF37]" aria-hidden="true" />
            <span>جارٍ تحميل أنواع التنبيهات النشطة من قاعدة البيانات...</span>
          </div>
        )}

        {alertTypesStatus === 'error' && (
          <AlertBanner
            variant="error"
            title="تعذر تحميل أنواع التنبيهات"
            message={
              alertTypesError ??
              'تحقق من اتصال الإنترنت ثم أعد المحاولة قبل حفظ الكارت.'
            }
            action={
              onRetryAlertTypes ? (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={onRetryAlertTypes}
                  disabled={isSubmitting}
                  leadingIcon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
                >
                  إعادة المحاولة
                </Button>
              ) : undefined
            }
          />
        )}

        {alertTypesStatus === 'empty' && (
          <AlertBanner
            variant="info"
            title="لا توجد أنواع تنبيهات نشطة حاليًا"
            message="يمكنك متابعة حفظ بيانات الكارت الآن، وستظهر أي أنواع جديدة هنا فور تفعيلها."
          />
        )}

        {alertTypesStatus === 'ready' && alertTypes.length > 0 && (
          <div className="space-y-2">
            {alertTypes.map((alertType) => {
              const isSelected = effectiveSelectedKeys.includes(alertType.alertTypeKey);
              return (
                <button
                  key={alertType.alertTypeKey}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => handleToggleAlertKey(alertType.alertTypeKey)}
                  disabled={isSubmitting}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-right transition-colors disabled:opacity-50 cursor-pointer',
                    isSelected
                      ? 'border-[#D4AF37]/60 bg-[#D4AF37]/10'
                      : 'border-[#D4AF37]/20 bg-[#09090B]/60 hover:border-[#D4AF37]/40'
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                      isSelected
                        ? 'border-[#D4AF37] bg-[#D4AF37] text-[#09090B]'
                        : 'border-[#A69E88]/50 bg-transparent text-transparent'
                    )}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-sm font-bold text-[#F5F0E1]">
                      {alertType.titleAr}
                    </span>
                    {alertType.helperAr && (
                      <span className="block text-xs leading-relaxed text-[#A69E88]">
                        {alertType.helperAr}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
            <p className="text-xs text-[#A69E88]">
              {effectiveSelectedKeys.length === 0
                ? 'لم يتم تحديد أي نوع تنبيه لهذا الكارت.'
                : `تم اختيار ${effectiveSelectedKeys.length} من ${alertTypes.length} نوع تنبيه.`}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2.5 border-t border-[#D4AF37]/15 pt-4 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {cancelLabel ?? (mode === 'activate' ? 'إلغاء وتغيير الكارت' : 'إلغاء')}
          </Button>
        )}
        <Button
          type="submit"
          isLoading={isSubmitting}
          disabled={isCatalogBlockingSubmit}
        >
          {submitLabel ??
            (mode === 'activate' ? 'حفظ البيانات وتفعيل الكارت' : 'حفظ التعديلات')}
        </Button>
      </div>
    </form>
  );
};
