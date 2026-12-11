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
  const statusMeta = getCardStatusMeta(card.status);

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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>{serviceDef.titleAr}</span>
                <span aria-hidden="true">·</span>
                <span className={cn('font-semibold', statusMeta.textClass)}>
                  {statusMeta.labelAr}
                </span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 sm:text-2xl dark:text-slate-100">
                {card.title}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {statusMeta.descriptionAr}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {(card.status === 'active' || card.status === 'paused') && (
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

        {/* Independent QR Identity & Metadata */}
        <div className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3 dark:border-slate-800">
          <div className="space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">هوية QR المستقلة</p>
            <div className="flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100" dir="ltr">
                {card.qrIdentity}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(card.qrIdentity, 'qr')}
                aria-label="نسخ هوية QR"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedField === 'qr' ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">الرقم التسلسلي المطبوع</p>
            <div className="flex items-center gap-2">
              <code className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100" dir="ltr">
                {card.serialNumber}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(card.serialNumber, 'serial')}
                aria-label="نسخ الرقم التسلسلي"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedField === 'serial' ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400">تاريخ التسجيل</p>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {formatArabicDate(card.createdAt)}
              {card.activatedAt && ` · فُعّل ${formatArabicDate(card.activatedAt)}`}
            </p>
          </div>
        </div>
      </SurfaceCard>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Extensible Service-Specific Slot (Phase 0 boundary) */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
            <QrCode className="h-5 w-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              بيانات الخدمة ({serviceDef.titleAr})
            </h3>
          </div>

          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {serviceDef.shortDescriptionAr}
          </p>

          <AlertBanner
            variant="info"
            title="نموذج بيانات الخدمة قيد الاعتماد المستقل"
            message={serviceDef.futureSchemaNoteAr}
          />

          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            ملاحظة معمارية: الكارت المطبوع يرتبط بهذه الهوية المستقلة ولا يُستبدل برابط ثابت قابل
            للمشاركة، وتُدار صفحة العرض العامة عند المسح في واجهة ويب مستقلة.
          </p>
        </SurfaceCard>

        {/* Independent Card Settings */}
        <SurfaceCard padding="md" className="space-y-2 lg:col-span-6">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
            <Shield className="h-5 w-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              إعدادات الكارت المستقلة
            </h3>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            <ToggleSwitch
              label="تفعيل صفحة الخدمة العامة عند المسح"
              description="يسمح بعرض صفحة الخدمة لمن يمسح الكارت المطبوع بكاميرا الهاتف."
              checked={card.settings.publicPageEnabled}
              onChange={() => onToggleSetting(card.id, 'publicPageEnabled')}
            />

            <ToggleSwitch
              label="تأكيد المسح قبل عرض وسائل التواصل"
              description="إضافة خطوة تحقق بسيطة في صفحة الخدمة العامة لحماية الخصوصية."
              checked={card.settings.requireScannerConfirmation}
              onChange={() => onToggleSetting(card.id, 'requireScannerConfirmation')}
            />

            <ToggleSwitch
              label="تنبيهات المسح الفورية"
              description="إرسال إشعار لحسابك عند مسح هذا الكارت (عند ربط الإشعارات)."
              checked={card.settings.notifyOnScan}
              onChange={() => onToggleSetting(card.id, 'notifyOnScan')}
            />
          </div>

          <p className="pt-2 text-xs text-slate-500 dark:text-slate-400">
            التعديلات هنا محلية مؤقتة في المرحلة صفر ولا تُحفظ في قاعدة بيانات بعد.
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
        <div className="space-y-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <p>
            تتيح منصة <strong className="text-slate-900 dark:text-slate-100">QR Cod</strong>{' '}
            إهداء الكارت المطبوع لشخص آخر بحيث يقوم المستلم بمسحه وتفعيله على حسابه المستقل،
            دون ربطه ببيانات المشتري الأول.
          </p>
          <AlertBanner
            variant="warning"
            title="غير متصل في المرحلة صفر"
            message="عملية نقل الملكية وإصدار رمز الإهداء الآمن ستتصل بخادم المنصة في مرحلة التكامل الخلفي."
          />
        </div>
      </ModalSheet>
    </div>
  );
};
