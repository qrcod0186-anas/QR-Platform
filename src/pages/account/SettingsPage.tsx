import React from 'react';
import { Bell, Lock, Monitor, Moon, RotateCcw, Smartphone, Sun } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { CAPACITOR_PREP_CONFIG } from '../../config/capacitor.config';
import type { AppSettings, ThemePreference } from '../../types/ui.types';
import { cn } from '../../utils/cn';

interface SettingsPageProps {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  onResetSettings: () => void;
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
  settings,
  onUpdateSetting,
  onResetSettings,
}) => {
  return (
    <div className="space-y-6">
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
              description="استلام إشعارات حالة التفعيل والتحديثات المهمة (جاهز لربط Capacitor)."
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
              جاهزية التغليف لتطبيق Android (Capacitor)
            </h3>
            <p className="text-xs leading-relaxed text-[#A69E88]">
              معرّف الحزمة المعدّ مسبقًا:{' '}
              <code className="font-mono text-[#E5C76B]" dir="ltr">
                {CAPACITOR_PREP_CONFIG.appId}
              </code>{' '}
              · مهيأ لربط الكاميرا والإشعارات الأصلية في مرحلة التغليف.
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

      <div className="flex items-center gap-2 text-xs text-[#A69E88]">
        <Bell className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" aria-hidden="true" />
        <span>QR Cod — إعدادات التطبيق والخصوصية</span>
      </div>
    </div>
  );
};
