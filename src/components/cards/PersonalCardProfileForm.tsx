import React, { useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Clock,
  Eye,
  Globe,
  Link2,
  Phone,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react';
import type {
  PersonalCardAdditionalLink,
  PersonalCardDayKey,
  PersonalCardPhoneItem,
  PersonalCardProfile,
  PersonalCardProfileInput,
  PersonalCardPublicVisibility,
  PersonalCardVisibilityKey,
  PersonalCardWorkingHours,
} from '../../types/card.types';
import {
  PERSONAL_CARD_LIMITS,
  PERSONAL_CARD_VISIBILITY_FIELDS,
  PERSONAL_CARD_WEEKDAYS,
  createDefaultWorkingHours,
  hasPersonalCardFieldValue,
  profileInputFromProfile,
  sanitizePublicVisibility,
  validatePersonalCardProfileInput,
} from '../../utils/personalCard';
import { AlertBanner } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { ToggleSwitch } from '../ui/ToggleSwitch';

export interface PersonalFormFeedbackBanner {
  type: 'error' | 'warning';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface PersonalCardProfileFormProps {
  mode: 'activate' | 'edit';
  initialProfile?: PersonalCardProfile | null;
  isSubmitting: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  feedbackBanner?: PersonalFormFeedbackBanner | null;
  onSubmit: (input: PersonalCardProfileInput) => Promise<void> | void;
  onCancel?: () => void;
}

export const PersonalCardProfileForm: React.FC<PersonalCardProfileFormProps> = ({
  mode,
  initialProfile,
  isSubmitting,
  submitLabel,
  cancelLabel,
  feedbackBanner,
  onSubmit,
  onCancel,
}) => {
  const initialValues = useMemo<PersonalCardProfileInput>(() => {
    if (initialProfile) {
      return profileInputFromProfile(initialProfile);
    }
    return {
      honorific: '',
      fullName: '',
      jobTitle: '',
      bio: '',
      profilePhotoUrl: '',
      officeName: '',
      workAddress: '',
      googleMapsUrl: '',
      whatsappUrl: '',
      linkedinUrl: '',
      instagramUrl: '',
      xUrl: '',
      email: '',
      websiteUrl: '',
      phoneNumbers: [],
      additionalLinks: [],
      workingHours: createDefaultWorkingHours(),
      // Default `{}` means all fields remain hidden until explicitly enabled by the owner.
      publicVisibility: {},
    };
  }, [initialProfile]);

  const [honorific, setHonorific] = useState(initialValues.honorific ?? '');
  const [fullName, setFullName] = useState(initialValues.fullName);
  const [jobTitle, setJobTitle] = useState(initialValues.jobTitle ?? '');
  const [bio, setBio] = useState(initialValues.bio ?? '');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(
    initialValues.profilePhotoUrl ?? ''
  );
  const [officeName, setOfficeName] = useState(initialValues.officeName ?? '');
  const [workAddress, setWorkAddress] = useState(initialValues.workAddress ?? '');
  const [googleMapsUrl, setGoogleMapsUrl] = useState(initialValues.googleMapsUrl ?? '');
  const [whatsappUrl, setWhatsappUrl] = useState(initialValues.whatsappUrl ?? '');
  const [linkedinUrl, setLinkedinUrl] = useState(initialValues.linkedinUrl ?? '');
  const [instagramUrl, setInstagramUrl] = useState(initialValues.instagramUrl ?? '');
  const [xUrl, setXUrl] = useState(initialValues.xUrl ?? '');
  const [email, setEmail] = useState(initialValues.email ?? '');
  const [websiteUrl, setWebsiteUrl] = useState(initialValues.websiteUrl ?? '');
  const [phoneNumbers, setPhoneNumbers] = useState<PersonalCardPhoneItem[]>(
    () => initialValues.phoneNumbers
  );
  const [additionalLinks, setAdditionalLinks] = useState<PersonalCardAdditionalLink[]>(
    () => initialValues.additionalLinks
  );
  const [workingHours, setWorkingHours] = useState<PersonalCardWorkingHours>(
    () => initialValues.workingHours
  );
  const [publicVisibility, setPublicVisibility] = useState<PersonalCardPublicVisibility>(
    () => sanitizePublicVisibility(initialValues.publicVisibility)
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const currentDraft: PersonalCardProfileInput = useMemo(
    () => ({
      honorific,
      fullName,
      jobTitle,
      bio,
      profilePhotoUrl,
      officeName,
      workAddress,
      googleMapsUrl,
      whatsappUrl,
      linkedinUrl,
      instagramUrl,
      xUrl,
      email,
      websiteUrl,
      phoneNumbers,
      additionalLinks,
      workingHours,
      publicVisibility,
    }),
    [
      honorific,
      fullName,
      jobTitle,
      bio,
      profilePhotoUrl,
      officeName,
      workAddress,
      googleMapsUrl,
      whatsappUrl,
      linkedinUrl,
      instagramUrl,
      xUrl,
      email,
      websiteUrl,
      phoneNumbers,
      additionalLinks,
      workingHours,
      publicVisibility,
    ]
  );

  const visibleCount = useMemo(() => {
    return PERSONAL_CARD_VISIBILITY_FIELDS.filter(
      (field) =>
        publicVisibility[field.key] === true &&
        hasPersonalCardFieldValue(currentDraft, field.key)
    ).length;
  }, [currentDraft, publicVisibility]);

  const handleToggleVisibility = (key: PersonalCardVisibilityKey, nextValue: boolean) => {
    if (nextValue && !hasPersonalCardFieldValue(currentDraft, key)) {
      return;
    }
    setPublicVisibility((prev) => ({
      ...prev,
      [key]: nextValue,
    }));
  };

  const handleAddPhone = () => {
    if (phoneNumbers.length >= PERSONAL_CARD_LIMITS.maxPhones) return;
    setPhoneNumbers((prev) => [...prev, { number: '', label: '' }]);
  };

  const handleUpdatePhone = (
    index: number,
    patch: Partial<PersonalCardPhoneItem>
  ) => {
    setPhoneNumbers((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const handleRemovePhone = (index: number) => {
    setPhoneNumbers((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddLink = () => {
    if (additionalLinks.length >= PERSONAL_CARD_LIMITS.maxAdditionalLinks) return;
    setAdditionalLinks((prev) => [...prev, { title: '', url: '' }]);
  };

  const handleUpdateLink = (
    index: number,
    patch: Partial<PersonalCardAdditionalLink>
  ) => {
    setAdditionalLinks((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveLink = (index: number) => {
    setAdditionalLinks((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateDayHours = (
    dayKey: PersonalCardDayKey,
    patch: Partial<{ open: string; close: string; closed: boolean }>
  ) => {
    setWorkingHours((prev) => {
      const current = prev[dayKey] ?? { open: '09:00', close: '17:00', closed: true };
      return {
        ...prev,
        [dayKey]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || lockRef.current) return;

    const validated = validatePersonalCardProfileInput(currentDraft);
    if (!validated.ok) {
      setValidationError(validated.message);
      return;
    }

    setValidationError(null);
    lockRef.current = true;
    try {
      await onSubmit(currentDraft);
    } finally {
      lockRef.current = false;
    }
  };

  return (
    <form onSubmit={handleFormSubmit} className="space-y-6" noValidate>
      {feedbackBanner && (
        <AlertBanner
          variant={feedbackBanner.type}
          title={feedbackBanner.title}
          message={feedbackBanner.message}
          action={
            feedbackBanner.actionLabel && feedbackBanner.onAction ? (
              <Button size="md" variant="outline" onClick={feedbackBanner.onAction}>
                {feedbackBanner.actionLabel}
              </Button>
            ) : undefined
          }
        />
      )}

      {validationError && (
        <AlertBanner
          variant="error"
          title="يرجى مراجعة البيانات المدخلة"
          message={validationError}
        />
      )}

      {/* Section 1: Identity */}
      <div className="space-y-4 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center gap-2 border-b border-[#D4AF37]/15 pb-3">
          <UserRound className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#F3D578]">البيانات الأساسية</h3>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput
            id="personal-honorific"
            label="اللقب أو الصفة (اختياري)"
            placeholder="مثال: د. / م. / أ."
            value={honorific}
            onChange={(e) => setHonorific(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.honorific}
            disabled={isSubmitting}
          />
          <div className="sm:col-span-2">
            <TextInput
              id="personal-full-name"
              label="الاسم الكامل *"
              placeholder="مثال: أحمد محمد علي"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={PERSONAL_CARD_LIMITS.fullNameMax}
              required
              disabled={isSubmitting}
            />
          </div>
        </div>

        <TextInput
          id="personal-job-title"
          label="المسمى الوظيفي (اختياري)"
          placeholder="مثال: استشاري جراحة أو مهندس برمجيات"
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
          maxLength={PERSONAL_CARD_LIMITS.jobTitle}
          disabled={isSubmitting}
        />

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="personal-bio"
            className="text-sm font-semibold text-[#E5C76B]"
          >
            نبذة تعريفية (اختياري)
          </label>
          <textarea
            id="personal-bio"
            rows={3}
            maxLength={PERSONAL_CARD_LIMITS.bio}
            placeholder="نبذة مختصرة عنك أو عن خدماتك..."
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            disabled={isSubmitting}
            className="w-full rounded-xl border border-[#D4AF37]/30 bg-[#09090B] px-4 py-2.5 text-sm text-[#F5F0E1] placeholder:text-[#78715E] transition-colors hover:border-[#D4AF37]/55 focus:border-[#D4AF37] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#D4AF37] disabled:opacity-50"
          />
          <span className="text-xs text-[#A69E88] text-left tabular-nums" dir="ltr">
            {bio.length} / {PERSONAL_CARD_LIMITS.bio}
          </span>
        </div>

        <TextInput
          id="personal-photo-url"
          label="رابط الصورة الشخصية (اختياري)"
          type="url"
          dir="ltr"
          placeholder="https://example.com/photo.jpg"
          hint="رفع الصور مباشرة عبر التخزين السحابي (Storage) غير مفعّل بعد في هذا الإصدار؛ يمكنك إدخال رابط صورة مباشر (https://) إن توفر."
          value={profilePhotoUrl}
          onChange={(e) => setProfilePhotoUrl(e.target.value)}
          maxLength={PERSONAL_CARD_LIMITS.url}
          disabled={isSubmitting}
        />
      </div>

      {/* Section 2: Workplace */}
      <div className="space-y-4 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center gap-2 border-b border-[#D4AF37]/15 pb-3">
          <Briefcase className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#F3D578]">جهة العمل والموقع</h3>
        </div>

        <TextInput
          id="personal-office-name"
          label="اسم المكتب أو جهة العمل (اختياري)"
          placeholder="مثال: شركة قريزا للحلول الذكية"
          value={officeName}
          onChange={(e) => setOfficeName(e.target.value)}
          maxLength={PERSONAL_CARD_LIMITS.officeName}
          disabled={isSubmitting}
        />

        <TextInput
          id="personal-work-address"
          label="عنوان العمل (اختياري)"
          placeholder="مثال: شارع التحرير، القاهرة"
          value={workAddress}
          onChange={(e) => setWorkAddress(e.target.value)}
          maxLength={PERSONAL_CARD_LIMITS.workAddress}
          disabled={isSubmitting}
        />

        <TextInput
          id="personal-google-maps-url"
          label="رابط خرائط Google (اختياري)"
          type="url"
          dir="ltr"
          placeholder="https://maps.google.com/..."
          value={googleMapsUrl}
          onChange={(e) => setGoogleMapsUrl(e.target.value)}
          maxLength={PERSONAL_CARD_LIMITS.url}
          disabled={isSubmitting}
        />
      </div>

      {/* Section 3: Phone numbers */}
      <div className="space-y-4 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center justify-between gap-2 border-b border-[#D4AF37]/15 pb-3">
          <div className="flex items-center gap-2">
            <Phone className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#F3D578]">أرقام الهاتف</h3>
          </div>
          <Button
            type="button"
            size="md"
            variant="outline"
            onClick={handleAddPhone}
            disabled={isSubmitting || phoneNumbers.length >= PERSONAL_CARD_LIMITS.maxPhones}
            leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            إضافة رقم
          </Button>
        </div>

        {phoneNumbers.length === 0 ? (
          <p className="text-xs text-[#A69E88]">
            لم تُضف أرقام هاتف بعد. اضغط «إضافة رقم» لإدراج رقم عمل أو جوال مع تسمية اختيارية.
          </p>
        ) : (
          <div className="space-y-3">
            {phoneNumbers.map((item, idx) => (
              <div
                key={idx}
                className="grid gap-3 rounded-xl border border-[#D4AF37]/15 bg-[#121216] p-3 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-6">
                  <TextInput
                    id={`personal-phone-number-${idx}`}
                    label={`رقم الهاتف ${idx + 1}`}
                    dir="ltr"
                    placeholder="+201012345678"
                    value={item.number}
                    onChange={(e) => handleUpdatePhone(idx, { number: e.target.value })}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="sm:col-span-4">
                  <TextInput
                    id={`personal-phone-label-${idx}`}
                    label="التسمية (اختياري)"
                    placeholder="عمل / شخصي / مكتب"
                    value={item.label ?? ''}
                    onChange={(e) => handleUpdatePhone(idx, { label: e.target.value })}
                    maxLength={PERSONAL_CARD_LIMITS.phoneLabel}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    type="button"
                    size="md"
                    variant="ghost"
                    onClick={() => handleRemovePhone(idx)}
                    disabled={isSubmitting}
                    aria-label={`حذف رقم الهاتف ${idx + 1}`}
                    leadingIcon={<Trash2 className="h-4 w-4 text-rose-300" aria-hidden="true" />}
                  >
                    حذف
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Social & web contact */}
      <div className="space-y-4 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center gap-2 border-b border-[#D4AF37]/15 pb-3">
          <Globe className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#F3D578]">وسائل التواصل والمنصات</h3>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            id="personal-email"
            label="البريد الإلكتروني (اختياري)"
            type="email"
            dir="ltr"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.email}
            disabled={isSubmitting}
          />
          <TextInput
            id="personal-whatsapp-url"
            label="رابط WhatsApp (اختياري)"
            type="url"
            dir="ltr"
            placeholder="https://wa.me/201012345678"
            value={whatsappUrl}
            onChange={(e) => setWhatsappUrl(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.url}
            disabled={isSubmitting}
          />
          <TextInput
            id="personal-website-url"
            label="الموقع الإلكتروني (اختياري)"
            type="url"
            dir="ltr"
            placeholder="https://example.com"
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.url}
            disabled={isSubmitting}
          />
          <TextInput
            id="personal-linkedin-url"
            label="حساب LinkedIn (اختياري)"
            type="url"
            dir="ltr"
            placeholder="https://linkedin.com/in/username"
            value={linkedinUrl}
            onChange={(e) => setLinkedinUrl(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.url}
            disabled={isSubmitting}
          />
          <TextInput
            id="personal-instagram-url"
            label="حساب Instagram (اختياري)"
            type="url"
            dir="ltr"
            placeholder="https://instagram.com/username"
            value={instagramUrl}
            onChange={(e) => setInstagramUrl(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.url}
            disabled={isSubmitting}
          />
          <TextInput
            id="personal-x-url"
            label="حساب X (اختياري)"
            type="url"
            dir="ltr"
            placeholder="https://x.com/username"
            value={xUrl}
            onChange={(e) => setXUrl(e.target.value)}
            maxLength={PERSONAL_CARD_LIMITS.url}
            disabled={isSubmitting}
          />
        </div>
      </div>

      {/* Section 5: Additional links */}
      <div className="space-y-4 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center justify-between gap-2 border-b border-[#D4AF37]/15 pb-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#F3D578]">الروابط الإضافية</h3>
          </div>
          <Button
            type="button"
            size="md"
            variant="outline"
            onClick={handleAddLink}
            disabled={
              isSubmitting || additionalLinks.length >= PERSONAL_CARD_LIMITS.maxAdditionalLinks
            }
            leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            إضافة رابط
          </Button>
        </div>

        {additionalLinks.length === 0 ? (
          <p className="text-xs text-[#A69E88]">
            يمكنك إضافة روابط مخصصة مثل معرض الأعمال أو صفحة الحجز أو قناة YouTube.
          </p>
        ) : (
          <div className="space-y-3">
            {additionalLinks.map((link, idx) => (
              <div
                key={idx}
                className="grid gap-3 rounded-xl border border-[#D4AF37]/15 bg-[#121216] p-3 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-4">
                  <TextInput
                    id={`personal-link-title-${idx}`}
                    label={`عنوان الرابط ${idx + 1}`}
                    placeholder="مثال: معرض الأعمال"
                    value={link.title}
                    onChange={(e) => handleUpdateLink(idx, { title: e.target.value })}
                    maxLength={PERSONAL_CARD_LIMITS.linkTitle}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="sm:col-span-6">
                  <TextInput
                    id={`personal-link-url-${idx}`}
                    label="الرابط (URL)"
                    type="url"
                    dir="ltr"
                    placeholder="https://example.com"
                    value={link.url}
                    onChange={(e) => handleUpdateLink(idx, { url: e.target.value })}
                    maxLength={PERSONAL_CARD_LIMITS.url}
                    disabled={isSubmitting}
                  />
                </div>
                <div className="flex justify-end sm:col-span-2">
                  <Button
                    type="button"
                    size="md"
                    variant="ghost"
                    onClick={() => handleRemoveLink(idx)}
                    disabled={isSubmitting}
                    aria-label={`حذف الرابط الإضافي ${idx + 1}`}
                    leadingIcon={<Trash2 className="h-4 w-4 text-rose-300" aria-hidden="true" />}
                  >
                    حذف
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 6: Working hours */}
      <div className="space-y-3 rounded-2xl border border-[#D4AF37]/20 bg-[#09090B]/60 p-4">
        <div className="flex items-center gap-2 border-b border-[#D4AF37]/15 pb-3">
          <Clock className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#F3D578]">ساعات العمل</h3>
        </div>

        <div className="divide-y divide-[#D4AF37]/15">
          {PERSONAL_CARD_WEEKDAYS.map((day) => {
            const entry = workingHours[day.key] ?? {
              open: '09:00',
              close: '17:00',
              closed: true,
            };
            return (
              <div
                key={day.key}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center justify-between gap-4 sm:min-w-[190px]">
                  <span className="text-sm font-semibold text-[#F5F0E1]">
                    {day.labelAr}
                  </span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      handleUpdateDayHours(day.key, { closed: !entry.closed })
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      entry.closed
                        ? 'border-white/15 bg-white/5 text-[#A69E88]'
                        : 'border-emerald-500/40 bg-emerald-950/35 text-emerald-300'
                    }`}
                  >
                    {entry.closed ? 'مغلق' : 'مفتوح'}
                  </button>
                </div>

                {!entry.closed && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A69E88]">
                    <label className="flex items-center gap-1.5">
                      <span>من</span>
                      <input
                        type="time"
                        dir="ltr"
                        aria-label={`وقت بداية العمل يوم ${day.labelAr}`}
                        value={entry.open}
                        onChange={(e) =>
                          handleUpdateDayHours(day.key, { open: e.target.value })
                        }
                        disabled={isSubmitting}
                        className="min-h-[38px] rounded-lg border border-[#D4AF37]/30 bg-[#09090B] px-2.5 text-sm text-[#F5F0E1]"
                      />
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span>إلى</span>
                      <input
                        type="time"
                        dir="ltr"
                        aria-label={`وقت نهاية العمل يوم ${day.labelAr}`}
                        value={entry.close}
                        onChange={(e) =>
                          handleUpdateDayHours(day.key, { close: e.target.value })
                        }
                        disabled={isSubmitting}
                        className="min-h-[38px] rounded-lg border border-[#D4AF37]/30 bg-[#09090B] px-2.5 text-sm text-[#F5F0E1]"
                      />
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 7: Public Visibility Control */}
      <div className="space-y-3 rounded-2xl border border-[#D4AF37]/35 bg-[#121216] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
          <div className="flex items-start gap-2">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" aria-hidden="true" />
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-[#F3D578]">الحقول التي تظهر للزائر</h3>
              <p className="text-xs leading-relaxed text-[#A69E88]">
                جميع الحقول مخفية افتراضيًا عن الزائر حتى تفعّل عرضها يدويًا هنا. لا يمكن إظهار حقل فارغ.
              </p>
            </div>
          </div>
          <span className="rounded-lg border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-2.5 py-1 text-xs font-bold text-[#F3D578] tabular-nums">
            الظاهر حاليًا: {visibleCount}
          </span>
        </div>

        <div className="divide-y divide-[#D4AF37]/15">
          {PERSONAL_CARD_VISIBILITY_FIELDS.map((field) => {
            const hasValue = hasPersonalCardFieldValue(currentDraft, field.key);
            const checked = Boolean(publicVisibility[field.key] === true && hasValue);
            return (
              <ToggleSwitch
                key={field.key}
                label={field.labelAr}
                description={
                  hasValue
                    ? field.descriptionAr
                    : 'أدخل قيمة صالحة لهذا الحقل أولًا لتتمكن من إظهاره للزائر.'
                }
                checked={checked}
                onChange={(nextValue) => handleToggleVisibility(field.key, nextValue)}
                disabled={isSubmitting || (!hasValue && !checked)}
              />
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#D4AF37]/15 pt-4">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {cancelLabel ?? 'إلغاء'}
          </Button>
        )}
        <Button type="submit" isLoading={isSubmitting}>
          {submitLabel ??
            (mode === 'activate'
              ? 'حفظ البيانات وتفعيل الكارت الشخصي'
              : 'حفظ التعديلات وإعدادات الظهور')}
        </Button>
      </div>
    </form>
  );
};
