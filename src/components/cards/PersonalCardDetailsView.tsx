import React from 'react';
import { ExternalLink, EyeOff } from 'lucide-react';
import type { PersonalCardProfile } from '../../types/card.types';
import {
  PERSONAL_CARD_VISIBILITY_FIELDS,
  PERSONAL_CARD_WEEKDAYS,
  getVisiblePersonalCardFields,
  hasPersonalCardFieldValue,
  hasWorkingHoursConfigured,
  profileInputFromProfile,
} from '../../utils/personalCard';
import { AlertBanner } from '../ui/AlertBanner';
import { ToggleSwitch } from '../ui/ToggleSwitch';

interface PersonalCardDetailsViewProps {
  profile: PersonalCardProfile;
}

export const PersonalCardDetailsView: React.FC<PersonalCardDetailsViewProps> = ({
  profile,
}) => {
  const configuredHours = hasWorkingHoursConfigured(profile.workingHours);

  const linkRows: Array<{ label: string; url: string | null }> = [
    { label: 'رابط خرائط Google', url: profile.googleMapsUrl },
    { label: 'رابط WhatsApp', url: profile.whatsappUrl },
    { label: 'الموقع الإلكتروني', url: profile.websiteUrl },
    { label: 'حساب LinkedIn', url: profile.linkedinUrl },
    { label: 'حساب Instagram', url: profile.instagramUrl },
    { label: 'حساب X', url: profile.xUrl },
  ].filter((item) => Boolean(item.url));

  return (
    <div className="space-y-4">
      <dl className="divide-y divide-[#D4AF37]/15 text-sm">
        {profile.honorific && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">اللقب / الصفة</dt>
            <dd className="font-semibold text-[#F5F0E1]">{profile.honorific}</dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 py-3">
          <dt className="text-[#A69E88]">الاسم الكامل</dt>
          <dd className="font-semibold text-[#F5F0E1]">{profile.fullName}</dd>
        </div>
        {profile.jobTitle && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">المسمى الوظيفي</dt>
            <dd className="font-semibold text-[#F5F0E1]">{profile.jobTitle}</dd>
          </div>
        )}
        {profile.bio && (
          <div className="space-y-1 py-3">
            <dt className="text-[#A69E88]">النبذة التعريفية</dt>
            <dd className="whitespace-pre-line text-sm leading-relaxed text-[#F5F0E1]">
              {profile.bio}
            </dd>
          </div>
        )}
        {profile.profilePhotoUrl && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">رابط الصورة الشخصية</dt>
            <dd className="min-w-0 truncate text-left" dir="ltr">
              <a
                href={profile.profilePhotoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5C76B] hover:underline"
              >
                <span className="truncate max-w-[200px]">{profile.profilePhotoUrl}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            </dd>
          </div>
        )}
        {profile.officeName && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">المكتب / جهة العمل</dt>
            <dd className="font-semibold text-[#F5F0E1]">{profile.officeName}</dd>
          </div>
        )}
        {profile.workAddress && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">عنوان العمل</dt>
            <dd className="font-semibold text-[#F5F0E1] text-end">{profile.workAddress}</dd>
          </div>
        )}
        {profile.email && (
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[#A69E88]">البريد الإلكتروني</dt>
            <dd className="font-mono font-semibold text-[#F5F0E1]" dir="ltr">
              {profile.email}
            </dd>
          </div>
        )}
        {profile.phoneNumbers.length > 0 && (
          <div className="space-y-2 py-3">
            <dt className="text-[#A69E88]">أرقام الهاتف</dt>
            <dd className="space-y-1.5">
              {profile.phoneNumbers.map((phone, idx) => (
                <div
                  key={`${phone.number}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#D4AF37]/15 bg-[#09090B]/70 px-3 py-2"
                >
                  <span className="text-xs text-[#C8C0AA]">
                    {phone.label || `رقم ${idx + 1}`}
                  </span>
                  <span
                    className="font-mono text-sm font-semibold text-[#F5F0E1] tabular-nums"
                    dir="ltr"
                  >
                    {phone.number}
                  </span>
                </div>
              ))}
            </dd>
          </div>
        )}
        {linkRows.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-4 py-3">
            <dt className="shrink-0 text-[#A69E88]">{item.label}</dt>
            <dd className="min-w-0 truncate" dir="ltr">
              <a
                href={item.url!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#E5C76B] hover:underline"
              >
                <span className="truncate max-w-[210px]">{item.url}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            </dd>
          </div>
        ))}
        {profile.additionalLinks.length > 0 && (
          <div className="space-y-2 py-3">
            <dt className="text-[#A69E88]">الروابط الإضافية</dt>
            <dd className="space-y-1.5">
              {profile.additionalLinks.map((link, idx) => (
                <div
                  key={`${link.url}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#D4AF37]/15 bg-[#09090B]/70 px-3 py-2"
                >
                  <span className="text-xs font-semibold text-[#F5F0E1]">
                    {link.title}
                  </span>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="inline-flex items-center gap-1 text-xs text-[#E5C76B] hover:underline"
                  >
                    <span className="truncate max-w-[160px]">{link.url}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>
              ))}
            </dd>
          </div>
        )}
        {configuredHours && (
          <div className="space-y-2 py-3">
            <dt className="text-[#A69E88]">ساعات العمل</dt>
            <dd className="grid gap-1.5 sm:grid-cols-2">
              {PERSONAL_CARD_WEEKDAYS.map((day) => {
                const entry = profile.workingHours[day.key];
                if (!entry) return null;
                return (
                  <div
                    key={day.key}
                    className="flex items-center justify-between rounded-lg border border-[#D4AF37]/15 bg-[#09090B]/70 px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-[#F5F0E1]">{day.labelAr}</span>
                    {entry.closed ? (
                      <span className="text-[#A69E88]">مغلق</span>
                    ) : (
                      <span className="font-mono text-emerald-300 tabular-nums" dir="ltr">
                        {entry.open} – {entry.close}
                      </span>
                    )}
                  </div>
                );
              })}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
};

interface PersonalCardVisibilityListProps {
  profile: PersonalCardProfile;
}

export const PersonalCardVisibilityList: React.FC<PersonalCardVisibilityListProps> = ({
  profile,
}) => {
  const inputShape = profileInputFromProfile(profile);
  const visibleKeys = getVisiblePersonalCardFields(profile);

  return (
    <div className="space-y-3">
      {visibleKeys.length === 0 ? (
        <AlertBanner
          variant="info"
          title="جميع الحقول مخفية عن الزائر حاليًا"
          message="عند مسح الكارت الشخصي لن يظهر أي حقل للزائر حتى تفعّل عرض الحقول المطلوبة من نافذة التعديل."
        />
      ) : (
        <p className="text-xs text-[#A69E88]">
          عدد الحقول الظاهرة للزائر حاليًا:{' '}
          <strong className="text-[#F3D578] tabular-nums">{visibleKeys.length}</strong>.
          لتغيير أي خيار استخدم زر «تعديل بيانات الكارت».
        </p>
      )}

      <div className="divide-y divide-[#D4AF37]/15">
        {PERSONAL_CARD_VISIBILITY_FIELDS.map((field) => {
          const hasValue = hasPersonalCardFieldValue(inputShape, field.key);
          const isVisible = Boolean(
            profile.publicVisibility[field.key] === true && hasValue
          );
          return (
            <div key={field.key} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <ToggleSwitch
                  label={field.labelAr}
                  description={
                    !hasValue
                      ? 'لا توجد بيانات محفوظة لهذا الحقل.'
                      : isVisible
                        ? 'ظاهر للزائر عند مسح الكارت.'
                        : 'مخفي عن الزائر.'
                  }
                  checked={isVisible}
                  onChange={() => {}}
                  disabled
                />
              </div>
              {!isVisible && (
                <EyeOff className="h-4 w-4 shrink-0 text-[#78715E]" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
