import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Edit3,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Settings,
  ShieldCheck,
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
  const [editModal, setEditModal] = useState<'name' | 'phone' | 'email' | null>(null);
  const [nameInput, setNameInput] = useState(user.fullName);
  const [phoneInput, setPhoneInput] = useState(user.phone);
  const [phoneOtpStep, setPhoneOtpStep] = useState<{ pendingPhone: string } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [emailInput, setEmailInput] = useState(user.email);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const openNameEditor = () => {
    setNameInput(user.fullName);
    setFeedback(null);
    setEditModal('name');
  };

  const openPhoneEditor = () => {
    setPhoneInput(user.phone);
    setPhoneOtpStep(null);
    setOtpInput('');
    setFeedback(null);
    setEditModal('phone');
  };

  const openEmailEditor = () => {
    setEmailInput(user.email);
    setFeedback(null);
    setEditModal('email');
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authService.updateDisplayName(nameInput);
      if (res.ok) {
        await onProfileUpdated();
        setEditModal(null);
        setFeedback({
          type: 'success',
          title: 'تم تحديث الاسم',
          message: res.message,
        });
      } else {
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

  const handleRequestPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authService.requestPhoneUpdate(phoneInput);
      if (res.ok && res.data) {
        setPhoneOtpStep({ pendingPhone: res.data.pendingPhone });
        setFeedback({
          type: 'info',
          title: 'تم إرسال رمز التحقق',
          message: res.message,
        });
      } else {
        setFeedback({
          type: 'error',
          title: 'تعذر بدء تحديث رقم الجوال',
          message: res.message,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !phoneOtpStep) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authService.verifyPhoneUpdateOtp(
        phoneOtpStep.pendingPhone,
        otpInput
      );
      if (res.ok) {
        await onProfileUpdated();
        setEditModal(null);
        setPhoneOtpStep(null);
        setOtpInput('');
        setFeedback({
          type: 'success',
          title: 'تم توثيق وحفظ رقم الجوال',
          message: res.message,
        });
      } else {
        setFeedback({
          type: 'error',
          title: 'فشل التحقق من الرمز',
          message: res.message,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleRequestEmailUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authService.requestEmailUpdate(emailInput);
      if (res.ok) {
        await onProfileUpdated();
        setEditModal(null);
        setFeedback({
          type: 'info',
          title: 'تأكيد البريد الإلكتروني الجديد مطلوب',
          message: res.message,
        });
      } else {
        setFeedback({
          type: 'error',
          title: 'تعذر طلب تغيير البريد الإلكتروني',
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
                <div className="flex items-center justify-end gap-2">
                  <span className="font-semibold text-[#F5F0E1]" dir="ltr">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={openEmailEditor}
                    className="text-xs font-bold text-[#E5C76B] hover:text-[#F3D578] hover:underline cursor-pointer"
                  >
                    تغيير
                  </button>
                </div>
                {user.pendingEmail && (
                  <span className="block text-xs text-amber-300" dir="ltr">
                    بانتظار تأكيد: {user.pendingEmail}
                  </span>
                )}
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
                {user.pendingPhone && (
                  <span className="block text-xs text-amber-300" dir="ltr">
                    بانتظار توثيق OTP: {user.pendingPhone}
                  </span>
                )}
                {user.phoneSource === 'metadata_temp' && (
                  <span className="block text-xs text-[#F3D578]">
                    عرض مؤقت من بيانات التسجيل — يرجى التحديث والتوثيق عبر OTP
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
          if (!isSaving) setEditModal(null);
        }}
        title="تعديل الاسم الكامل"
      >
        <form onSubmit={handleSaveName} className="space-y-4" noValidate>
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
              onClick={() => setEditModal(null)}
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

      {/* Edit Phone + OTP Verification Modal */}
      <ModalSheet
        isOpen={editModal === 'phone'}
        onClose={() => {
          if (!isSaving) setEditModal(null);
        }}
        title="تحديث رقم الجوال وتوثيقه"
      >
        {!phoneOtpStep ? (
          <form onSubmit={handleRequestPhoneOtp} className="space-y-4" noValidate>
            <AlertBanner
              variant="info"
              title="التحقق عبر رمز OTP مطلوب"
              message="لحماية حسابك، يُرسل رمز تحقق عبر رسالة نصية إلى الرقم الجديد ولا يُعتمد الرقم قبل تأكيد الرمز."
            />
            <TextInput
              id="profile-edit-phone"
              label="رقم الجوال الجديد"
              dir="ltr"
              placeholder="+201001234567"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              disabled={isSaving}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditModal(null)}
                disabled={isSaving}
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                isLoading={isSaving}
                leadingIcon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
              >
                إرسال رمز التحقق
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyPhoneOtp} className="space-y-4" noValidate>
            <AlertBanner
              variant="info"
              title="أدخل رمز التحقق المرسل"
              message={`تم إرسال رمز تحقق إلى ${phoneOtpStep.pendingPhone}. أدخل الرمز لإتمام توثيق الرقم.`}
            />
            <TextInput
              id="profile-phone-otp"
              label="رمز التحقق (OTP)"
              dir="ltr"
              placeholder="123456"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              disabled={isSaving}
            />
            <div className="flex justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPhoneOtpStep(null);
                  setOtpInput('');
                }}
                disabled={isSaving}
              >
                تعديل الرقم
              </Button>
              <Button
                type="submit"
                isLoading={isSaving}
                leadingIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              >
                تأكيد وتحديث الرقم
              </Button>
            </div>
          </form>
        )}
      </ModalSheet>

      {/* Edit Email Modal */}
      <ModalSheet
        isOpen={editModal === 'email'}
        onClose={() => {
          if (!isSaving) setEditModal(null);
        }}
        title="تغيير البريد الإلكتروني"
      >
        <form onSubmit={handleRequestEmailUpdate} className="space-y-4" noValidate>
          <AlertBanner
            variant="info"
            title="يتطلب تأكيد البريد الجديد"
            message="بعد إرسال الطلب ستصلك رسالة تأكيد إلى البريد الإلكتروني الجديد، ولن يتغير البريد الفعلي حتى تضغط رابط التفعيل."
          />
          <TextInput
            id="profile-edit-email"
            type="email"
            label="البريد الإلكتروني الجديد"
            dir="ltr"
            placeholder="name@example.com"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            disabled={isSaving}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditModal(null)}
              disabled={isSaving}
            >
              إلغاء
            </Button>
            <Button type="submit" isLoading={isSaving}>
              إرسال رابط التأكيد
            </Button>
          </div>
        </form>
      </ModalSheet>
    </div>
  );
};
