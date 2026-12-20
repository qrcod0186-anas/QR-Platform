import type {
  PersonalCardAdditionalLink,
  PersonalCardDayKey,
  PersonalCardPhoneItem,
  PersonalCardProfile,
  PersonalCardProfileInput,
  PersonalCardProfilePayload,
  PersonalCardPublicVisibility,
  PersonalCardVisibilityKey,
  PersonalCardWorkingDayHours,
  PersonalCardWorkingHours,
} from '../types/card.types';
import type { ServiceResult } from '../types/service.types';
import { isValidEmail, normalizeOptionalContactPhoneToE164 } from './validators';

export const PERSONAL_CARD_WEEKDAYS: ReadonlyArray<{
  key: PersonalCardDayKey;
  labelAr: string;
}> = [
  { key: 'saturday', labelAr: 'السبت' },
  { key: 'sunday', labelAr: 'الأحد' },
  { key: 'monday', labelAr: 'الاثنين' },
  { key: 'tuesday', labelAr: 'الثلاثاء' },
  { key: 'wednesday', labelAr: 'الأربعاء' },
  { key: 'thursday', labelAr: 'الخميس' },
  { key: 'friday', labelAr: 'الجمعة' },
];

export const PERSONAL_CARD_VISIBILITY_FIELDS: ReadonlyArray<{
  key: PersonalCardVisibilityKey;
  labelAr: string;
  descriptionAr: string;
}> = [
  {
    key: 'honorific',
    labelAr: 'اللقب / الصفة',
    descriptionAr: 'إظهار اللقب قبل الاسم الكامل (مثل د.، م.، أ.).',
  },
  {
    key: 'full_name',
    labelAr: 'الاسم الكامل',
    descriptionAr: 'عرض الاسم الكامل في بطاقة التعريف العامة.',
  },
  {
    key: 'job_title',
    labelAr: 'المسمى الوظيفي',
    descriptionAr: 'عرض المسمى الوظيفي أو التخصص.',
  },
  {
    key: 'bio',
    labelAr: 'النبذة التعريفية',
    descriptionAr: 'عرض النبذة المختصرة للزائر.',
  },
  {
    key: 'profile_photo_url',
    labelAr: 'الصورة الشخصية',
    descriptionAr: 'عرض صورة الملف الشخصي للزائر عند توفر رابط صورة صالح.',
  },
  {
    key: 'office_name',
    labelAr: 'اسم المكتب أو جهة العمل',
    descriptionAr: 'عرض اسم الشركة أو العيادة أو المكتب.',
  },
  {
    key: 'work_address',
    labelAr: 'عنوان العمل',
    descriptionAr: 'عرض عنوان مقر العمل للزائر.',
  },
  {
    key: 'google_maps_url',
    labelAr: 'رابط خرائط Google',
    descriptionAr: 'إظهار زر فتح الموقع على خرائط Google.',
  },
  {
    key: 'phone_numbers',
    labelAr: 'أرقام الهاتف',
    descriptionAr: 'عرض أرقام الهاتف المضافة للزائر.',
  },
  {
    key: 'whatsapp_url',
    labelAr: 'رابط WhatsApp',
    descriptionAr: 'إظهار زر التواصل عبر WhatsApp.',
  },
  {
    key: 'linkedin_url',
    labelAr: 'حساب LinkedIn',
    descriptionAr: 'إظهار رابط الملف على LinkedIn.',
  },
  {
    key: 'instagram_url',
    labelAr: 'حساب Instagram',
    descriptionAr: 'إظهار رابط الحساب على Instagram.',
  },
  {
    key: 'x_url',
    labelAr: 'حساب X',
    descriptionAr: 'إظهار رابط الحساب على منصة X.',
  },
  {
    key: 'email',
    labelAr: 'البريد الإلكتروني',
    descriptionAr: 'عرض البريد الإلكتروني للتواصل المهني.',
  },
  {
    key: 'website_url',
    labelAr: 'الموقع الإلكتروني',
    descriptionAr: 'إظهار رابط الموقع الإلكتروني.',
  },
  {
    key: 'additional_links',
    labelAr: 'الروابط الإضافية',
    descriptionAr: 'عرض قائمة الروابط الإضافية المخصصة.',
  },
  {
    key: 'working_hours',
    labelAr: 'ساعات العمل',
    descriptionAr: 'عرض جدول ساعات العمل الأسبوعي.',
  },
];

const ALLOWED_VISIBILITY_KEY_SET = new Set<string>(
  PERSONAL_CARD_VISIBILITY_FIELDS.map((item) => item.key)
);

const ALLOWED_DAY_KEYS: PersonalCardDayKey[] = PERSONAL_CARD_WEEKDAYS.map(
  (item) => item.key
);

const TIME_HH_MM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const PERSONAL_CARD_LIMITS = {
  honorific: 40,
  fullNameMin: 2,
  fullNameMax: 120,
  jobTitle: 120,
  bio: 1000,
  officeName: 120,
  workAddress: 250,
  email: 160,
  url: 500,
  phoneLabel: 40,
  maxPhones: 10,
  linkTitle: 80,
  maxAdditionalLinks: 15,
} as const;

export function createDefaultWorkingHours(): PersonalCardWorkingHours {
  const hours: PersonalCardWorkingHours = {};
  for (const day of PERSONAL_CARD_WEEKDAYS) {
    hours[day.key] = { open: '09:00', close: '17:00', closed: true };
  }
  return hours;
}

export function isValidHttpOrHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidTimeHHMM(raw: string): boolean {
  return TIME_HH_MM_PATTERN.test(raw.trim());
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNullableTrimmedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function hasWorkingHoursConfigured(
  workingHours: PersonalCardWorkingHours | null | undefined
): boolean {
  if (!workingHours) return false;
  return ALLOWED_DAY_KEYS.some((day) => {
    const entry = workingHours[day];
    if (!entry) return false;
    return entry.closed === false && isValidTimeHHMM(entry.open) && isValidTimeHHMM(entry.close);
  });
}

export function hasPersonalCardFieldValue(
  input: Pick<
    PersonalCardProfileInput,
    | 'honorific'
    | 'fullName'
    | 'jobTitle'
    | 'bio'
    | 'profilePhotoUrl'
    | 'officeName'
    | 'workAddress'
    | 'googleMapsUrl'
    | 'whatsappUrl'
    | 'linkedinUrl'
    | 'instagramUrl'
    | 'xUrl'
    | 'email'
    | 'websiteUrl'
    | 'additionalLinks'
    | 'phoneNumbers'
    | 'workingHours'
  >,
  key: PersonalCardVisibilityKey
): boolean {
  switch (key) {
    case 'honorific':
      return Boolean(input.honorific?.trim());
    case 'full_name':
      return Boolean(input.fullName?.trim());
    case 'job_title':
      return Boolean(input.jobTitle?.trim());
    case 'bio':
      return Boolean(input.bio?.trim());
    case 'profile_photo_url':
      return Boolean(input.profilePhotoUrl?.trim());
    case 'office_name':
      return Boolean(input.officeName?.trim());
    case 'work_address':
      return Boolean(input.workAddress?.trim());
    case 'google_maps_url':
      return Boolean(input.googleMapsUrl?.trim());
    case 'whatsapp_url':
      return Boolean(input.whatsappUrl?.trim());
    case 'linkedin_url':
      return Boolean(input.linkedinUrl?.trim());
    case 'instagram_url':
      return Boolean(input.instagramUrl?.trim());
    case 'x_url':
      return Boolean(input.xUrl?.trim());
    case 'email':
      return Boolean(input.email?.trim());
    case 'website_url':
      return Boolean(input.websiteUrl?.trim());
    case 'phone_numbers':
      return input.phoneNumbers.some((item) => item.number.trim().length > 0);
    case 'additional_links':
      return input.additionalLinks.some(
        (item) => item.title.trim().length > 0 && item.url.trim().length > 0
      );
    case 'working_hours':
      return hasWorkingHoursConfigured(input.workingHours);
    default:
      return false;
  }
}

export function sanitizePublicVisibility(
  raw: unknown,
  allowedFieldValues?: Partial<Record<PersonalCardVisibilityKey, boolean>>
): PersonalCardPublicVisibility {
  const record = asPlainRecord(raw);
  if (!record) {
    return {};
  }

  const sanitized: PersonalCardPublicVisibility = {};
  for (const field of PERSONAL_CARD_VISIBILITY_FIELDS) {
    if (record[field.key] === true) {
      if (allowedFieldValues && allowedFieldValues[field.key] === false) {
        sanitized[field.key] = false;
      } else {
        sanitized[field.key] = true;
      }
    } else if (record[field.key] === false) {
      sanitized[field.key] = false;
    }
  }
  return sanitized;
}

export function getVisiblePersonalCardFields(
  profile: PersonalCardProfile | null | undefined
): PersonalCardVisibilityKey[] {
  if (!profile) return [];
  const visibility = profile.publicVisibility ?? {};
  return PERSONAL_CARD_VISIBILITY_FIELDS.map((item) => item.key).filter((key) => {
    if (visibility[key] !== true) return false;
    return hasPersonalCardFieldValue(profileInputFromProfile(profile), key);
  });
}

export function profileInputFromProfile(
  profile: PersonalCardProfile
): PersonalCardProfileInput {
  return {
    honorific: profile.honorific ?? '',
    fullName: profile.fullName,
    jobTitle: profile.jobTitle ?? '',
    bio: profile.bio ?? '',
    profilePhotoUrl: profile.profilePhotoUrl ?? '',
    officeName: profile.officeName ?? '',
    workAddress: profile.workAddress ?? '',
    googleMapsUrl: profile.googleMapsUrl ?? '',
    whatsappUrl: profile.whatsappUrl ?? '',
    linkedinUrl: profile.linkedinUrl ?? '',
    instagramUrl: profile.instagramUrl ?? '',
    xUrl: profile.xUrl ?? '',
    email: profile.email ?? '',
    websiteUrl: profile.websiteUrl ?? '',
    additionalLinks: profile.additionalLinks.map((item) => ({ ...item })),
    phoneNumbers: profile.phoneNumbers.map((item) => ({ ...item })),
    workingHours: normalizeWorkingHoursForForm(profile.workingHours),
    publicVisibility: sanitizePublicVisibility(profile.publicVisibility),
  };
}

export function normalizeWorkingHoursForForm(
  raw: PersonalCardWorkingHours | null | undefined
): PersonalCardWorkingHours {
  const defaults = createDefaultWorkingHours();
  if (!raw) return defaults;
  for (const day of ALLOWED_DAY_KEYS) {
    const item = raw[day];
    if (item && typeof item === 'object') {
      defaults[day] = {
        open: typeof item.open === 'string' && item.open.trim() ? item.open.trim() : '09:00',
        close: typeof item.close === 'string' && item.close.trim() ? item.close.trim() : '17:00',
        closed: item.closed !== false,
      };
    }
  }
  return defaults;
}

export function parsePersonalCardPhoneNumbers(raw: unknown): PersonalCardPhoneItem[] {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const items: PersonalCardPhoneItem[] = [];
  for (const entry of source) {
    const rec = asPlainRecord(entry);
    if (!rec) continue;
    const number = asNullableTrimmedString(rec.number);
    if (!number) continue;
    const label = asNullableTrimmedString(rec.label);
    items.push(label ? { number, label } : { number });
  }
  return items;
}

export function parsePersonalCardAdditionalLinks(
  raw: unknown
): PersonalCardAdditionalLink[] {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const items: PersonalCardAdditionalLink[] = [];
  for (const entry of source) {
    const rec = asPlainRecord(entry);
    if (!rec) continue;
    const title = asNullableTrimmedString(rec.title);
    const url = asNullableTrimmedString(rec.url);
    if (!title || !url || !isValidHttpOrHttpsUrl(url)) continue;
    items.push({ title, url });
  }
  return items;
}

export function parsePersonalCardWorkingHours(
  raw: unknown
): PersonalCardWorkingHours {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return {};
    }
  }
  const rec = asPlainRecord(source);
  if (!rec) return {};
  const result: PersonalCardWorkingHours = {};
  for (const day of ALLOWED_DAY_KEYS) {
    const dayRec = asPlainRecord(rec[day]);
    if (!dayRec) continue;
    const closed = dayRec.closed !== false;
    const open = typeof dayRec.open === 'string' ? dayRec.open.trim() : '';
    const close = typeof dayRec.close === 'string' ? dayRec.close.trim() : '';
    result[day] = { open, close, closed };
  }
  return result;
}

export function parsePersonalCardProfileRow(
  raw: unknown
): PersonalCardProfile | null {
  let candidate = raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!trimmed) return null;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  const row = asPlainRecord(candidate);
  if (!row) return null;

  const id = asNullableTrimmedString(row.id);
  const cardId = asNullableTrimmedString(row.card_id);
  const fullName = asNullableTrimmedString(row.full_name);

  if (!id || !cardId || !fullName) {
    return null;
  }

  let rawVisibility = row.public_visibility;
  if (typeof rawVisibility === 'string') {
    try {
      rawVisibility = JSON.parse(rawVisibility);
    } catch {
      rawVisibility = {};
    }
  }

  return {
    id,
    cardId,
    ownerUserId: asNullableTrimmedString(row.owner_user_id) ?? undefined,
    honorific: asNullableTrimmedString(row.honorific),
    fullName,
    jobTitle: asNullableTrimmedString(row.job_title),
    bio: asNullableTrimmedString(row.bio),
    profilePhotoUrl: asNullableTrimmedString(row.profile_photo_url),
    officeName: asNullableTrimmedString(row.office_name),
    workAddress: asNullableTrimmedString(row.work_address),
    googleMapsUrl: asNullableTrimmedString(row.google_maps_url),
    whatsappUrl: asNullableTrimmedString(row.whatsapp_url),
    linkedinUrl: asNullableTrimmedString(row.linkedin_url),
    instagramUrl: asNullableTrimmedString(row.instagram_url),
    xUrl: asNullableTrimmedString(row.x_url),
    email: asNullableTrimmedString(row.email),
    websiteUrl: asNullableTrimmedString(row.website_url),
    additionalLinks: parsePersonalCardAdditionalLinks(row.additional_links),
    phoneNumbers: parsePersonalCardPhoneNumbers(row.phone_numbers),
    workingHours: parsePersonalCardWorkingHours(row.working_hours),
    publicVisibility: sanitizePublicVisibility(rawVisibility),
    createdAt: asNullableTrimmedString(row.created_at),
    updatedAt: asNullableTrimmedString(row.updated_at),
  };
}

export function validatePersonalCardProfileInput(
  input: PersonalCardProfileInput
): ServiceResult<PersonalCardProfilePayload> {
  const honorific = (input.honorific ?? '').trim();
  const fullName = (input.fullName ?? '').trim();
  const jobTitle = (input.jobTitle ?? '').trim();
  const bio = (input.bio ?? '').trim();
  const profilePhotoUrl = (input.profilePhotoUrl ?? '').trim();
  const officeName = (input.officeName ?? '').trim();
  const workAddress = (input.workAddress ?? '').trim();
  const googleMapsUrl = (input.googleMapsUrl ?? '').trim();
  const whatsappUrl = (input.whatsappUrl ?? '').trim();
  const linkedinUrl = (input.linkedinUrl ?? '').trim();
  const instagramUrl = (input.instagramUrl ?? '').trim();
  const xUrl = (input.xUrl ?? '').trim();
  const email = (input.email ?? '').trim();
  const websiteUrl = (input.websiteUrl ?? '').trim();

  if (fullName.length < PERSONAL_CARD_LIMITS.fullNameMin) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'الاسم الكامل مطلوب (حرفان على الأقل).',
    };
  }
  if (fullName.length > PERSONAL_CARD_LIMITS.fullNameMax) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `الاسم الكامل يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.fullNameMax} حرفًا.`,
    };
  }
  if (honorific.length > PERSONAL_CARD_LIMITS.honorific) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `اللقب أو الصفة يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.honorific} حرفًا.`,
    };
  }
  if (jobTitle.length > PERSONAL_CARD_LIMITS.jobTitle) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `المسمى الوظيفي يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.jobTitle} حرفًا.`,
    };
  }
  if (bio.length > PERSONAL_CARD_LIMITS.bio) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `النبذة التعريفية يجب ألا تتجاوز ${PERSONAL_CARD_LIMITS.bio} حرفًا.`,
    };
  }
  if (officeName.length > PERSONAL_CARD_LIMITS.officeName) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `اسم المكتب أو جهة العمل يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.officeName} حرفًا.`,
    };
  }
  if (workAddress.length > PERSONAL_CARD_LIMITS.workAddress) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `عنوان العمل يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.workAddress} حرفًا.`,
    };
  }

  if (email) {
    if (email.length > PERSONAL_CARD_LIMITS.email || !isValidEmail(email)) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يرجى إدخال بريد إلكتروني صحيح.',
      };
    }
  }

  const urlChecks: Array<{ value: string; labelAr: string }> = [
    { value: profilePhotoUrl, labelAr: 'رابط الصورة الشخصية' },
    { value: googleMapsUrl, labelAr: 'رابط خرائط Google' },
    { value: whatsappUrl, labelAr: 'رابط WhatsApp' },
    { value: linkedinUrl, labelAr: 'رابط LinkedIn' },
    { value: instagramUrl, labelAr: 'رابط Instagram' },
    { value: xUrl, labelAr: 'رابط X' },
    { value: websiteUrl, labelAr: 'رابط الموقع الإلكتروني' },
  ];

  for (const check of urlChecks) {
    if (!check.value) continue;
    if (
      check.value.length > PERSONAL_CARD_LIMITS.url ||
      !isValidHttpOrHttpsUrl(check.value)
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `${check.labelAr} غير صالح. يجب أن يبدأ بـ https:// أو http:// دون مسافات.`,
      };
    }
  }

  // Validate phone numbers array
  if (!Array.isArray(input.phoneNumbers)) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'تنسيق قائمة أرقام الهاتف غير صالح.',
    };
  }
  if (input.phoneNumbers.length > PERSONAL_CARD_LIMITS.maxPhones) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `الحد الأقصى لعدد أرقام الهاتف هو ${PERSONAL_CARD_LIMITS.maxPhones}.`,
    };
  }

  const phoneNumbers: PersonalCardPhoneItem[] = [];
  for (let i = 0; i < input.phoneNumbers.length; i += 1) {
    const rawItem = input.phoneNumbers[i];
    const rawNumber = (rawItem?.number ?? '').trim();
    const rawLabel = (rawItem?.label ?? '').trim();
    if (!rawNumber && !rawLabel) {
      continue;
    }
    if (!rawNumber) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `أدخل رقم الهاتف للصف رقم ${i + 1} أو احذف الصف الفارغ.`,
      };
    }
    const normalizedPhone = normalizeOptionalContactPhoneToE164(
      rawNumber,
      `رقم الهاتف (${i + 1})`
    );
    if (!normalizedPhone.ok || !normalizedPhone.value) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: !normalizedPhone.ok
          ? normalizedPhone.message
          : `رقم الهاتف (${i + 1}) غير صالح.`,
      };
    }
    if (rawLabel.length > PERSONAL_CARD_LIMITS.phoneLabel) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `تسمية رقم الهاتف (${i + 1}) يجب ألا تتجاوز ${PERSONAL_CARD_LIMITS.phoneLabel} حرفًا.`,
      };
    }
    phoneNumbers.push(
      rawLabel
        ? { number: normalizedPhone.value, label: rawLabel }
        : { number: normalizedPhone.value }
    );
  }

  // Validate additional links array
  if (!Array.isArray(input.additionalLinks)) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'تنسيق قائمة الروابط الإضافية غير صالح.',
    };
  }
  if (input.additionalLinks.length > PERSONAL_CARD_LIMITS.maxAdditionalLinks) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `الحد الأقصى للروابط الإضافية هو ${PERSONAL_CARD_LIMITS.maxAdditionalLinks}.`,
    };
  }

  const additionalLinks: PersonalCardAdditionalLink[] = [];
  for (let i = 0; i < input.additionalLinks.length; i += 1) {
    const rawLink = input.additionalLinks[i];
    const title = (rawLink?.title ?? '').trim();
    const url = (rawLink?.url ?? '').trim();
    if (!title && !url) {
      continue;
    }
    if (!title) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `أدخل عنوانًا للرابط الإضافي رقم ${i + 1}.`,
      };
    }
    if (title.length > PERSONAL_CARD_LIMITS.linkTitle) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `عنوان الرابط الإضافي (${i + 1}) يجب ألا يتجاوز ${PERSONAL_CARD_LIMITS.linkTitle} حرفًا.`,
      };
    }
    if (!url || url.length > PERSONAL_CARD_LIMITS.url || !isValidHttpOrHttpsUrl(url)) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: `رابط العنصر الإضافي (${i + 1}) غير صالح. يجب أن يبدأ بـ https:// أو http://.`,
      };
    }
    additionalLinks.push({ title, url });
  }

  // Validate working hours object
  const workingHours: PersonalCardWorkingHours = {};
  const rawHours = asPlainRecord(input.workingHours);
  if (rawHours) {
    for (const dayMeta of PERSONAL_CARD_WEEKDAYS) {
      const entry = asPlainRecord(rawHours[dayMeta.key]);
      if (!entry) continue;
      const closed = entry.closed !== false;
      const open = typeof entry.open === 'string' ? entry.open.trim() : '';
      const close = typeof entry.close === 'string' ? entry.close.trim() : '';
      if (!closed) {
        if (!isValidTimeHHMM(open) || !isValidTimeHHMM(close)) {
          return {
            ok: false,
            errorCode: 'INVALID_INPUT',
            message: `يرجى تحديد وقت بداية ونهاية صحيحين ليوم ${dayMeta.labelAr} (بصيغة HH:MM).`,
          };
        }
        if (open === close) {
          return {
            ok: false,
            errorCode: 'INVALID_INPUT',
            message: `وقت بداية ونهاية العمل ليوم ${dayMeta.labelAr} لا يمكن أن يكونا متطابقين.`,
          };
        }
        workingHours[dayMeta.key] = { open, close, closed: false };
      } else {
        workingHours[dayMeta.key] = {
          open: isValidTimeHHMM(open) ? open : '',
          close: isValidTimeHHMM(close) ? close : '',
          closed: true,
        };
      }
    }
  }

  // Validate and sanitize public_visibility strictly against allowed keys + non-empty values
  const rawVisibility = asPlainRecord(input.publicVisibility) ?? {};
  for (const key of Object.keys(rawVisibility)) {
    if (!ALLOWED_VISIBILITY_KEY_SET.has(key)) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'إعدادات الظهور تحتوي على حقل غير مسموح به.',
      };
    }
  }

  const normalizedForCheck: PersonalCardProfileInput = {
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
    additionalLinks,
    phoneNumbers,
    workingHours,
    publicVisibility: {},
  };

  // Default `{}` keeps all fields hidden; only explicitly true AND populated fields stay true.
  const publicVisibility: PersonalCardPublicVisibility = {};
  for (const field of PERSONAL_CARD_VISIBILITY_FIELDS) {
    if (rawVisibility[field.key] === true) {
      if (hasPersonalCardFieldValue(normalizedForCheck, field.key)) {
        publicVisibility[field.key] = true;
      } else {
        publicVisibility[field.key] = false;
      }
    }
  }

  return {
    ok: true,
    data: {
      honorific: honorific || null,
      full_name: fullName,
      job_title: jobTitle || null,
      bio: bio || null,
      profile_photo_url: profilePhotoUrl || null,
      office_name: officeName || null,
      work_address: workAddress || null,
      google_maps_url: googleMapsUrl || null,
      whatsapp_url: whatsappUrl || null,
      linkedin_url: linkedinUrl || null,
      instagram_url: instagramUrl || null,
      x_url: xUrl || null,
      email: email || null,
      website_url: websiteUrl || null,
      additional_links: additionalLinks,
      phone_numbers: phoneNumbers,
      working_hours: workingHours,
      public_visibility: publicVisibility,
    },
    message: 'بيانات الكارت الشخصي صالحة.',
  };
}
