import React, { useState } from 'react';
import {
  Bell,
  Edit3,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Settings,
  User as UserIcon,
} from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import { TextInput } from '../../components/ui/TextInput';
import { authService } from '../../services/auth/authService';
import type { CardSummaryMetrics } from '../../types/card.types';
import type { AppRoute } from '../../types/navigation.types';
import type { UserProfile } from '../../types/user.types';
import { formatArabicDate } from '../../utils/formatters';
import { normalizePhoneToE164 } from '../../utils/validators';

interface ProfilePageProps {
  user: UserProfile;
  summary: CardSummaryMetrics;
  unreadNotificationsCount: number;
  onNavigate: (route: AppRoute) => void;
  onProfileUpdated: () => Promise<void>;
  onSignOut: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  summary,
  unreadNotificationsCount,
  onNavigate,
  onProfileUpdated,
  onSignOut,
}) => {
  const [editModal, setEditModal] = useState<'name' | 'phone' | null>(null);
  const [nameInput, setNameInput] = useState(user.fullName);
  const [phoneInput, setPhoneInput] = useState(user.phone);
  const [isSaving, setIsSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const openNameEditor = () => {
    setNameInput(user.fullName);
    setModalError(null);
    setFeedback(null);
    setEditModal('name');
  };

  const openPhoneEditor = () => {
    setPhoneInput(user.phone);
    setModalError(null);
    setFeedback(null);
    setEditModal('phone');
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const trimmed = nameInput.trim();
    if (trimmed.length < 3 || trimmed.length > 80) {
      setModalError('يجب أن يتراوح الاسم بين 3 و80 حرفًا.');
      return;
    }

    setIsSaving(true);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await authService.updateDisplayName(trimmed);
      if (res.ok) {
        await onProfileUpdated();
        setEditModal(null);
        setFeedback({
          type: 'success',
          title: 'تم تحديث الاسم',
          message: res.message,
        });
      } else {
        setModalError(res.message);
        setFeedback({
          type: 'error',
          title: 'تعذر تحديث الاسم',
          message: res.message,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const normalized = normalizePhoneToE164(phoneInput);
    if (!normalized) {
      setModalError(
        'يرجى إدخال رقم الجوال بالصيغة الدولية الصحيحة (مثال: +966500000000 أو +201012345678).'
      );
      return;
    }

    setIsSaving(true);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await authService.updatePhoneNumber(normalized);
      if (res.ok) {
        await onProfileUpdated();
        setEditModal(null);
        setFeedback({
          type: 'success',
          title: 'تم تحديث رقم الجوال',
          message: res.message,
        });
      } else {
        setModalError(res.message);
        setFeedback({
          type: 'error',
          title: 'تعذر تحديث رقم الجوال',
          message: res.message,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <AlertBanner
          variant={feedback.type}
          title={feedback.title}
          message={feedback.message}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <SurfaceCard padding="lg" className="space-y-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-4 border-b border-[#D4AF37]/15 pb-5">
            <div className="flex min-w-0 items-center gap-4">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  className="h-14 w-14 shrink-0 rounded-2xl border border-[#D4AF37]/40 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]">
                  <UserIcon className="h-7 w-7" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <h2 className="truncate text-lg font-extrabold text-[#F3D578]">
                  {user.fullName}
                </h2>
                <p className="text-xs text-[#A69E88]">
                  عضو منذ {formatArabicDate(user.createdAt)} ·{' '}
                  {user.accountStatus === 'active' ? 'حساب نشط' : user.accountStatus}
                </p>
              </div>
            </div>

            <Button
              size="md"
              variant="outline"
              onClick={openNameEditor}
              leadingIcon={<Edit3 className="h-4 w-4" aria-hidden="true" />}
            >
              تعديل الاسم
            </Button>
          </div>

          <dl className="divide-y divide-[#D4AF37]/15 text-sm">
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-[#A69E88]">
                <Mail className="h-4 w-4 shrink-0 text-[#D4AF37]/75" aria-hidden="true" />
                <span>البريد الإلكتروني</span>
              </dt>
              <dd className="text-end space-y-1">
                <span className="font-semibold text-[#F5F0E1]" dir="ltr">
                  {user.email}
                </span>
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex items-center gap-2 text-[#A69E88]">
                <Phone className="h-4 w-4 shrink-0 text-[#D4AF37]/75" aria-hidden="true" />
                <span>رقم الجوال</span>
              </dt>
              <dd className="text-end space-y-1">
                <div className="flex items-center justify-end gap-2">
                  <span className="font-mono font-semibold text-[#F5F0E1] tabular-nums" dir="ltr">
                    {user.phone || 'غير محدد'}
                  </span>
                  <button
                    type="button"
                    onClick={openPhoneEditor}
                    className="text-xs font-bold text-[#E5C76B] hover:text-[#F3D578] hover:underline cursor-pointer"
                  >
                    تحديث
                  </button>
                </div>
                {user.phoneSource === 'metadata_temp' && (
                  <span className="block text-xs text-[#F3D578]">
                    عرض مؤقت من بيانات التسجيل — يرجى التحديث لحفظه في ملفك الشخصي
                  </span>
                )}
              </dd>
            </div>

            {user.city && (
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="flex items-center gap-2 text-[#A69E88]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#D4AF37]/75" aria-hidden="true" />
                  <span>المدينة</span>
                </dt>
                <dd className="font-semibold text-[#F5F0E1]">{user.city}</dd>
              </div>
            )}
          </dl>
        </SurfaceCard>

        <div className="space-y-4 lg:col-span-5">
          <SurfaceCard padding="md" className="space-y-4">
            <h3 className="text-base font-bold text-[#F3D578]">ملخص الحساب والكروت</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-[#D4AF37]/20 bg-[#09090B]/80 p-3">
                <p className="text-xs text-[#A69E88]">الكروت المملوكة</p>
                <p className="mt-1 text-xl font-extrabold text-[#F5F0E1] tabular-nums">
                  {summary.total}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3">
                <p className="text-xs text-emerald-300">الكروت النشطة</p>
                <p className="mt-1 text-xl font-extrabold text-emerald-200 tabular-nums">
                  {summary.active}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 pt-2">
              <Button
                variant="outline"
                fullWidth
                onClick={() => onNavigate('notifications')}
                leadingIcon={<Bell className="h-4 w-4" aria-hidden="true" />}
              >
                {unreadNotificationsCount > 0
                  ? `الإشعارات (${unreadNotificationsCount} غير مقروء)`
                  : 'الإشعارات'}
              </Button>
              <Button
                variant="outline"
                fullWidth
                onClick={() => onNavigate('settings')}
                leadingIcon={<Settings className="h-4 w-4" aria-hidden="true" />}
              >
                إعدادات التطبيق وإدارة الحساب
              </Button>
              <Button
                variant="ghost"
                fullWidth
                onClick={onSignOut}
                leadingIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              >
                تسجيل الخروج
              </Button>
            </div>
          </SurfaceCard>
        </div>
      </div>

      {/* Edit Name Modal */}
      <ModalSheet
        isOpen={editModal === 'name'}
        onClose={() => {
          if (!isSaving) {
            setModalError(null);
            setEditModal(null);
          }
        }}
        title="تعديل الاسم الكامل"
      >
        <form onSubmit={handleSaveName} className="space-y-4" noValidate>
          {modalError && (
            <AlertBanner variant="error" title="تعذر تحديث الاسم" message={modalError} />
          )}
          <TextInput
            id="profile-edit-name"
            label="الاسم الكامل"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            disabled={isSaving}
            maxLength={80}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setModalError(null);
                setEditModal(null);
              }}
              disabled={isSaving}
            >
              إلغاء
            </Button>
            <Button type="submit" isLoading={isSaving}>
              حفظ الاسم
            </Button>
          </div>
        </form>
      </ModalSheet>

      {/* Edit Phone Modal (direct save to public.profiles.phone_e164 without OTP) */}
      <ModalSheet
        isOpen={editModal === 'phone'}
        onClose={() => {
          if (!isSaving) {
            setModalError(null);
            setEditModal(null);
          }
        }}
        title="تحديث رقم الجوال"
      >
        <form onSubmit={handleSavePhone} className="space-y-4" noValidate>
          {modalError && (
            <AlertBanner variant="error" title="تعذر تحديث رقم الجوال" message={modalError} />
          )}
          <TextInput
            id="profile-edit-phone"
            label="رقم الجوال"
            dir="ltr"
            placeholder="+201001234567"
            hint="أدخل الرقم بالصيغة الدولية (مثال: +201001234567 أو +966500000000)."
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            disabled={isSaving}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setModalError(null);
                setEditModal(null);
              }}
              disabled={isSaving}
            >
              إلغاء
            </Button>
            <Button type="submit" isLoading={isSaving}>
              حفظ رقم الجوال
            </Button>
          </div>
        </form>
      </ModalSheet>
    </div>
  );
};
