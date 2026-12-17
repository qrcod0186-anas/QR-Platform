import React, { useState } from 'react';
import { Check, Copy, Gift, PauseCircle, PlayCircle, QrCode, Shield } from 'lucide-react';
import { CardTypeIcon } from '../../components/cards/CardTypeIcon';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { EmptyState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { cardServiceRegistry } from '../../services/cards/cardServiceRegistry';
import type { CardPrivacySettings, QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import { cn } from '../../utils/cn';
import { formatArabicDate, getCardStatusMeta } from '../../utils/formatters';

interface CardDetailsPageProps {
  card: QrCard | undefined;
  onToggleSetting: (cardId: string, key: keyof CardPrivacySettings) => void;
  onTogglePause: (cardId: string) => void;
  onNavigate: (route: AppRoute) => void;
}

export const CardDetailsPage: React.FC<CardDetailsPageProps> = ({
  card,
  onToggleSetting,
  onTogglePause,
  onNavigate,
}) => {
  const [copiedField, setCopiedField] = useState<'qr' | 'serial' | null>(null);
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);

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
  const statusMeta = getCardStatusMeta(card.status);
  const isVehicleCard = card.type === 'vehicle' || card.serviceCode === 'car';
  const vehicleProfile = card.vehicleProfile ?? null;

  const handleCopy = async (value: string, field: 'qr' | 'serial') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="space-y-6">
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
              <p className="text-sm text-[#C8C0AA]">
                {statusMeta.descriptionAr}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {card.isDemoData && (card.status === 'active' || card.status === 'paused') && (
              <Button
                variant="outline"
                onClick={() => onTogglePause(card.id)}
                leadingIcon={
                  card.status === 'active' ? (
                    <PauseCircle className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  )
                }
              >
                {card.status === 'active' ? 'إيقاف مؤقت' : 'إعادة تفعيل'}
              </Button>
            )}

            <Button
              variant="secondary"
              onClick={() => setIsGiftModalOpen(true)}
              leadingIcon={<Gift className="h-4 w-4" aria-hidden="true" />}
            >
              إهداء الكارت
            </Button>
          </div>
        </div>

        {/* Card Serial & Dates Metadata (never displays qr_token_hash) */}
        <div className="grid gap-4 border-t border-[#D4AF37]/15 pt-5 sm:grid-cols-3">
          {card.qrIdentity ? (
            <div className="space-y-1">
              <p className="text-xs text-[#A69E88]">هوية QR المستقلة (تجريبي)</p>
              <div className="flex items-center gap-2">
                <code className="font-mono text-sm font-semibold text-[#F5F0E1] tabular-nums" dir="ltr">
                  {card.qrIdentity}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(card.qrIdentity!, 'qr')}
                  aria-label="نسخ هوية QR"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A69E88] hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
                >
                  {copiedField === 'qr' ? (
                    <Check className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          ) : (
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
          )}

          <div className="space-y-1">
            <p className="text-xs text-[#A69E88]">الرقم التسلسلي المطبوع</p>
            <div className="flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-[#F5F0E1] tabular-nums" dir="ltr">
                {card.serialNumber}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(card.serialNumber, 'serial')}
                aria-label="نسخ الرقم التسلسلي"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#A69E88] hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
              >
                {copiedField === 'serial' ? (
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

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Service-Specific Data Section */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-[#D4AF37]/15 pb-3">
            <QrCode className="h-5 w-5 text-[#D4AF37]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#F3D578]">
              بيانات الخدمة ({serviceTitle})
            </h3>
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
          ) : isVehicleCard && !card.isDemoData ? (
            <AlertBanner
              variant="info"
              title="ملف المركبة غير مضاف بعد"
              message="هذا الكارت مفعّل على حسابك، ولم تُسجل له بيانات مركبة في ملف السيارة حتى الآن."
            />
          ) : (
            <>
              <p className="text-sm leading-relaxed text-[#C8C0AA]">
                {serviceDef.shortDescriptionAr}
              </p>
              <AlertBanner
                variant="info"
                title="نموذج بيانات الخدمة قيد الاعتماد المستقل"
                message={serviceDef.futureSchemaNoteAr}
              />
            </>
          )}

          <p className="text-xs leading-relaxed text-[#A69E88]">
            ملاحظة معمارية: الكارت المطبوع يرتبط بهويته المستقلة ولا يُستبدل برابط ثابت قابل
            للمشاركة، وتُدار صفحة العرض العامة عند المسح في واجهة ويب مستقلة.
          </p>
        </SurfaceCard>

        {/* Independent Card Settings / Vehicle Visibility Flags */}
        <SurfaceCard padding="md" className="space-y-2 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-[#D4AF37]/15 pb-3">
            <Shield className="h-5 w-5 text-[#D4AF37]" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#F3D578]">
              {vehicleProfile ? 'إعدادات الظهور للمركبة' : 'إعدادات الكارت المستقلة'}
            </h3>
          </div>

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
                onChange={() => onToggleSetting(card.id, 'publicPageEnabled')}
                disabled={!card.isDemoData}
              />

              <ToggleSwitch
                label="تأكيد المسح قبل عرض وسائل التواصل"
                description="إضافة خطوة تحقق بسيطة في صفحة الخدمة العامة لحماية الخصوصية."
                checked={card.settings.requireScannerConfirmation}
                onChange={() => onToggleSetting(card.id, 'requireScannerConfirmation')}
                disabled={!card.isDemoData}
              />

              <ToggleSwitch
                label="تنبيهات المسح الفورية"
                description="إرسال إشعار لحسابك عند مسح هذا الكارت (عند ربط الإشعارات)."
                checked={card.settings.notifyOnScan}
                onChange={() => onToggleSetting(card.id, 'notifyOnScan')}
                disabled={!card.isDemoData}
              />
            </div>
          )}

          <p className="pt-2 text-xs text-[#A69E88]">
            {card.isDemoData
              ? 'التعديلات هنا محلية للعرض التجريبي فقط.'
              : 'حفظ تعديلات بيانات الكارت وإعدادات الظهور على الخادم سيتم في المرحلة المخصصة لتعديل بيانات الخدمة.'}
          </p>
        </SurfaceCard>
      </div>

      {/* Gift Card Modal Sheet */}
      <ModalSheet
        isOpen={isGiftModalOpen}
        onClose={() => setIsGiftModalOpen(false)}
        title="إهداء الكارت لشخص آخر"
        footer={
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setIsGiftModalOpen(false)}>
              إغلاق
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm leading-relaxed text-[#C8C0AA]">
          <p>
            تتيح منصة <strong className="text-[#F3D578]">QR Cod</strong>{' '}
            إهداء الكارت المطبوع لشخص آخر بحيث يقوم المستلم بمسحه وتفعيله على حسابه المستقل،
            دون ربطه ببيانات المشتري الأول.
          </p>
          <AlertBanner
            variant="warning"
            title="خارج نطاق هذه المرحلة"
            message="عملية نقل الملكية وإصدار رمز الإهداء الآمن ستُفعّل في مرحلة ربط عمليات الكروت."
          />
        </div>
      </ModalSheet>
    </div>
  );
};
