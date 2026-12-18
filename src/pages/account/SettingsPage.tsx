import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Lock,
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
import type { AppRoute } from '../../types/navigation.types';
import type { AppSettings, ThemePreference } from '../../types/ui.types';
import type { UserProfile } from '../../types/user.types';
import { cn } from '../../utils/cn';

interface SettingsPageProps {
  user: UserProfile;
  settings: AppSettings;
  unreadNotificationsCount: number;
  onNavigate: (route: AppRoute) => void;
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
  settings,
  unreadNotificationsCount,
  onNavigate,
  onUpdateSetting,
  onResetSettings,
  onAccountDeleted,
}) => {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const requiresPasswordReauth = user.authProvider !== 'google';
  const canConfirmDelete =
    deleteConfirmText.trim() === 'حذف' &&
    (!requiresPasswordReauth || deletePassword.length >= 6);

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
      <section aria-label="اختصارات الحساب والإشعارات" className="grid gap-3 sm:grid-cols-2">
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
        {/* Appearance & App Preferences */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-6">
          <div className="space-y-0.5 border-b border-[#D4AF37]/15 pb-3">
            <h2 className="text-base font-bold text-[#F3D578]">
              المظهر وتفضيلات التطبيق
            </h2>
            <p className="text-xs text-[#A69E88]">
              تُحفظ التفضيلات محليًا على جهازك.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-[#E5C76B]">سمة الواجهة</p>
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
              description="تهيئة عدسة المسح للالتقاط السريع عند فتح صفحة إضافة كارت."
              checked={settings.cameraAutoFocusEnabled}
              onChange={(val) => onUpdateSetting('cameraAutoFocusEnabled', val)}
            />
          </div>
        </SurfaceCard>

        {/* Notifications & Privacy */}
        <SurfaceCard padding="md" className="space-y-4 lg:col-span-6">
          <div className="flex items-center gap-2 border-b border-[#D4AF37]/15 pb-3">
            <Lock className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[#F3D578]">
              الإشعارات والخصوصية
            </h2>
          </div>

          <div className="divide-y divide-[#D4AF37]/15">
            <ToggleSwitch
              label="إشعارات التطبيق العامة"
              description="استلام إشعارات حالة التفعيل والتحديثات المهمة."
              checked={settings.pushNotificationsEnabled}
              onChange={(val) => onUpdateSetting('pushNotificationsEnabled', val)}
            />

            <ToggleSwitch
              label="تنبيهات مسح الكروت"
              description="تنبيه فوري عند مسح أحد كروتك المفعّلة."
              checked={settings.scanAlertsEnabled}
              onChange={(val) => onUpdateSetting('scanAlertsEnabled', val)}
            />

            <ToggleSwitch
              label="إخفاء الأرقام التسلسلية في القوائم"
              description="إخفاء الرقم التسلسلي للكارت في القائمة الرئيسية وتركه مرئيًا داخل التفاصيل فقط."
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
          استعادة الافتراضي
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
