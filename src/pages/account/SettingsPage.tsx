import React, { useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Bell,
  CreditCard,
  Monitor,
  Moon,
  RotateCcw,
  Smartphone,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { CAPACITOR_PREP_CONFIG } from '../../config/capacitor.config';
import { authService } from '../../services/auth/authService';
import { databaseService } from '../../services/database/databaseService';
import type { QrCard } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { AppSettings, ThemePreference } from '../../types/ui.types';
import type { UserProfile } from '../../types/user.types';
import { cn } from '../../utils/cn';
import { getCardStatusMeta, resolveEffectiveCardStatus } from '../../utils/formatters';

interface SettingsPageProps {
  user: UserProfile;
  cards: QrCard[];
  settings: AppSettings;
  unreadNotificationsCount: number;
  onNavigate: (route: AppRoute) => void;
  onReloadCards: () => Promise<boolean>;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onResetSettings: () => void;
  onAccountDeleted: () => Promise<void>;
}

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  labelAr: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { value: 'light', labelAr: 'فاتح', Icon: Sun },
  { value: 'dark', labelAr: 'داكن', Icon: Moon },
  { value: 'system', labelAr: 'النظام', Icon: Monitor },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  cards,
  settings,
  unreadNotificationsCount,
  onNavigate,
  onReloadCards,
  onUpdateSetting,
  onResetSettings,
  onAccountDeleted,
}) => {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [savingCardId, setSavingCardId] = useState<string | null>(null);
  const [cardPrefFeedback, setCardPrefFeedback] = useState<{
    type: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);

  const requiresPasswordReauth = user.authProvider !== 'google';
  const canConfirmDelete =
    deleteConfirmText.trim() === 'حذف' &&
    (!requiresPasswordReauth || deletePassword.length >= 6);

  const handleToggleCardPreference = async (
    card: QrCard,
    field: 'notifyOnVisitorAlert' | 'notifyOnQrScan',
    nextValue: boolean
  ) => {
    if (savingCardId !== null) return;

    const currentVisitor =
      card.notificationPreferences?.notifyOnVisitorAlert ??
      card.settings.notifyOnVisitorAlert ??
      true;
    const currentScan =
      card.notificationPreferences?.notifyOnQrScan ?? card.settings.notifyOnScan;

    const nextInput = {
      notifyOnVisitorAlert:
        field === 'notifyOnVisitorAlert' ? nextValue : currentVisitor,
      notifyOnQrScan: field === 'notifyOnQrScan' ? nextValue : currentScan,
    };

    setSavingCardId(card.id);
    setCardPrefFeedback(null);

    try {
      const result = await databaseService.saveCardNotificationPreferences(
        card.id,
        nextInput
      );

      if (result.ok) {
        await onReloadCards();
        setCardPrefFeedback({
          type: 'success',
          title: `تم حفظ تفضيلات (${card.title})`,
          message: 'تم تحديث تفضيلات إشعارات الكارت في قاعدة البيانات بنجاح.',
        });
      } else {
        setCardPrefFeedback({
          type: 'error',
          title: `تعذر حفظ تفضيلات (${card.title})`,
          message: result.message,
        });
      }
    } finally {
      setSavingCardId(null);
    }
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDeleting || !canConfirmDelete) return;

    setIsDeleting(true);
    setDeleteError(null);
    try {
      const result = await authService.deleteAccountPermanently({
        confirmation: deleteConfirmText.trim(),
        password: requiresPasswordReauth ? deletePassword : undefined,
      });

      if (!result.ok) {
        setDeleteError(result.message);
        return;
      }

      setIsDeleteModalOpen(false);
      await onAccountDeleted();
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Notifications & Profile Shortcuts moved into Settings */}
      <section aria-label="اختصارات الحساب والإشعارات" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SurfaceCard
          padding="sm"
          className="flex items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#D4AF37]/50"
          onClick={() => onNavigate('notifications')}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/15 text-[#F3D578]">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F5F0E1]">الإشعارات والتنبيهات</p>
              <p className="text-xs text-[#A69E88]">
                {unreadNotificationsCount > 0
                  ? `لديك ${unreadNotificationsCount} إشعار غير مقروء`
                  : 'مراجعة إشعارات النظام والكروت'}
              </p>
            </div>
          </div>
          {unreadNotificationsCount > 0 ? (
            <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#D4AF37] px-2 text-xs font-extrabold text-[#09090B] tabular-nums">
              {unreadNotificationsCount}
            </span>
          ) : (
            <ArrowLeft className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          )}
        </SurfaceCard>

        <SurfaceCard
          padding="sm"
          className="flex items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#D4AF37]/50"
          onClick={() => onNavigate('blocked_visitors')}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/15 text-rose-200">
              <Ban className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F5F0E1]">الزوار المحظورون</p>
              <p className="text-xs text-[#A69E88]">إدارة وفك الحظر المحلي على كروتك</p>
            </div>
          </div>
          <ArrowLeft className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
        </SurfaceCard>

        <SurfaceCard
          padding="sm"
          className="flex items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[#D4AF37]/50"
          onClick={() => onNavigate('profile')}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/15 text-[#F3D578]">
              <User className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F5F0E1]">إدارة الملف الشخصي</p>
              <p className="text-xs text-[#A69E88]">تحديث الاسم أو رقم الجوال أو البريد</p>
            </div>
          </div>
          <ArrowLeft className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
        </SurfaceCard>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Per-Card DB Notification Preferences */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-7">
          <div className="flex items-start gap-2.5 border-b border-[#D4AF37]/15 pb-3">
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
            <div className="space-y-0.5">
              <h2 className="text-base font-bold text-[#F3D578]">
                تفضيلات إشعارات الكروت (في قاعدة البيانات)
              </h2>
              <p className="text-xs text-[#A69E88]">
                لكل كارت إعداداته المستقلة المحفوظة في قاعدة بيانات حسابك ولا تعتمد على تخزين الجهاز.
              </p>
            </div>
          </div>

          {cardPrefFeedback && (
            <AlertBanner
              variant={cardPrefFeedback.type}
              title={cardPrefFeedback.title}
              message={cardPrefFeedback.message}
            />
          )}

          {cards.length === 0 ? (
            <div className="space-y-3 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4 text-center">
              <p className="text-sm font-semibold text-[#F5F0E1]">
                لا توجد كروت مرتبطة بحسابك حاليًا
              </p>
              <p className="text-xs text-[#A69E88]">
                بعد تفعيل أي كارت، ستظهر هنا مفاتيح التحكم بإشعاراته المستقلة.
              </p>
              <Button size="md" variant="outline" onClick={() => onNavigate('add_card')}>
                إضافة وتفعيل كارت
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {cards.map((card) => {
                const effectiveStatus = resolveEffectiveCardStatus(card);
                const statusMeta = getCardStatusMeta(effectiveStatus, card.pauseReason);
                const notifyOnVisitorAlert =
                  card.notificationPreferences?.notifyOnVisitorAlert ??
                  card.settings.notifyOnVisitorAlert ??
                  true;
                const notifyOnQrScan =
                  card.notificationPreferences?.notifyOnQrScan ??
                  card.settings.notifyOnScan;
                const hasSavedRecord = Boolean(
                  card.notificationPreferences?.hasSavedRecord ??
                    card.settings.preferencesSyncedFromDb
                );
                const isCardLocked =
                  savingCardId !== null ||
                  statusMeta.isAdminLocked ||
                  effectiveStatus === 'transferred' ||
                  effectiveStatus === 'relinquished';

                return (
                  <div
                    key={card.id}
                    className="rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/70 p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/15 pb-2.5">
                      <div className="flex items-center gap-2">
                        <CreditCard className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
                        <span className="text-sm font-bold text-[#F5F0E1]">{card.title}</span>
                        <code className="font-mono text-xs text-[#A69E88]" dir="ltr">
                          {card.serialNumber}
                        </code>
                      </div>
                      <span className="text-[11px] text-[#A69E88]">
                        {savingCardId === card.id
                          ? 'جارٍ الحفظ في قاعدة البيانات...'
                          : hasSavedRecord
                            ? 'محفوظ في قاعدة البيانات'
                            : 'افتراضي (لم يُخصّص بعد)'}
                      </span>
                    </div>

                    <div className="divide-y divide-[#D4AF37]/10">
                      <ToggleSwitch
                        label="تنبيه إشعارات الزوار"
                        description="استلام إشعار عند إرسال زائر تنبيهًا لهذا الكارت."
                        checked={notifyOnVisitorAlert}
                        onChange={(val) =>
                          void handleToggleCardPreference(
                            card,
                            'notifyOnVisitorAlert',
                            val
                          )
                        }
                        disabled={isCardLocked}
                      />
                      <ToggleSwitch
                        label="تنبيه مسح رمز QR"
                        description="استلام إشعار عند كل مسح لرمز QR الخاص بهذا الكارت."
                        checked={notifyOnQrScan}
                        onChange={(val) =>
                          void handleToggleCardPreference(card, 'notifyOnQrScan', val)
                        }
                        disabled={isCardLocked}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>

        {/* Local-Only Device & Appearance Preferences */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-5">
          <div className="space-y-0.5 border-b border-[#D4AF37]/15 pb-3">
            <h2 className="text-base font-bold text-[#F3D578]">
              إعدادات المظهر والجهاز المحلية
            </h2>
            <p className="text-xs text-[#A69E88]">
              تُحفظ على هذا الجهاز فقط ولا تؤثر على إعدادات الإشعارات في قاعدة البيانات.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-[#E5C76B]">سمة الواجهة (على هذا الجهاز فقط)</p>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map(({ value, labelAr, Icon }) => {
                const selected = settings.theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => onUpdateSetting('theme', value)}
                    aria-pressed={selected}
                    className={cn(
                      'flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors cursor-pointer',
                      selected
                        ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3D578]'
                        : 'border-[#D4AF37]/25 bg-[#09090B] text-[#C8C0AA] hover:border-[#D4AF37]/50 hover:text-[#F3D578]'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{labelAr}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-[#D4AF37]/15 border-t border-[#D4AF37]/15 pt-2">
            <ToggleSwitch
              label="التركيز التلقائي لكاميرا المسح"
              description="إعداد محلي على هذا الجهاز لتهيئة عدسة المسح عند فتح صفحة إضافة كارت."
              checked={settings.cameraAutoFocusEnabled}
              onChange={(val) => onUpdateSetting('cameraAutoFocusEnabled', val)}
            />

            <ToggleSwitch
              label="إخفاء الأرقام التسلسلية في القوائم"
              description="إعداد عرض محلي على هذا الجهاز لإخفاء الرقم التسلسلي في القوائم فقط."
              checked={settings.hideSensitivePreviewInList}
              onChange={(val) => onUpdateSetting('hideSensitivePreviewInList', val)}
            />
          </div>
        </SurfaceCard>
      </div>

      {/* Android / Capacitor Readiness Card */}
      <SurfaceCard padding="md" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/15 text-[#F3D578]">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#F5F0E1]">
              تطبيق QREZA للأندرويد والويب
            </h3>
            <p className="text-xs leading-relaxed text-[#A69E88]">
              معرّف الحزمة:{' '}
              <code className="font-mono text-[#E5C76B]" dir="ltr">
                {CAPACITOR_PREP_CONFIG.appId}
              </code>
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          onClick={onResetSettings}
          leadingIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
        >
          استعادة إعدادات الجهاز الافتراضية
        </Button>
      </SurfaceCard>

      {/* Permanent Account Deletion Danger Zone */}
      <SurfaceCard padding="md" className="space-y-4 border-rose-500/35 bg-rose-950/10">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-rose-200">
              حذف الحساب نهائيًا
            </h3>
            <p className="max-w-2xl text-xs leading-relaxed text-rose-200/80">
              سيؤدي حذف الحساب إلى أرشفة بيانات الحساب والكروت في الأرشيف الرسمي بالخادم،
              وإيقاف جميع كروتك وإبطال رموزها، وحذف حساب الدخول نهائيًا دون إمكانية التراجع.
            </p>
          </div>

          <Button
            variant="danger"
            onClick={() => {
              setDeletePassword('');
              setDeleteConfirmText('');
              setDeleteError(null);
              setIsDeleteModalOpen(true);
            }}
            leadingIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
          >
            حذف الحساب نهائيًا
          </Button>
        </div>
      </SurfaceCard>

      <div className="flex items-center gap-2 text-xs text-[#A69E88]">
        <Bell className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
        <span>QREZA — إعدادات التطبيق والخصوصية</span>
      </div>

      {/* Permanent Account Deletion Confirmation Modal */}
      <ModalSheet
        isOpen={isDeleteModalOpen}
        onClose={() => {
          if (!isDeleting) setIsDeleteModalOpen(false);
        }}
        title="تأكيد الحذف النهائي للحساب"
      >
        <form onSubmit={handleConfirmDeleteAccount} className="space-y-4" noValidate>
          <AlertBanner
            variant="error"
            title="تحذير: عملية نهائية لا يمكن التراجع عنها"
            message="عند تأكيد الحذف، ستتوقف جميع كروتك فورًا وتنتقل للأرشيف الرسمي، ويُحذف حساب الدخول بشكل دائم."
          />

          {deleteError && (
            <AlertBanner
              variant="warning"
              title="تعذر تنفيذ حذف الحساب"
              message={deleteError}
            />
          )}

          {requiresPasswordReauth ? (
            <TextInput
              id="delete-account-password"
              type="password"
              label="كلمة المرور الحالية (للتحقق من الهوية)"
              dir="ltr"
              placeholder="أدخل كلمة المرور الحالية"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              disabled={isDeleting}
            />
          ) : (
            <p className="rounded-xl border border-[#D4AF37]/20 bg-[#09090B] p-3 text-xs text-[#C8C0AA]">
              سيتم التحقق من جلستك النشطة المرتبطة بحساب Google ({user.email}) على الخادم قبل إتمام
              الحذف.
            </p>
          )}

          <TextInput
            id="delete-account-confirm-word"
            label='اكتب كلمة "حذف" للتأكيد النهائي'
            placeholder="اكتب: حذف"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            disabled={isDeleting}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDeleteModalOpen(false)}
              disabled={isDeleting}
            >
              تراجع
            </Button>
            <Button
              type="submit"
              variant="danger"
              isLoading={isDeleting}
              disabled={!canConfirmDelete}
            >
              تأكيد الحذف النهائي للحساب
            </Button>
          </div>
        </form>
      </ModalSheet>
    </div>
  );
};
