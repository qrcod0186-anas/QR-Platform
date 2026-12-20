import type {
  BlockCarVisitorInput,
  CardNotificationPreferences,
  CardNotificationPreferencesInput,
  CardReservation,
  CardStatus,
  CarAlertTypeCatalogItem,
  CarAlertVisitorDisplayCode,
  CarAlertVisitorSummary,
  CarCardVisitorBlock,
  CarVehicleProfileInput,
  CarVisitorAlert,
  CarVisitorReportCategory,
  LiftCarVisitorBlockResult,
  PersonalCardProfile,
  PersonalCardProfileInput,
  QrCard,
  SubmitCarVisitorReportInput,
  ValidatedCarVehicleProfileV2Input,
  VehicleProfile,
} from '../../types/card.types';
import type { DatabaseServicePort, ServiceErrorCode, ServiceResult } from '../../types/service.types';
import {
  parsePersonalCardProfileRow,
  validatePersonalCardProfileInput,
} from '../../utils/personalCard';
import {
  extractQrToken,
  isValidE164Phone,
  normalizeOptionalContactPhoneToE164,
} from '../../utils/validators';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

interface RpcVehicleProfileRow {
  owner_display_name?: unknown;
  vehicle_label?: unknown;
  vehicle_color?: unknown;
  plate_hint?: unknown;
  contact_phone_e164?: unknown;
  whatsapp_phone_e164?: unknown;
  show_owner_name?: unknown;
  show_vehicle_label?: unknown;
  show_vehicle_color?: unknown;
  show_plate_hint?: unknown;
  show_phone?: unknown;
  show_whatsapp?: unknown;
  enabled_alert_type_keys?: unknown;
}

interface RpcMyCardRow {
  card_id?: unknown;
  id?: unknown;
  serial_number?: unknown;
  status?: unknown;
  pause_reason?: unknown;
  paused_by_user?: unknown;
  is_admin_suspended?: unknown;
  produced_at?: unknown;
  activated_at?: unknown;
  service_id?: unknown;
  service_code?: unknown;
  service_name_ar?: unknown;
  service_name_en?: unknown;
  vehicle_profile?: unknown;
  personal_profile?: unknown;
  notification_preferences?: unknown;
  preferences?: unknown;
  notify_on_visitor_alert?: unknown;
  notify_on_qr_scan?: unknown;
  owner_user_id?: unknown;
  preferences_created_at?: unknown;
  preferences_updated_at?: unknown;
}

export const PERSONAL_CARD_PROFILE_COLUMNS =
  'id, card_id, owner_user_id, honorific, full_name, job_title, bio, profile_photo_url, office_name, work_address, google_maps_url, whatsapp_url, linkedin_url, instagram_url, x_url, email, website_url, additional_links, phone_numbers, working_hours, public_visibility, created_at, updated_at';

const CARD_NOTIFICATION_PREF_COLUMNS =
  'id, card_id, owner_user_id, notify_on_visitor_alert, notify_on_qr_scan, created_at, updated_at';

export function createDefaultCardNotificationPreferences(
  cardId: string,
  ownerUserId?: string
): CardNotificationPreferences {
  return {
    cardId,
    ownerUserId,
    notifyOnVisitorAlert: true,
    notifyOnQrScan: false,
    hasSavedRecord: false,
    createdAt: null,
    updatedAt: null,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function isNetworkErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch')
  );
}

function isMissingRpcError(codeRaw: string | undefined, messageRaw: string | undefined): boolean {
  const code = (codeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    message.includes('could not find the function') ||
    (message.includes('function') && message.includes('does not exist'))
  );
}

function asCleanStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string') {
      const cleaned = item.trim();
      if (cleaned.length > 0) {
        unique.add(cleaned);
      }
    }
  }
  return Array.from(unique);
}

function asSortOrder(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

export function parseVehicleProfile(raw: unknown): VehicleProfile | null {
  if (raw === null || raw === undefined) {
    return null;
  }

  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  if (!isPlainRecord(candidate)) {
    return null;
  }

  const row = candidate as RpcVehicleProfileRow;
  const rawContactPhone = asNullableString(row.contact_phone_e164);
  const rawWhatsappPhone = asNullableString(row.whatsapp_phone_e164);
  const contactPhoneE164 =
    rawContactPhone && isValidE164Phone(rawContactPhone) ? rawContactPhone : null;
  const whatsappPhoneE164 =
    rawWhatsappPhone && isValidE164Phone(rawWhatsappPhone) ? rawWhatsappPhone : null;

  return {
    ownerDisplayName: asNullableString(row.owner_display_name),
    vehicleLabel: asNullableString(row.vehicle_label),
    vehicleColor: asNullableString(row.vehicle_color),
    plateHint: asNullableString(row.plate_hint),
    contactPhoneE164,
    whatsappPhoneE164,
    showOwnerName: asBoolean(row.show_owner_name, false),
    showVehicleLabel: asBoolean(row.show_vehicle_label, false),
    showVehicleColor: asBoolean(row.show_vehicle_color, false),
    showPlateHint: asBoolean(row.show_plate_hint, false),
    showPhone: asBoolean(row.show_phone, false),
    showWhatsapp: asBoolean(row.show_whatsapp, false),
    enabledAlertTypeKeys: asCleanStringArray(row.enabled_alert_type_keys),
  };
}

function parseNotificationPreferencesFromRpcRow(
  row: Record<string, unknown>,
  cardId: string
): CardNotificationPreferences | undefined {
  const nested = isPlainRecord(row.notification_preferences)
    ? row.notification_preferences
    : isPlainRecord(row.preferences)
      ? row.preferences
      : null;

  const hasVisitorBool =
    typeof row.notify_on_visitor_alert === 'boolean' ||
    (nested !== null && typeof nested.notify_on_visitor_alert === 'boolean');
  const hasScanBool =
    typeof row.notify_on_qr_scan === 'boolean' ||
    (nested !== null && typeof nested.notify_on_qr_scan === 'boolean');

  if (!hasVisitorBool && !hasScanBool) {
    return undefined;
  }

  const notifyOnVisitorAlert =
    nested && typeof nested.notify_on_visitor_alert === 'boolean'
      ? nested.notify_on_visitor_alert
      : asBoolean(row.notify_on_visitor_alert, true);
  const notifyOnQrScan =
    nested && typeof nested.notify_on_qr_scan === 'boolean'
      ? nested.notify_on_qr_scan
      : asBoolean(row.notify_on_qr_scan, false);

  return {
    cardId,
    ownerUserId:
      asNullableString(nested?.owner_user_id) ??
      asNullableString(row.owner_user_id) ??
      undefined,
    notifyOnVisitorAlert,
    notifyOnQrScan,
    hasSavedRecord: true,
    createdAt: asNullableString(nested?.created_at ?? row.preferences_created_at),
    updatedAt: asNullableString(nested?.updated_at ?? row.preferences_updated_at),
  };
}

export function normalizeCardNotificationPreferenceRow(
  raw: unknown
): CardNotificationPreferences | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const cardId = asNonEmptyString(raw.card_id);
  const ownerUserId = asNonEmptyString(raw.owner_user_id);
  if (!cardId || !ownerUserId) {
    return null;
  }

  return {
    cardId,
    ownerUserId,
    notifyOnVisitorAlert: asBoolean(raw.notify_on_visitor_alert, true),
    notifyOnQrScan: asBoolean(raw.notify_on_qr_scan, false),
    hasSavedRecord: true,
    createdAt: asNullableString(raw.created_at),
    updatedAt: asNullableString(raw.updated_at),
  };
}

export function mapRpcRowToQrCard(raw: unknown): QrCard | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const row = raw as RpcMyCardRow;
  const cardId = asNonEmptyString(row.card_id) ?? asNonEmptyString(row.id);
  const serialNumber = asNonEmptyString(row.serial_number);
  const rawStatus = asNonEmptyString(row.status);
  const serviceCode = asNonEmptyString(row.service_code);
  const serviceId = asNonEmptyString(row.service_id);

  if (!cardId || !serialNumber || !rawStatus || !serviceCode || !serviceId) {
    return null;
  }

  const serviceNameAr = asNullableString(row.service_name_ar) ?? undefined;
  const serviceNameEn = asNullableString(row.service_name_en) ?? undefined;
  const producedAt = asNullableString(row.produced_at);
  const activatedAt = asNullableString(row.activated_at);
  const vehicleProfile = parseVehicleProfile(row.vehicle_profile);
  const personalProfile = parsePersonalCardProfileRow(row.personal_profile);
  const rpcNotificationPrefs = parseNotificationPreferencesFromRpcRow(
    row as Record<string, unknown>,
    cardId
  );
  const effectivePrefs =
    rpcNotificationPrefs ?? createDefaultCardNotificationPreferences(cardId);

  const pauseReasonRaw = asNullableString(row.pause_reason);
  const pauseReason: 'user' | 'admin' | null =
    pauseReasonRaw === 'user' || pauseReasonRaw === 'admin' ? pauseReasonRaw : null;
  const pausedByUser = asBoolean(
    row.paused_by_user,
    rawStatus === 'user_paused' || pauseReason === 'user'
  );
  const isAdminSuspended = asBoolean(
    row.is_admin_suspended,
    rawStatus === 'admin_suspended' || pauseReason === 'admin'
  );

  const normalizedType =
    serviceCode === 'car'
      ? 'vehicle'
      : serviceCode === 'personal'
        ? 'personal_card'
        : serviceCode;
  const cardTitle =
    vehicleProfile?.vehicleLabel ??
    personalProfile?.fullName ??
    serviceNameAr ??
    serviceNameEn ??
    `كارت ${serialNumber}`;

  const createdAt = activatedAt ?? producedAt ?? new Date(0).toISOString();

  return {
    id: cardId,
    serialNumber,
    type: normalizedType,
    title: cardTitle,
    status: rawStatus as CardStatus,
    pauseReason,
    pausedByUser,
    isAdminSuspended,
    createdAt,
    producedAt,
    activatedAt,
    serviceId,
    serviceCode,
    serviceNameAr,
    serviceNameEn,
    vehicleProfile,
    personalProfile,
    notificationPreferences: effectivePrefs,
    serviceSchemaStatus:
      vehicleProfile || personalProfile ? 'configured' : 'pending_schema',
    settings: {
      publicPageEnabled: rawStatus === 'active',
      requireScannerConfirmation: false,
      notifyOnScan: effectivePrefs.notifyOnQrScan,
      notifyOnVisitorAlert: effectivePrefs.notifyOnVisitorAlert,
      preferencesSyncedFromDb: effectivePrefs.hasSavedRecord,
    },
  };
}

function mapRpcError(
  errorCodeRaw: string | undefined,
  messageRaw: string | undefined,
  contextLabel: string
): { errorCode: ServiceErrorCode; message: string } {
  const code = (errorCodeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: `تعذر الاتصال بالخادم أثناء ${contextLabel}. تحقق من اتصال الإنترنت وحاول مرة أخرى.`,
    };
  }

  if (isMissingRpcError(errorCodeRaw, messageRaw)) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message:
        'الدالة الخلفية لهذه العملية غير موجودة بعد في قاعدة بيانات DEV (PGRST202). يرجى تطبيق ملف SQL Migration (202612170001_card_activation_reservation_and_lifecycle.sql) على مشروع Supabase DEV أولًا.',
    };
  }

  if (
    message.includes('not authenticated') ||
    message.includes('unauthenticated') ||
    message.includes('jwt') ||
    message.includes('invalid claim') ||
    code === 'PGRST301' ||
    code === '401'
  ) {
    return {
      errorCode: 'UNAUTHENTICATED',
      message: 'يجب تسجيل الدخول بحساب صالح أولًا قبل إتمام هذه العملية.',
    };
  }

  if (
    message.includes('account_inactive') ||
    message.includes('account inactive') ||
    message.includes('account is not active') ||
    message.includes('user is inactive') ||
    message.includes('suspended account') ||
    message.includes('profile not active')
  ) {
    return {
      errorCode: 'ACCOUNT_INACTIVE',
      message: 'حسابك غير نشط حاليًا. لا يمكن تنفيذ هذه العملية إلا من حساب نشط.',
    };
  }

  if (
    message.includes('admin_suspended') ||
    message.includes('admin suspended') ||
    message.includes('suspended by admin') ||
    message.includes('cannot resume admin')
  ) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'هذا الكارت موقوف إداريًا ولا يمكن إعادة تنشيطه من تطبيق المستخدم.',
    };
  }

  if (
    message.includes('reservation_expired') ||
    message.includes('reservation expired') ||
    message.includes('expired')
  ) {
    return {
      errorCode: 'RESERVATION_EXPIRED',
      message: 'انتهت مهلة حجز التفعيل المؤقت لهذا الكارت. يرجى إعادة مسح رمز QR للبدء من جديد.',
    };
  }

  if (
    message.includes('reservation_conflict') ||
    message.includes('reserved by another') ||
    message.includes('reserved_by_another') ||
    message.includes('currently reserved') ||
    message.includes('pending_activation')
  ) {
    return {
      errorCode: 'RESERVATION_CONFLICT',
      message: 'هذا الكارت محجوز حاليًا لتفعيل آخر قيد الإتمام. يرجى المحاولة لاحقًا أو التأكد من الكارت.',
    };
  }

  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('insufficient_privilege') ||
    message.includes('row-level security') ||
    message.includes('not owner') ||
    message.includes('ownership')
  ) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'رفض الخادم تنفيذ العملية بسبب صلاحيات الحساب أو عدم تحقق ملكية الكارت.',
    };
  }

  if (
    message.includes('already activated') ||
    message.includes('already_activated') ||
    message.includes('already active') ||
    message.includes('already claimed') ||
    message.includes('already owned') ||
    message.includes('not available') ||
    message.includes('unavailable') ||
    message.includes('cannot be activated') ||
    message.includes('revoked') ||
    message.includes('transferred') ||
    message.includes('relinquished') ||
    message.includes('gifted') ||
    code === '23505'
  ) {
    return {
      errorCode: 'CARD_UNAVAILABLE',
      message: 'هذا الكارت غير متاح للتفعيل أو تم تفعيله أو نقله مسبقًا.',
    };
  }

  if (
    message.includes('invalid qr') ||
    message.includes('invalid token') ||
    message.includes('invalid_qr') ||
    message.includes('qr_not_found') ||
    message.includes('card not found') ||
    message.includes('not found') ||
    message.includes('p_qr_token') ||
    code === '22P02'
  ) {
    return {
      errorCode: 'INVALID_QR_TOKEN',
      message: 'رمز QR غير صالح أو غير مسجل في النظام.',
    };
  }

  if (
    message.includes('alert_type') ||
    message.includes('alert type') ||
    message.includes('inactive alert') ||
    message.includes('unknown alert') ||
    message.includes('enabled_alert_type_keys')
  ) {
    return {
      errorCode: 'INVALID_INPUT',
      message:
        'أحد أنواع التنبيهات المختارة غير نشط أو غير مسموح به. يرجى تحديث قائمة التنبيهات والمحاولة مجددًا.',
    };
  }

  if (
    message.includes('owner_display_name') ||
    message.includes('contact_phone') ||
    message.includes('whatsapp_phone') ||
    message.includes('show_phone') ||
    message.includes('show_whatsapp') ||
    message.includes('e164') ||
    message.includes('e.164') ||
    message.includes('vehicle_label') ||
    message.includes('invalid_input') ||
    message.includes('required')
  ) {
    return {
      errorCode: 'INVALID_INPUT',
      message:
        'بيانات المركبة أو التواصل المدخلة غير مكتملة أو غير صالحة. يرجى مراجعة الحقول والمحاولة مجددًا.',
    };
  }

  return {
    errorCode: 'RPC_ERROR',
    message: `تعذر إتمام ${contextLabel} عبر الخادم حاليًا. يرجى المحاولة مرة أخرى.`,
  };
}

export interface DatabaseRpcClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  rpc: (
    fn: string,
    params?: Record<string, unknown>
  ) => PromiseLike<{
    data: unknown;
    error: { code?: string; message?: string } | null;
  }>;
}

export function validateCarVehicleProfileInput(
  input: CarVehicleProfileInput
): ServiceResult<CarVehicleProfileInput> {
  const vehicleLabel = input.vehicleLabel.trim();
  const vehicleColor = input.vehicleColor.trim();
  const plateHint = input.plateHint.trim();

  if (vehicleLabel.length < 2) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم أو وصف المركبة مطلوب (حرفان على الأقل).',
    };
  }
  if (vehicleLabel.length > 80) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم أو وصف المركبة يجب ألا يتجاوز 80 حرفًا.',
    };
  }
  if (vehicleColor.length > 40) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'لون المركبة يجب ألا يتجاوز 40 حرفًا.',
    };
  }
  if (plateHint.length > 24) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'تلميح اللوحة يجب ألا يتجاوز 24 حرفًا.',
    };
  }

  return {
    ok: true,
    data: {
      vehicleLabel,
      vehicleColor,
      plateHint,
      showOwnerName: Boolean(input.showOwnerName),
      showVehicleLabel: Boolean(input.showVehicleLabel),
      showVehicleColor: Boolean(input.showVehicleColor),
      showPlateHint: Boolean(input.showPlateHint),
      showPhone: Boolean(input.showPhone),
    },
    message: 'بيانات المركبة صالحة.',
  };
}

export function validateEnabledCarAlertTypeKeys(
  rawKeys: string[] | undefined,
  allowedAlertTypeKeys?: string[]
): ServiceResult<string[]> {
  const uniqueKeys = asCleanStringArray(rawKeys ?? []);

  if (allowedAlertTypeKeys !== undefined) {
    const allowedSet = new Set(asCleanStringArray(allowedAlertTypeKeys));
    const disallowed = uniqueKeys.filter((key) => !allowedSet.has(key));
    if (disallowed.length > 0) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message:
          'تم اختيار نوع تنبيه غير نشط أو غير متوفر حاليًا. يرجى تحديث قائمة التنبيهات والمحاولة مرة أخرى.',
      };
    }
  }

  return {
    ok: true,
    data: uniqueKeys,
    message: 'مفاتيح التنبيهات صالحة.',
  };
}

export function validateCarVehicleProfileV2Input(
  input: CarVehicleProfileInput,
  allowedAlertTypeKeys?: string[]
): ServiceResult<ValidatedCarVehicleProfileV2Input> {
  const ownerDisplayName = (input.ownerDisplayName ?? '').trim();
  const vehicleLabel = input.vehicleLabel.trim();
  const vehicleColor = input.vehicleColor.trim();
  const plateHint = input.plateHint.trim();

  if (ownerDisplayName.length < 2) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم المالك للعرض مطلوب (حرفان على الأقل).',
    };
  }
  if (ownerDisplayName.length > 100) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم المالك للعرض يجب ألا يتجاوز 100 حرف.',
    };
  }

  if (vehicleLabel.length < 2) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم أو وصف المركبة مطلوب (حرفان على الأقل).',
    };
  }
  if (vehicleLabel.length > 120) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'اسم أو وصف المركبة يجب ألا يتجاوز 120 حرفًا.',
    };
  }

  if (vehicleColor.length > 40) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'لون المركبة يجب ألا يتجاوز 40 حرفًا.',
    };
  }
  if (plateHint.length > 24) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'تلميح اللوحة يجب ألا يتجاوز 24 حرفًا.',
    };
  }

  const phoneInput =
    input.contactPhone !== undefined ? input.contactPhone : input.contactPhoneE164 ?? '';
  const phoneNormalized = normalizeOptionalContactPhoneToE164(phoneInput, 'رقم الهاتف');
  if (!phoneNormalized.ok) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: phoneNormalized.message,
    };
  }

  const whatsappInput =
    input.whatsappPhone !== undefined ? input.whatsappPhone : input.whatsappPhoneE164 ?? '';
  const whatsappNormalized = normalizeOptionalContactPhoneToE164(
    whatsappInput,
    'رقم WhatsApp'
  );
  if (!whatsappNormalized.ok) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: whatsappNormalized.message,
    };
  }

  const showPhone = Boolean(input.showPhone);
  const showWhatsapp = Boolean(input.showWhatsapp);

  if (showPhone && !phoneNormalized.value) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'لا يمكن تفعيل إظهار زر الاتصال دون إدخال رقم هاتف صالح.',
    };
  }

  if (showWhatsapp && !whatsappNormalized.value) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'لا يمكن تفعيل إظهار زر WhatsApp دون إدخال رقم WhatsApp صالح.',
    };
  }

  const alertKeysValidated = validateEnabledCarAlertTypeKeys(
    input.enabledAlertTypeKeys,
    allowedAlertTypeKeys
  );
  if (!alertKeysValidated.ok || !alertKeysValidated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: alertKeysValidated.message,
    };
  }

  return {
    ok: true,
    data: {
      ownerDisplayName,
      vehicleLabel,
      vehicleColor,
      plateHint,
      contactPhoneE164: phoneNormalized.value,
      whatsappPhoneE164: whatsappNormalized.value,
      showOwnerName: Boolean(input.showOwnerName),
      showVehicleLabel: Boolean(input.showVehicleLabel),
      showVehicleColor: Boolean(input.showVehicleColor),
      showPlateHint: Boolean(input.showPlateHint),
      showPhone,
      showWhatsapp,
      enabledAlertTypeKeys: alertKeysValidated.data,
    },
    message: 'بيانات السيارة والتواصل صالحة.',
  };
}

function unwrapRpcPayload(data: unknown): Record<string, unknown> | null {
  if (data === null || data === undefined) {
    return null;
  }
  const first = Array.isArray(data) ? data[0] : data;
  return isPlainRecord(first) ? first : null;
}

function extractFailureFromPayload(
  unwrapped: Record<string, unknown>,
  contextLabel: string
): { errorCode: ServiceErrorCode; message: string } | null {
  if (unwrapped.ok === false || unwrapped.success === false) {
    const serverReason =
      asNullableString(unwrapped.error) ??
      asNullableString(unwrapped.code) ??
      asNullableString(unwrapped.reason) ??
      asNullableString(unwrapped.message) ??
      '';
    return mapRpcError(
      asNullableString(unwrapped.error_code) ?? undefined,
      serverReason,
      contextLabel
    );
  }
  return null;
}

async function ensureAuthenticatedRpcClient(
  client: DatabaseRpcClientLike | null
): Promise<ServiceResult<{ userId: string }>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message:
        supabaseConfigStatus.message ??
        'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
    };
  }

  try {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      if (userError && isNetworkErrorMessage(userError.message)) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: 'تعذر الاتصال بالخادم للتحقق من الجلسة. تحقق من اتصال الإنترنت.',
        };
      }
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'يجب تسجيل الدخول بحساب نشط أولًا لتنفيذ هذه العملية.',
      };
    }

    return {
      ok: true,
      data: { userId: userData.user.id },
      message: 'تم التحقق من الجلسة.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'UNAUTHENTICATED',
      message: 'تعذر التحقق من الجلسة الحالية. يرجى المحاولة مرة أخرى.',
    };
  }
}

/**
 * Step 1 of two-step QR activation: reserves an unactivated/deactivated card via QR token
 * without prematurely marking it `active`.
 * Never logs or echoes raw QR token.
 */
export async function executeReserveCardByQrToken(
  client: DatabaseRpcClientLike | null,
  rawQrInput: string
): Promise<ServiceResult<CardReservation>> {
  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const parsedToken = extractQrToken(rawQrInput);
  if (!parsedToken.ok) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: parsedToken.message,
    };
  }

  try {
    const { data, error } = await client.rpc('reserve_card_for_activation', {
      p_qr_token: parsedToken.token,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'حجز الكارت للتفعيل');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (!unwrapped) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم حجز الكارت للتفعيل (استجابة فارغة).',
      };
    }

    const payloadError = extractFailureFromPayload(unwrapped, 'حجز الكارت للتفعيل');
    if (payloadError) {
      return {
        ok: false,
        errorCode: payloadError.errorCode,
        message: payloadError.message,
      };
    }

    const candidate = isPlainRecord(unwrapped.reservation)
      ? unwrapped.reservation
      : isPlainRecord(unwrapped.data)
        ? unwrapped.data
        : unwrapped;

    const cardId = asNonEmptyString(candidate.card_id) ?? asNonEmptyString(candidate.id);
    const reservationId =
      asNonEmptyString(candidate.reservation_id) ??
      asNonEmptyString(candidate.lock_id) ??
      cardId;
    const serialNumber = asNonEmptyString(candidate.serial_number);
    const serviceCode = asNonEmptyString(candidate.service_code);

    if (!cardId || !reservationId || !serialNumber || !serviceCode) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'بيانات حجز الكارت المستلمة من الخادم غير مكتملة.',
      };
    }

    return {
      ok: true,
      data: {
        reservationId,
        cardId,
        serialNumber,
        serviceId: asNullableString(candidate.service_id) ?? undefined,
        serviceCode,
        serviceNameAr: asNullableString(candidate.service_name_ar) ?? undefined,
        serviceNameEn: asNullableString(candidate.service_name_en) ?? undefined,
        reservedUntil: asNullableString(candidate.reserved_until),
      },
      message: 'تم التحقق من الكارت وحجزه مؤقتًا. أكمل بيانات الخدمة لإتمام التفعيل.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    console.warn('[databaseService] Unexpected exception in reserve_card_for_activation', {
      type: err instanceof Error ? err.name : 'UnknownError',
    });
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم للتحقق من رمز QR. تحقق من اتصال الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء فحص الكارت. يرجى المحاولة مرة أخرى.',
    };
  }
}

export async function executeReleaseCardReservation(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  reservationId: string
): Promise<ServiceResult<void>> {
  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { error } = await client.rpc('release_card_reservation', {
      p_card_id: cardId,
      p_reservation_id: reservationId,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'إلغاء حجز التفعيل');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    return {
      ok: true,
      message: 'تم تحرير الحجز المؤقت للكارت.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر تحرير الحجز المؤقت حاليًا.',
    };
  }
}

/**
 * Step 2 of two-step QR activation for `service_code === 'car'`:
 * Saves required vehicle profile atomically and marks the card `active`.
 * Card remains unactivated if validation or DB save fails.
 */
export async function executeCompleteCarCardActivation(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  reservationId: string,
  profileInput: CarVehicleProfileInput,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>> {
  const validated = validateCarVehicleProfileInput(profileInput);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const profile = validated.data;

  try {
    const { data, error } = await client.rpc('complete_card_activation_car', {
      p_card_id: cardId,
      p_reservation_id: reservationId,
      p_vehicle_label: profile.vehicleLabel,
      p_vehicle_color: profile.vehicleColor || null,
      p_plate_hint: profile.plateHint || null,
      p_show_owner_name: profile.showOwnerName,
      p_show_vehicle_label: profile.showVehicleLabel,
      p_show_vehicle_color: profile.showVehicleColor,
      p_show_plate_hint: profile.showPlateHint,
      p_show_phone: profile.showPhone,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'حفظ بيانات المركبة وتفعيل الكارت');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (!unwrapped) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم إتمام التفعيل وحفظ بيانات المركبة.',
      };
    }

    const payloadError = extractFailureFromPayload(
      unwrapped,
      'حفظ بيانات المركبة وتفعيل الكارت'
    );
    if (payloadError) {
      return {
        ok: false,
        errorCode: payloadError.errorCode,
        message: payloadError.message,
      };
    }

    const candidateRecord = isPlainRecord(unwrapped.card)
      ? unwrapped.card
      : isPlainRecord(unwrapped.data)
        ? unwrapped.data
        : unwrapped;

    const mappedDirectCard = mapRpcRowToQrCard(candidateRecord);
    if (mappedDirectCard) {
      if (mappedDirectCard.status !== 'active') {
        return {
          ok: false,
          errorCode: 'CARD_UNAVAILABLE',
          message: 'لم تتحول حالة الكارت إلى مفعّل بعد حفظ البيانات.',
        };
      }
      return {
        ok: true,
        data: mappedDirectCard,
        message: 'تم حفظ بيانات المركبة وتفعيل الكارت بنجاح.',
      };
    }

    const explicitSuccess =
      unwrapped.ok === true ||
      unwrapped.success === true ||
      unwrapped.activated === true ||
      asNonEmptyString(candidateRecord.status) === 'active';

    const returnedCardId =
      asNonEmptyString(candidateRecord.card_id) ?? asNonEmptyString(candidateRecord.id) ?? cardId;

    if (!explicitSuccess) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة الخادم لم تؤكد إتمام التفعيل بعد حفظ البيانات.',
      };
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_INVALID_RESPONSE',
        message: 'تعذر التحقق من الكارت المفعّل عبر قائمة كروتك.',
      };
    }

    const matchedCard = (cardsResult.data ?? []).find((c) => c.id === returnedCardId);
    if (!matchedCard || matchedCard.status !== 'active') {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم ظهور الكارت ككارت مفعّل في حسابك.',
      };
    }

    return {
      ok: true,
      data: matchedCard,
      message: 'تم حفظ بيانات المركبة وتفعيل الكارت بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لحفظ البيانات وتفعيل الكارت. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء إتمام التفعيل.',
    };
  }
}

export async function executeUpdateCarVehicleProfile(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  profileInput: CarVehicleProfileInput,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>> {
  const validated = validateCarVehicleProfileInput(profileInput);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const profile = validated.data;

  try {
    const { data, error } = await client.rpc('update_my_car_profile', {
      p_card_id: cardId,
      p_vehicle_label: profile.vehicleLabel,
      p_vehicle_color: profile.vehicleColor || null,
      p_plate_hint: profile.plateHint || null,
      p_show_owner_name: profile.showOwnerName,
      p_show_vehicle_label: profile.showVehicleLabel,
      p_show_vehicle_color: profile.showVehicleColor,
      p_show_plate_hint: profile.showPlateHint,
      p_show_phone: profile.showPhone,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'تحديث بيانات المركبة');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(unwrapped, 'تحديث بيانات المركبة');
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
      const candidate = isPlainRecord(unwrapped.card)
        ? unwrapped.card
        : isPlainRecord(unwrapped.data)
          ? unwrapped.data
          : unwrapped;
      const directCard = mapRpcRowToQrCard(candidate);
      if (directCard) {
        return {
          ok: true,
          data: directCard,
          message: 'تم حفظ تعديلات بيانات المركبة بنجاح.',
        };
      }
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_ERROR',
        message: 'تم الحفظ لكن تعذر تحديث عرض الكارت حاليًا.',
      };
    }

    const matched = (cardsResult.data ?? []).find((c) => c.id === cardId);
    if (!matched) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يتم العثور على الكارت بعد التحديث.',
      };
    }

    return {
      ok: true,
      data: matched,
      message: 'تم حفظ تعديلات بيانات المركبة بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر حفظ تعديلات المركبة حاليًا.',
    };
  }
}

export interface CarAlertTypesClientLike {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: boolean) => {
        order: (
          column: string,
          opts?: { ascending?: boolean }
        ) => PromiseLike<{
          data: unknown[] | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
  };
}

export function normalizeCarAlertTypeRow(raw: unknown): CarAlertTypeCatalogItem | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const alertTypeKey = asNonEmptyString(raw.alert_type_key);
  const titleAr = asNonEmptyString(raw.title_ar);
  const isActive = raw.is_active === true;

  if (!alertTypeKey || !titleAr || !isActive) {
    return null;
  }

  return {
    alertTypeKey,
    titleAr,
    helperAr: asNullableString(raw.helper_ar),
    isActive: true,
    sortOrder: asSortOrder(raw.sort_order, 0),
  };
}

export async function executeFetchCarAlertTypes(
  client: CarAlertTypesClientLike | null
): Promise<ServiceResult<CarAlertTypeCatalogItem[]>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message:
        supabaseConfigStatus.message ??
        'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
    };
  }

  try {
    const { data, error } = await client
      .from('car_alert_types')
      .select('alert_type_key, title_ar, helper_ar, is_active, sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) {
      const code = (error.code ?? '').toUpperCase();
      const message = error.message ?? '';

      if (isNetworkErrorMessage(message)) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: 'تعذر الاتصال بالخادم لتحميل أنواع التنبيهات. تحقق من الإنترنت وحاول مجددًا.',
        };
      }
      if (
        code === '42501' ||
        message.toLowerCase().includes('permission') ||
        message.toLowerCase().includes('row-level security')
      ) {
        return {
          ok: false,
          errorCode: 'RPC_ACCESS_DENIED',
          message: 'تعذر الوصول إلى قائمة أنواع التنبيهات بسبب صلاحيات القراءة.',
        };
      }
      return {
        ok: false,
        errorCode: 'RPC_ERROR',
        message: 'تعذر تحميل أنواع تنبيهات السيارة حاليًا. يرجى المحاولة مرة أخرى.',
      };
    }

    const byKey = new Map<string, CarAlertTypeCatalogItem>();
    for (const row of data ?? []) {
      const normalized = normalizeCarAlertTypeRow(row);
      if (normalized && !byKey.has(normalized.alertTypeKey)) {
        byKey.set(normalized.alertTypeKey, normalized);
      }
    }

    const items = Array.from(byKey.values()).sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.alertTypeKey.localeCompare(b.alertTypeKey);
    });

    return {
      ok: true,
      data: items,
      message:
        items.length === 0
          ? 'لا توجد أنواع تنبيهات نشطة حاليًا.'
          : 'تم تحميل أنواع التنبيهات بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'UNKNOWN',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لتحميل أنواع التنبيهات. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء تحميل أنواع التنبيهات.',
    };
  }
}

/**
 * Step 2 (V2) of two-step QR activation for `service_code === 'car'`.
 * Calls `public.complete_card_activation_car_v2` with exact parameter names,
 * saving owner display info, vehicle info, optional E.164 contact channels,
 * visibility flags, and enabled alert type keys atomically.
 */
export async function executeCompleteCarCardActivationV2(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  reservationId: string,
  profileInput: CarVehicleProfileInput,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>,
  allowedAlertTypeKeys?: string[]
): Promise<ServiceResult<QrCard>> {
  const validated = validateCarVehicleProfileV2Input(profileInput, allowedAlertTypeKeys);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const profile = validated.data;

  try {
    const { data, error } = await client.rpc('complete_card_activation_car_v2', {
      p_card_id: cardId,
      p_reservation_id: reservationId,
      p_owner_display_name: profile.ownerDisplayName,
      p_vehicle_label: profile.vehicleLabel,
      p_vehicle_color: profile.vehicleColor || null,
      p_plate_hint: profile.plateHint || null,
      p_contact_phone_e164: profile.contactPhoneE164,
      p_whatsapp_phone_e164: profile.whatsappPhoneE164,
      p_show_owner_name: profile.showOwnerName,
      p_show_vehicle_label: profile.showVehicleLabel,
      p_show_vehicle_color: profile.showVehicleColor,
      p_show_plate_hint: profile.showPlateHint,
      p_show_phone: profile.showPhone,
      p_show_whatsapp: profile.showWhatsapp,
      p_enabled_alert_type_keys: profile.enabledAlertTypeKeys,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'حفظ بيانات السيارة وتفعيل الكارت');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (!unwrapped) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم إتمام التفعيل وحفظ بيانات السيارة.',
      };
    }

    const payloadError = extractFailureFromPayload(
      unwrapped,
      'حفظ بيانات السيارة وتفعيل الكارت'
    );
    if (payloadError) {
      return {
        ok: false,
        errorCode: payloadError.errorCode,
        message: payloadError.message,
      };
    }

    const candidateRecord = isPlainRecord(unwrapped.card)
      ? unwrapped.card
      : isPlainRecord(unwrapped.data)
        ? unwrapped.data
        : unwrapped;

    const mappedDirectCard = mapRpcRowToQrCard(candidateRecord);
    if (mappedDirectCard) {
      if (mappedDirectCard.status !== 'active') {
        return {
          ok: false,
          errorCode: 'CARD_UNAVAILABLE',
          message: 'لم تتحول حالة الكارت إلى مفعّل بعد حفظ البيانات.',
        };
      }
      return {
        ok: true,
        data: mappedDirectCard,
        message: 'تم حفظ بيانات السيارة وتفعيل الكارت بنجاح.',
      };
    }

    const explicitSuccess =
      unwrapped.ok === true ||
      unwrapped.success === true ||
      unwrapped.activated === true ||
      asNonEmptyString(candidateRecord.status) === 'active';

    const returnedCardId =
      asNonEmptyString(candidateRecord.card_id) ?? asNonEmptyString(candidateRecord.id) ?? cardId;

    if (!explicitSuccess) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة الخادم لم تؤكد إتمام التفعيل بعد حفظ البيانات.',
      };
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_INVALID_RESPONSE',
        message: 'تعذر التحقق من الكارت المفعّل عبر قائمة كروتك.',
      };
    }

    const matchedCard = (cardsResult.data ?? []).find((c) => c.id === returnedCardId);
    if (!matchedCard || matchedCard.status !== 'active') {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم ظهور الكارت ككارت مفعّل في حسابك.',
      };
    }

    return {
      ok: true,
      data: matchedCard,
      message: 'تم حفظ بيانات السيارة وتفعيل الكارت بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لحفظ البيانات وتفعيل الكارت. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء إتمام التفعيل.',
    };
  }
}

/**
 * Updates car profile fields, contact numbers, and visibility flags via
 * `public.update_my_car_profile_v2`. Note: does NOT save alert type preferences.
 */
export async function executeUpdateCarVehicleProfileV2(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  profileInput: CarVehicleProfileInput,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>> {
  const validated = validateCarVehicleProfileV2Input(profileInput);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const profile = validated.data;

  try {
    const { data, error } = await client.rpc('update_my_car_profile_v2', {
      p_card_id: cardId,
      p_owner_display_name: profile.ownerDisplayName,
      p_vehicle_label: profile.vehicleLabel,
      p_vehicle_color: profile.vehicleColor || null,
      p_plate_hint: profile.plateHint || null,
      p_contact_phone_e164: profile.contactPhoneE164,
      p_whatsapp_phone_e164: profile.whatsappPhoneE164,
      p_show_owner_name: profile.showOwnerName,
      p_show_vehicle_label: profile.showVehicleLabel,
      p_show_vehicle_color: profile.showVehicleColor,
      p_show_plate_hint: profile.showPlateHint,
      p_show_phone: profile.showPhone,
      p_show_whatsapp: profile.showWhatsapp,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, 'تحديث بيانات السيارة');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(unwrapped, 'تحديث بيانات السيارة');
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
      const candidate = isPlainRecord(unwrapped.card)
        ? unwrapped.card
        : isPlainRecord(unwrapped.data)
          ? unwrapped.data
          : unwrapped;
      const directCard = mapRpcRowToQrCard(candidate);
      if (directCard) {
        return {
          ok: true,
          data: directCard,
          message: 'تم حفظ تعديلات بيانات السيارة بنجاح.',
        };
      }
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_ERROR',
        message: 'تم الحفظ لكن تعذر تحديث عرض الكارت حاليًا.',
      };
    }

    const matched = (cardsResult.data ?? []).find((c) => c.id === cardId);
    if (!matched) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يتم العثور على الكارت بعد التحديث.',
      };
    }

    return {
      ok: true,
      data: matched,
      message: 'تم حفظ تعديلات بيانات السيارة بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لتحديث بيانات السيارة. تحقق من الإنترنت.'
        : 'تعذر تحديث بيانات السيارة حاليًا.',
    };
  }
}

/**
 * Independently saves allowed alert type keys for an owned car card via
 * `public.save_my_car_alert_preferences`.
 */
export async function executeSaveCarAlertPreferences(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  enabledAlertTypeKeys: string[],
  allowedAlertTypeKeys?: string[]
): Promise<ServiceResult<string[]>> {
  const cleanCardId = cardId.trim();
  if (!cleanCardId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت مطلوب لحفظ تفضيلات التنبيهات.',
    };
  }

  const keysValidated = validateEnabledCarAlertTypeKeys(
    enabledAlertTypeKeys,
    allowedAlertTypeKeys
  );
  if (!keysValidated.ok || !keysValidated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: keysValidated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('save_my_car_alert_preferences', {
      p_card_id: cleanCardId,
      p_enabled_alert_type_keys: keysValidated.data,
    });

    if (error) {
      const mapped = mapRpcError(
        error.code,
        error.message,
        'حفظ تفضيلات أنواع التنبيهات'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(
        unwrapped,
        'حفظ تفضيلات أنواع التنبيهات'
      );
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    return {
      ok: true,
      data: keysValidated.data,
      message: 'تم حفظ تفضيلات أنواع التنبيهات بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لحفظ تفضيلات أنواع التنبيهات. تحقق من الإنترنت.'
        : 'تعذر حفظ تفضيلات أنواع التنبيهات حاليًا.',
    };
  }
}

export interface SaveCarEditV2Result {
  ok: boolean;
  profileSaved: boolean;
  alertPrefsSaved: boolean;
  partialFailure: boolean;
  errorCode?: ServiceErrorCode;
  data?: QrCard;
  message: string;
}

/**
 * Orchestrates the two independent car edit calls (`update_my_car_profile_v2`
 * followed by `save_my_car_alert_preferences`), reporting partial failure clearly
 * if the profile update succeeds while saving alert preferences fails.
 */
export async function executeSaveCarEditV2(
  updateProfileFn: () => Promise<ServiceResult<QrCard>>,
  saveAlertPrefsFn: () => Promise<ServiceResult<string[]>>,
  reloadCardsFn?: () => Promise<boolean>
): Promise<SaveCarEditV2Result> {
  const profileResult = await updateProfileFn();
  if (!profileResult.ok) {
    return {
      ok: false,
      profileSaved: false,
      alertPrefsSaved: false,
      partialFailure: false,
      errorCode: profileResult.errorCode,
      message: profileResult.message,
    };
  }

  const alertPrefsResult = await saveAlertPrefsFn();
  if (!alertPrefsResult.ok) {
    if (reloadCardsFn) {
      await reloadCardsFn();
    }
    return {
      ok: false,
      profileSaved: true,
      alertPrefsSaved: false,
      partialFailure: true,
      errorCode: alertPrefsResult.errorCode,
      data: profileResult.data,
      message: `تم حفظ بيانات ملف السيارة بنجاح، لكن تعذر حفظ تفضيلات أنواع التنبيهات: ${alertPrefsResult.message}`,
    };
  }

  if (reloadCardsFn) {
    await reloadCardsFn();
  }

  return {
    ok: true,
    profileSaved: true,
    alertPrefsSaved: true,
    partialFailure: false,
    data: profileResult.data,
    message: 'تم حفظ بيانات السيارة وتفضيلات أنواع التنبيهات بنجاح.',
  };
}

export interface PersonalCardProfilesClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (col1: string, val1: string) => {
        eq: (col2: string, val2: string) => {
          maybeSingle: () => PromiseLike<{
            data: unknown;
            error: { code?: string; message?: string } | null;
          }>;
        };
      };
    };
    update: (payload: Record<string, unknown>) => {
      eq: (col1: string, val1: string) => {
        eq: (col2: string, val2: string) => {
          eq: (col3: string, val3: string) => {
            select: (columns: string) => {
              maybeSingle: () => PromiseLike<{
                data: unknown;
                error: { code?: string; message?: string } | null;
              }>;
            };
          };
        };
      };
    };
  };
}

function mapPersonalProfileTableError(
  errorCodeRaw: string | undefined,
  messageRaw: string | undefined,
  contextLabel: string
): { errorCode: ServiceErrorCode; message: string } {
  const code = (errorCodeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: `تعذر الاتصال بالخادم أثناء ${contextLabel}. تحقق من اتصال الإنترنت وحاول مرة أخرى.`,
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('could not find the table') ||
    (message.includes('relation') && message.includes('does not exist'))
  ) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message:
        'جدول ملفات الكارت الشخصي (personal_card_profiles) غير متاح حاليًا في قاعدة البيانات.',
    };
  }

  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('insufficient_privilege') ||
    message.includes('row-level security') ||
    message.includes('not owner') ||
    message.includes('ownership')
  ) {
    return {
      errorCode: 'PROFILE_ACCESS_DENIED',
      message: 'لا تملك صلاحية قراءة أو تعديل ملف هذا الكارت الشخصي.',
    };
  }

  if (
    message.includes('not authenticated') ||
    message.includes('jwt') ||
    code === 'PGRST301' ||
    code === '401'
  ) {
    return {
      errorCode: 'UNAUTHENTICATED',
      message: 'انتهت جلسة المستخدم. يرجى تسجيل الدخول مجددًا.',
    };
  }

  if (code === '23514' || code === '22P02' || message.includes('check constraint')) {
    return {
      errorCode: 'INVALID_INPUT',
      message: 'البيانات المدخلة لا تطابق قيود التحقق المعتمدة في قاعدة البيانات.',
    };
  }

  return {
    errorCode: 'PROFILE_QUERY_ERROR',
    message: code
      ? `تعذر ${contextLabel} حاليًا (رمز الخطأ: ${code}).`
      : `تعذر ${contextLabel} حاليًا. يرجى المحاولة مرة أخرى.`,
  };
}

/**
 * Step 2 of two-step QR activation for `service_code === 'personal'`.
 * Strictly invokes `public.complete_card_activation_personal_v1(p_card_id, p_reservation_id, p_profile)`.
 * Never calls car activation RPCs or `private.activate_card_by_qr`.
 * Never creates a manual profile row on the client.
 */
export async function executeCompletePersonalCardActivationV1(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  reservationId: string,
  profileInput: PersonalCardProfileInput,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>> {
  const cleanCardId = cardId.trim();
  const cleanReservationId = reservationId.trim();
  if (!cleanCardId || !cleanReservationId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'بيانات حجز التفعيل غير مكتملة. يرجى إعادة مسح رمز QR.',
    };
  }

  const validated = validatePersonalCardProfileInput(profileInput);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('complete_card_activation_personal_v1', {
      p_card_id: cleanCardId,
      p_reservation_id: cleanReservationId,
      p_profile: validated.data,
    });

    if (error) {
      if (isMissingRpcError(error.code, error.message)) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message:
            'دالة تفعيل الكارت الشخصي (complete_card_activation_personal_v1) غير متوفرة أو غير مطابقة للتوقيع المتوقع في قاعدة البيانات حاليًا.',
        };
      }
      const mapped = mapRpcError(
        error.code,
        error.message,
        'حفظ بيانات الكارت الشخصي وتفعيله'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (!unwrapped) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم إتمام تفعيل الكارت الشخصي.',
      };
    }

    const payloadError = extractFailureFromPayload(
      unwrapped,
      'حفظ بيانات الكارت الشخصي وتفعيله'
    );
    if (payloadError) {
      return {
        ok: false,
        errorCode: payloadError.errorCode,
        message: payloadError.message,
      };
    }

    const candidateRecord = isPlainRecord(unwrapped.card)
      ? unwrapped.card
      : isPlainRecord(unwrapped.data)
        ? unwrapped.data
        : unwrapped;

    const mappedDirectCard = mapRpcRowToQrCard(candidateRecord);
    if (mappedDirectCard) {
      if (mappedDirectCard.status !== 'active') {
        return {
          ok: false,
          errorCode: 'CARD_UNAVAILABLE',
          message: 'لم تتحول حالة الكارت إلى مفعّل بعد حفظ البيانات.',
        };
      }
      return {
        ok: true,
        data: mappedDirectCard,
        message: 'تم حفظ بيانات الكارت الشخصي وتفعيله بنجاح.',
      };
    }

    const explicitSuccess =
      unwrapped.ok === true ||
      unwrapped.success === true ||
      unwrapped.activated === true ||
      asNonEmptyString(candidateRecord.status) === 'active';

    const returnedCardId =
      asNonEmptyString(candidateRecord.card_id) ??
      asNonEmptyString(candidateRecord.id) ??
      cleanCardId;

    if (!explicitSuccess) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة الخادم لم تؤكد إتمام تفعيل الكارت الشخصي.',
      };
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_INVALID_RESPONSE',
        message: 'تعذر التحقق من الكارت الشخصي المفعّل عبر قائمة كروتك.',
      };
    }

    const matchedCard = (cardsResult.data ?? []).find((c) => c.id === returnedCardId);
    if (!matchedCard || matchedCard.status !== 'active') {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم ظهور الكارت الشخصي ككارت مفعّل في حسابك.',
      };
    }

    return {
      ok: true,
      data: matchedCard,
      message: 'تم حفظ بيانات الكارت الشخصي وتفعيله بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لتفعيل الكارت الشخصي. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء تفعيل الكارت الشخصي.',
    };
  }
}

/**
 * Reads an owned personal card profile from `public.personal_card_profiles`
 * strictly scoped to both `card_id` and the authenticated `owner_user_id`.
 * Returns `data: null` (with `ok: true`) when no profile row exists yet.
 */
export async function executeFetchPersonalCardProfile(
  client: PersonalCardProfilesClientLike | null,
  cardId: string
): Promise<ServiceResult<PersonalCardProfile | null>> {
  const cleanCardId = cardId.trim();
  if (!cleanCardId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت مطلوب لقراءة بيانات الكارت الشخصي.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(
    client as unknown as DatabaseRpcClientLike | null
  );
  if (!authCheck.ok || !authCheck.data || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client
      .from('personal_card_profiles')
      .select(PERSONAL_CARD_PROFILE_COLUMNS)
      .eq('card_id', cleanCardId)
      .eq('owner_user_id', authCheck.data.userId)
      .maybeSingle();

    if (error) {
      const mapped = mapPersonalProfileTableError(
        error.code,
        error.message,
        'قراءة بيانات الكارت الشخصي'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    if (!data) {
      return {
        ok: true,
        data: null,
        message: 'لا يوجد ملف شخصي محفوظ لهذا الكارت بعد.',
      };
    }

    const parsed = parsePersonalCardProfileRow(data);
    if (!parsed) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'بيانات ملف الكارت الشخصي المستلمة غير مكتملة أو غير صالحة.',
      };
    }

    if (parsed.ownerUserId && parsed.ownerUserId !== authCheck.data.userId) {
      return {
        ok: false,
        errorCode: 'PROFILE_ACCESS_DENIED',
        message: 'لا تملك صلاحية الوصول إلى ملف هذا الكارت الشخصي.',
      };
    }

    return {
      ok: true,
      data: parsed,
      message: 'تم تحميل بيانات الكارت الشخصي بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'PROFILE_QUERY_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لقراءة بيانات الكارت الشخصي. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء قراءة بيانات الكارت الشخصي.',
    };
  }
}

/**
 * Updates an existing owned row in `public.personal_card_profiles`.
 * - Strictly uses UPDATE (never upsert/insert).
 * - Never sends `id`, `card_id`, `owner_user_id`, `created_at`, or `updated_at`.
 * - Scopes by `id`, `card_id`, and authenticated `owner_user_id`.
 * - Never reports success if 0 rows were updated.
 */
export async function executeUpdatePersonalCardProfile(
  client: PersonalCardProfilesClientLike | null,
  cardId: string,
  profileId: string,
  profileInput: PersonalCardProfileInput
): Promise<ServiceResult<PersonalCardProfile>> {
  const cleanCardId = cardId.trim();
  const cleanProfileId = profileId.trim();
  if (!cleanCardId || !cleanProfileId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت ومعرّف الملف مطلوبان لحفظ التعديلات.',
    };
  }

  const validated = validatePersonalCardProfileInput(profileInput);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(
    client as unknown as DatabaseRpcClientLike | null
  );
  if (!authCheck.ok || !authCheck.data || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const updatePayload: Record<string, unknown> = { ...validated.data };

    const { data, error } = await client
      .from('personal_card_profiles')
      .update(updatePayload)
      .eq('id', cleanProfileId)
      .eq('card_id', cleanCardId)
      .eq('owner_user_id', authCheck.data.userId)
      .select(PERSONAL_CARD_PROFILE_COLUMNS)
      .maybeSingle();

    if (error) {
      const mapped = mapPersonalProfileTableError(
        error.code,
        error.message,
        'حفظ تعديلات الكارت الشخصي'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    if (!data) {
      return {
        ok: false,
        errorCode: 'PROFILE_ACCESS_DENIED',
        message:
          'لم يتم تأكيد حفظ التعديلات. قد لا يكون الملف موجودًا أو لا تملك صلاحية تعديله.',
      };
    }

    const parsed = parsePersonalCardProfileRow(data);
    if (!parsed) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'تم الحفظ لكن تعذر قراءة البيانات المحدّثة بشكل صحيح.',
      };
    }

    return {
      ok: true,
      data: parsed,
      message: 'تم حفظ تعديلات الكارت الشخصي وإعدادات الظهور بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'PROFILE_QUERY_ERROR',
      message: isNetworkErrorMessage(msg)
        ? 'تعذر الاتصال بالخادم لحفظ تعديلات الكارت الشخصي. تحقق من الإنترنت.'
        : 'حدث خطأ غير متوقع أثناء حفظ تعديلات الكارت الشخصي.',
    };
  }
}

export type CardLifecycleAction = 'pause' | 'resume' | 'deactivate' | 'relinquish';

const LIFECYCLE_RPC_MAP: Record<
  CardLifecycleAction,
  { rpcName: string; labelAr: string; successMessageAr: string }
> = {
  pause: {
    rpcName: 'pause_my_card',
    labelAr: 'إيقاف الكارت مؤقتًا',
    successMessageAr: 'تم إيقاف الكارت مؤقتًا بنجاح.',
  },
  resume: {
    rpcName: 'resume_my_card',
    labelAr: 'إعادة تنشيط الكارت',
    successMessageAr: 'تمت إعادة تنشيط الكارت بنجاح.',
  },
  deactivate: {
    rpcName: 'deactivate_my_card',
    labelAr: 'إلغاء تفعيل الكارت',
    successMessageAr: 'تم إلغاء تفعيل الكارت مع الاحتفاظ بملكيتك له.',
  },
  relinquish: {
    rpcName: 'relinquish_my_card',
    labelAr: 'التنازل عن الكارت',
    successMessageAr: 'تم التنازل عن الكارت وإزالته من قائمة كروتك نهائيًا.',
  },
};

export async function executeCardLifecycleAction(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  action: 'relinquish',
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<void>>;
export async function executeCardLifecycleAction(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  action: 'pause' | 'resume' | 'deactivate',
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>>;
export async function executeCardLifecycleAction(
  client: DatabaseRpcClientLike | null,
  cardId: string,
  action: CardLifecycleAction,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard | void>> {
  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const config = LIFECYCLE_RPC_MAP[action];

  try {
    const { data, error } = await client.rpc(config.rpcName, {
      p_card_id: cardId,
    });

    if (error) {
      const mapped = mapRpcError(error.code, error.message, config.labelAr);
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(unwrapped, config.labelAr);
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    if (action === 'relinquish') {
      return {
        ok: true,
        message: config.successMessageAr,
      };
    }

    if (unwrapped) {
      const candidate = isPlainRecord(unwrapped.card)
        ? unwrapped.card
        : isPlainRecord(unwrapped.data)
          ? unwrapped.data
          : unwrapped;
      const directCard = mapRpcRowToQrCard(candidate);
      if (directCard) {
        return {
          ok: true,
          data: directCard,
          message: config.successMessageAr,
        };
      }
    }

    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_ERROR',
        message: 'تعذر التحقق من حالة الكارت المحدثة من الخادم.',
      };
    }

    const updatedCard = (cardsResult.data ?? []).find((c) => c.id === cardId);
    if (!updatedCard) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يتم العثور على الكارت بعد تنفيذ العملية.',
      };
    }

    return {
      ok: true,
      data: updatedCard,
      message: config.successMessageAr,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: isNetworkErrorMessage(msg)
        ? `تعذر الاتصال بالخادم لتنفيذ ${config.labelAr}. تحقق من الإنترنت.`
        : `حدث خطأ غير متوقع أثناء ${config.labelAr}.`,
    };
  }
}

export interface CardNotificationPreferencesClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        in: (column: string, values: string[]) => PromiseLike<{
          data: unknown[] | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
    upsert: (
      values: Record<string, unknown>,
      options?: { onConflict?: string }
    ) => {
      select: (columns: string) => {
        single: () => PromiseLike<{
          data: unknown;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
  };
}

function mapPreferencesTableError(
  errorCodeRaw: string | undefined,
  messageRaw: string | undefined,
  contextLabel: string
): { errorCode: ServiceErrorCode; message: string } {
  const code = (errorCodeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: `تعذر الاتصال بالخادم أثناء ${contextLabel}. تحقق من اتصال الإنترنت وحاول مرة أخرى.`,
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('could not find the table') ||
    (message.includes('relation') && message.includes('does not exist'))
  ) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message:
        'جدول تفضيلات إشعارات الكروت (qr_card_notification_preferences) غير متاح حاليًا في قاعدة البيانات.',
    };
  }

  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('row-level security') ||
    message.includes('not owner') ||
    message.includes('ownership')
  ) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'لا تملك صلاحية قراءة أو تعديل تفضيلات إشعارات هذا الكارت.',
    };
  }

  if (
    message.includes('not authenticated') ||
    message.includes('jwt') ||
    code === 'PGRST301' ||
    code === '401'
  ) {
    return {
      errorCode: 'UNAUTHENTICATED',
      message: 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجددًا.',
    };
  }

  return {
    errorCode: 'RPC_ERROR',
    message: `تعذر ${contextLabel} في قاعدة البيانات حاليًا. يرجى المحاولة مرة أخرى.`,
  };
}

/**
 * Fetches per-card notification preferences strictly scoped to the authenticated user.
 * Returns defaults (`notifyOnVisitorAlert: true`, `notifyOnQrScan: false`) for cards with no DB row yet.
 */
export async function executeFetchCardNotificationPreferences(
  client: CardNotificationPreferencesClientLike | null,
  cardIds: string[]
): Promise<ServiceResult<Record<string, CardNotificationPreferences>>> {
  const uniqueCardIds = Array.from(
    new Set(cardIds.map((id) => id.trim()).filter((id) => id.length > 0))
  );

  if (uniqueCardIds.length === 0) {
    return {
      ok: true,
      data: {},
      message: 'لا توجد كروت لجلب تفضيلات إشعاراتها.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(
    client as unknown as DatabaseRpcClientLike | null
  );
  if (!authCheck.ok || !authCheck.data || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const currentUserId = authCheck.data.userId;

  try {
    const { data, error } = await client
      .from('qr_card_notification_preferences')
      .select(CARD_NOTIFICATION_PREF_COLUMNS)
      .eq('owner_user_id', currentUserId)
      .in('card_id', uniqueCardIds);

    if (error) {
      const mapped = mapPreferencesTableError(
        error.code,
        error.message,
        'جلب تفضيلات إشعارات الكروت'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const resultMap: Record<string, CardNotificationPreferences> = {};
    for (const cardId of uniqueCardIds) {
      resultMap[cardId] = createDefaultCardNotificationPreferences(cardId, currentUserId);
    }

    for (const row of data ?? []) {
      const parsed = normalizeCardNotificationPreferenceRow(row);
      if (!parsed) {
        continue;
      }
      if (parsed.ownerUserId !== currentUserId) {
        return {
          ok: false,
          errorCode: 'RPC_ACCESS_DENIED',
          message: 'تم رفض قراءة تفضيلات كارت لا ينتمي للحساب الحالي.',
        };
      }
      if (uniqueCardIds.includes(parsed.cardId)) {
        resultMap[parsed.cardId] = parsed;
      }
    }

    return {
      ok: true,
      data: resultMap,
      message: 'تم جلب تفضيلات إشعارات الكروت.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بقاعدة البيانات لجلب تفضيلات الإشعارات.',
    };
  }
}

/**
 * Upserts per-card notification preferences into `public.qr_card_notification_preferences`
 * strictly for a card owned by the currently authenticated user.
 */
export async function executeSaveCardNotificationPreferences(
  client: CardNotificationPreferencesClientLike | null,
  cardId: string,
  input: CardNotificationPreferencesInput,
  verifyOwnershipFn?: (cardId: string, userId: string) => Promise<ServiceResult<boolean>>
): Promise<ServiceResult<CardNotificationPreferences>> {
  const normalizedCardId = cardId.trim();
  if (!normalizedCardId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت مطلوب لحفظ تفضيلات الإشعارات.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(
    client as unknown as DatabaseRpcClientLike | null
  );
  if (!authCheck.ok || !authCheck.data || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const currentUserId = authCheck.data.userId;

  if (verifyOwnershipFn) {
    const ownershipResult = await verifyOwnershipFn(normalizedCardId, currentUserId);
    if (!ownershipResult.ok) {
      return {
        ok: false,
        errorCode: ownershipResult.errorCode ?? 'RPC_ERROR',
        message: ownershipResult.message,
      };
    }
    if (!ownershipResult.data) {
      return {
        ok: false,
        errorCode: 'RPC_ACCESS_DENIED',
        message: 'لا يمكن حفظ تفضيلات إشعارات لكارت لا يملكه الحساب الحالي.',
      };
    }
  }

  const notifyOnVisitorAlert = Boolean(input.notifyOnVisitorAlert);
  const notifyOnQrScan = Boolean(input.notifyOnQrScan);

  try {
    const { data, error } = await client
      .from('qr_card_notification_preferences')
      .upsert(
        {
          card_id: normalizedCardId,
          owner_user_id: currentUserId,
          notify_on_visitor_alert: notifyOnVisitorAlert,
          notify_on_qr_scan: notifyOnQrScan,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'card_id' }
      )
      .select(CARD_NOTIFICATION_PREF_COLUMNS)
      .single();

    if (error) {
      const mapped = mapPreferencesTableError(
        error.code,
        error.message,
        'حفظ تفضيلات إشعارات الكارت'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const saved = normalizeCardNotificationPreferenceRow(data);
    if (!saved || saved.cardId !== normalizedCardId || saved.ownerUserId !== currentUserId) {
      return {
        ok: false,
        errorCode: 'RPC_ACCESS_DENIED',
        message: 'لم يؤكد الخادم ملكية الكارت عند حفظ تفضيلات الإشعارات.',
      };
    }

    return {
      ok: true,
      data: saved,
      message: 'تم حفظ تفضيلات إشعارات الكارت في قاعدة البيانات بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم لحفظ تفضيلات إشعارات الكارت.',
    };
  }
}

const CAR_VISITOR_ALERT_COLUMNS =
  'id, card_id, visitor_device_id, alert_type, custom_details, status, created_at';

export const ALLOWED_VISITOR_REPORT_CATEGORIES: readonly CarVisitorReportCategory[] = [
  'spam',
  'harassment',
  'false_alert',
  'automation',
  'other',
];

export const MAX_VISITOR_REPORT_DETAILS_LENGTH = 2000;
export const MAX_VISITOR_BLOCK_REASON_LENGTH = 500;
export const CAR_VISITOR_DISPLAY_CODE_REGEX = /^QZ-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export interface CarVisitorAlertsClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        order: (
          column: string,
          opts?: { ascending?: boolean }
        ) => PromiseLike<{
          data: unknown[] | null;
          error: { code?: string; message?: string } | null;
        }>;
      };
    };
  };
}

function parseTimestampMsSafe(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Extracts strictly confirmed safe fields from a `public.qr_card_visitor_alerts` row.
 * Never reads or propagates IP, network_hash, visitor_key_hash, fingerprints, serial, IMEI, or phone.
 */
export function normalizeCarVisitorAlertRow(
  raw: unknown,
  expectedCardId: string
): CarVisitorAlert | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const id = asNonEmptyString(raw.id);
  const cardId = asNonEmptyString(raw.card_id);
  const visitorDeviceId = asNonEmptyString(raw.visitor_device_id);
  const alertType = asNonEmptyString(raw.alert_type) ?? 'other';
  const status = asNonEmptyString(raw.status) ?? 'open';
  const createdAt = asNonEmptyString(raw.created_at);

  if (!id || !cardId || !visitorDeviceId || !createdAt) {
    return null;
  }

  if (cardId !== expectedCardId) {
    return null;
  }

  return {
    id,
    cardId,
    visitorDeviceId,
    alertType,
    customDetails: asNullableString(raw.custom_details),
    status,
    createdAt,
  };
}

/**
 * Extracts strictly allowed owner-visible fields from `get_car_alert_visitor_summary`.
 * Never reads or propagates technical device identifiers.
 */
export function normalizeCarAlertVisitorSummary(
  raw: unknown
): CarAlertVisitorSummary | null {
  const unwrapped = unwrapRpcPayload(raw);
  if (!unwrapped) {
    return null;
  }

  const visitorDeviceId = asNonEmptyString(unwrapped.visitor_device_id);
  const visitorCode = asNonEmptyString(unwrapped.visitor_code);
  const displayCodeRaw = asNonEmptyString(unwrapped.display_code);
  const rawCount = unwrapped.previous_report_count;

  if (!visitorDeviceId || !visitorCode) {
    return null;
  }

  let previousReportCount = 0;
  if (typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount >= 0) {
    previousReportCount = Math.floor(rawCount);
  } else if (typeof rawCount === 'string' && rawCount.trim().length > 0) {
    const parsed = Number(rawCount);
    if (Number.isFinite(parsed) && parsed >= 0) {
      previousReportCount = Math.floor(parsed);
    }
  }

  const result: CarAlertVisitorSummary = {
    visitorDeviceId,
    visitorCode,
    previousReportCount,
  };

  if (displayCodeRaw) {
    const normalizedDisplayCode = displayCodeRaw.toUpperCase();
    if (CAR_VISITOR_DISPLAY_CODE_REGEX.test(normalizedDisplayCode)) {
      result.displayCode = normalizedDisplayCode;
    }
  }

  return result;
}

/**
 * Extracts strictly allowed owner-visible fields from `get_car_alert_visitor_display_code`.
 * Never reads or propagates visitor_key_hash, network_hash, or device_metadata.
 */
export function normalizeCarAlertVisitorDisplayCode(
  raw: unknown
): CarAlertVisitorDisplayCode | null {
  const unwrapped = unwrapRpcPayload(raw);
  if (!unwrapped) {
    return null;
  }

  const visitorDeviceId = asNonEmptyString(unwrapped.visitor_device_id);
  const displayCodeRaw = asNonEmptyString(unwrapped.display_code);
  if (!visitorDeviceId || !displayCodeRaw) {
    return null;
  }

  const displayCode = displayCodeRaw.toUpperCase();
  if (!CAR_VISITOR_DISPLAY_CODE_REGEX.test(displayCode)) {
    return null;
  }

  return {
    visitorDeviceId,
    displayCode,
  };
}

export function validateCarVisitorReportInput(
  input: SubmitCarVisitorReportInput
): ServiceResult<{
  cardId: string;
  visitorDeviceId: string;
  category: CarVisitorReportCategory;
  details: string | null;
}> {
  const cardId = (input.cardId ?? '').trim();
  const visitorDeviceId = (input.visitorDeviceId ?? '').trim();
  const category = input.category;
  const rawDetails = typeof input.details === 'string' ? input.details.trim() : '';

  if (!cardId || !visitorDeviceId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت أو الزائر غير مكتمل.',
    };
  }

  if (!ALLOWED_VISITOR_REPORT_CATEGORIES.includes(category)) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'فئة البلاغ المختارة غير مدعومة.',
    };
  }

  if (rawDetails.length > MAX_VISITOR_REPORT_DETAILS_LENGTH) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `تفاصيل البلاغ يجب ألا تتجاوز ${MAX_VISITOR_REPORT_DETAILS_LENGTH} حرفًا.`,
    };
  }

  return {
    ok: true,
    data: {
      cardId,
      visitorDeviceId,
      category,
      details: rawDetails.length > 0 ? rawDetails : null,
    },
    message: 'بيانات البلاغ صالحة.',
  };
}

function mapVisitorTableError(
  errorCodeRaw: string | undefined,
  messageRaw: string | undefined,
  contextLabel: string
): { errorCode: ServiceErrorCode; message: string } {
  const code = (errorCodeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: `تعذر الاتصال بالخادم أثناء ${contextLabel}. تحقق من اتصال الإنترنت وحاول مرة أخرى.`,
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('could not find the table') ||
    (message.includes('relation') && message.includes('does not exist'))
  ) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message: 'جدول تنبيهات زوار المركبة (qr_card_visitor_alerts) غير متاح حاليًا.',
    };
  }

  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('row-level security') ||
    message.includes('not owner') ||
    message.includes('ownership')
  ) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'لا تملك صلاحية الوصول إلى تنبيهات زوار هذا الكارت.',
    };
  }

  if (
    message.includes('not authenticated') ||
    message.includes('jwt') ||
    code === 'PGRST301' ||
    code === '401'
  ) {
    return {
      errorCode: 'UNAUTHENTICATED',
      message: 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجددًا.',
    };
  }

  return {
    errorCode: 'RPC_ERROR',
    message: `تعذر ${contextLabel} حاليًا. يرجى المحاولة مرة أخرى.`,
  };
}

/**
 * Fetches visitor alerts for a specific card relying on existing RLS policies
 * (`public.qr_card_visitor_alerts`), ordered newest-first.
 */
export async function executeFetchCarVisitorAlerts(
  client: CarVisitorAlertsClientLike | null,
  cardId: string
): Promise<ServiceResult<CarVisitorAlert[]>> {
  const normalizedCardId = cardId.trim();
  if (!normalizedCardId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت مطلوب لعرض تنبيهات الزوار.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(
    client as unknown as DatabaseRpcClientLike | null
  );
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client
      .from('qr_card_visitor_alerts')
      .select(CAR_VISITOR_ALERT_COLUMNS)
      .eq('card_id', normalizedCardId)
      .order('created_at', { ascending: false });

    if (error) {
      const mapped = mapVisitorTableError(
        error.code,
        error.message,
        'جلب تنبيهات زوار المركبة'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const alerts: CarVisitorAlert[] = [];
    for (const row of data ?? []) {
      const normalized = normalizeCarVisitorAlertRow(row, normalizedCardId);
      if (normalized) {
        alerts.push(normalized);
      }
    }

    alerts.sort(
      (a, b) => parseTimestampMsSafe(b.createdAt) - parseTimestampMsSafe(a.createdAt)
    );

    return {
      ok: true,
      data: alerts,
      message:
        alerts.length === 0
          ? 'لا توجد تنبيهات زوار مسجلة لهذا الكارت حاليًا.'
          : 'تم جلب تنبيهات زوار المركبة بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم لجلب تنبيهات زوار المركبة.',
    };
  }
}

/**
 * Fetches anonymized owner-safe visitor summary via `get_car_alert_visitor_summary(p_alert_id)`.
 */
export async function executeFetchCarAlertVisitorSummary(
  client: DatabaseRpcClientLike | null,
  alertId: string
): Promise<ServiceResult<CarAlertVisitorSummary>> {
  const normalizedAlertId = alertId.trim();
  if (!normalizedAlertId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف التنبيه مطلوب لجلب ملخص الزائر.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('get_car_alert_visitor_summary', {
      p_alert_id: normalizedAlertId,
    });

    if (error) {
      const mapped = mapRpcError(
        error.code,
        error.message,
        'جلب ملخص هوية الزائر'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(unwrapped, 'جلب ملخص هوية الزائر');
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    const summary = normalizeCarAlertVisitorSummary(data);
    if (!summary) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم تتوفر بيانات ملخص الزائر لهذا التنبيه.',
      };
    }

    return {
      ok: true,
      data: summary,
      message: 'تم جلب ملخص الزائر بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم لجلب ملخص هوية الزائر.',
    };
  }
}

/**
 * Fetches the short platform-unique display code via companion owner-only RPC
 * `get_car_alert_visitor_display_code(p_alert_id)`.
 * Gracefully reports `MIGRATION_REQUIRED` if the migration has not been applied yet.
 */
export async function executeFetchCarAlertVisitorDisplayCode(
  client: DatabaseRpcClientLike | null,
  alertId: string
): Promise<ServiceResult<CarAlertVisitorDisplayCode>> {
  const normalizedAlertId = alertId.trim();
  if (!normalizedAlertId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف التنبيه مطلوب لجلب الرمز المختصر للزائر.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('get_car_alert_visitor_display_code', {
      p_alert_id: normalizedAlertId,
    });

    if (error) {
      const code = (error.code ?? '').toUpperCase();
      const message = (error.message ?? '').toLowerCase();

      if (
        code === 'PGRST202' ||
        code === '42883' ||
        message.includes('could not find the function') ||
        (message.includes('function') && message.includes('does not exist'))
      ) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message: 'دالة الرمز المختصر للزائر (get_car_alert_visitor_display_code) غير متاحة بعد على قاعدة البيانات.',
        };
      }

      const mapped = mapRpcError(
        error.code,
        error.message,
        'جلب الرمز المختصر للزائر'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(
        unwrapped,
        'جلب الرمز المختصر للزائر'
      );
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    const normalized = normalizeCarAlertVisitorDisplayCode(data);
    if (!normalized) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يتوفر رمز عرض مختصر صالح لهذا الزائر.',
      };
    }

    return {
      ok: true,
      data: normalized,
      message: 'تم جلب الرمز المختصر للزائر بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم لجلب الرمز المختصر للزائر.',
    };
  }
}

/**
 * Submits a report about a car visitor via `submit_car_visitor_report`.
 * Explicitly surfaces missing EXECUTE grant (`42501` / `PGRST202`) without faking success.
 */
export async function executeSubmitCarVisitorReport(
  client: DatabaseRpcClientLike | null,
  input: SubmitCarVisitorReportInput
): Promise<ServiceResult<void>> {
  const validated = validateCarVisitorReportInput(input);
  if (!validated.ok || !validated.data) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validated.message,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  const payload = validated.data;

  try {
    const { data, error } = await client.rpc('submit_car_visitor_report', {
      p_card_id: payload.cardId,
      p_visitor_device_id: payload.visitorDeviceId,
      p_category: payload.category,
      p_details: payload.details,
    });

    if (error) {
      const code = (error.code ?? '').toUpperCase();
      const message = (error.message ?? '').toLowerCase();

      if (
        code === '42501' ||
        code === 'PGRST202' ||
        code === '42883' ||
        message.includes('permission denied') ||
        message.includes('insufficient_privilege') ||
        message.includes('could not find the function')
      ) {
        return {
          ok: false,
          errorCode: 'RPC_ACCESS_DENIED',
          message:
            'تعذر إرسال البلاغ لأن صلاحية تنفيذ الدالة (submit_car_visitor_report) غير مفعّلة حاليًا لدور authenticated على قاعدة البيانات. لم يتم تسجيل البلاغ؛ يرجى تطبيق ملف Migration المخصّص أولًا.',
        };
      }

      const mapped = mapRpcError(error.code, error.message, 'إرسال البلاغ عن الزائر');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(
        unwrapped,
        'إرسال البلاغ عن الزائر'
      );
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    return {
      ok: true,
      message: 'تم إرسال البلاغ عن الزائر بنجاح للمراجعة.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم أثناء إرسال البلاغ. لم يتم تسجيل البلاغ.',
    };
  }
}

/**
 * Locally blocks a visitor on the authenticated owner's specified card ONLY
 * via `block_car_visitor_by_card_owner`. Never performs any global block.
 */
export async function executeBlockCarVisitorByCardOwner(
  client: DatabaseRpcClientLike | null,
  input: BlockCarVisitorInput
): Promise<ServiceResult<void>> {
  const cardId = (input.cardId ?? '').trim();
  const visitorDeviceId = (input.visitorDeviceId ?? '').trim();
  const rawReason = typeof input.reason === 'string' ? input.reason.trim() : '';

  if (!cardId || !visitorDeviceId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف الكارت أو الزائر غير مكتمل لتنفيذ الحظر المحلي.',
    };
  }

  if (rawReason.length > MAX_VISITOR_BLOCK_REASON_LENGTH) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `سبب الحظر يجب ألا يتجاوز ${MAX_VISITOR_BLOCK_REASON_LENGTH} حرفًا.`,
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('block_car_visitor_by_card_owner', {
      p_card_id: cardId,
      p_visitor_device_id: visitorDeviceId,
      p_reason: rawReason.length > 0 ? rawReason : null,
    });

    if (error) {
      const mapped = mapRpcError(
        error.code,
        error.message,
        'حظر الزائر على هذا الكارت'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (unwrapped) {
      const payloadError = extractFailureFromPayload(
        unwrapped,
        'حظر الزائر على هذا الكارت'
      );
      if (payloadError) {
        return {
          ok: false,
          errorCode: payloadError.errorCode,
          message: payloadError.message,
        };
      }
    }

    return {
      ok: true,
      message: 'تم حظر الزائر على هذا الكارت فقط بنجاح. لن يؤثر ذلك على كروتك الأخرى.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم لتنفيذ الحظر المحلي على هذا الكارت.',
    };
  }
}

/**
 * Extracts strictly display-safe fields from `list_my_active_car_visitor_blocks`.
 * Never reads or propagates visitor_key_hash, network_hash, device_metadata,
 * lifted_by_admin_id, or any global block fields.
 */
export function normalizeCarCardVisitorBlockRow(
  raw: unknown,
  expectedCardId?: string
): CarCardVisitorBlock | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const blockId = asNonEmptyString(raw.block_id) ?? asNonEmptyString(raw.id);
  const cardId = asNonEmptyString(raw.card_id);
  const visitorDeviceId = asNonEmptyString(raw.visitor_device_id);
  const rawStatus = (asNonEmptyString(raw.status) ?? '').toLowerCase();
  const createdAt = asNonEmptyString(raw.created_at);

  if (!blockId || !cardId || !visitorDeviceId || !createdAt) {
    return null;
  }

  if (expectedCardId && cardId !== expectedCardId) {
    return null;
  }

  if (rawStatus !== 'active' && rawStatus !== 'lifted') {
    return null;
  }

  const displayCodeRaw = asNonEmptyString(raw.display_code);
  let displayCode: string | null = null;
  if (displayCodeRaw) {
    const normalized = displayCodeRaw.toUpperCase();
    if (CAR_VISITOR_DISPLAY_CODE_REGEX.test(normalized)) {
      displayCode = normalized;
    }
  }

  return {
    blockId,
    cardId,
    visitorDeviceId,
    displayCode,
    reason: asNullableString(raw.reason),
    status: rawStatus,
    createdAt,
  };
}

/**
 * Lists active local per-card visitor blocks owned by the authenticated user
 * via `list_my_active_car_visitor_blocks(p_card_id)`.
 * Never uses admin RPCs and never reads global block tables.
 */
export async function executeFetchMyActiveCarVisitorBlocks(
  client: DatabaseRpcClientLike | null,
  cardId?: string
): Promise<ServiceResult<CarCardVisitorBlock[]>> {
  const normalizedCardId = cardId ? cardId.trim() : '';

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('list_my_active_car_visitor_blocks', {
      p_card_id: normalizedCardId.length > 0 ? normalizedCardId : null,
    });

    if (error) {
      const code = (error.code ?? '').toUpperCase();
      const message = (error.message ?? '').toLowerCase();

      if (
        code === 'PGRST202' ||
        code === '42883' ||
        message.includes('could not find the function') ||
        (message.includes('function') && message.includes('does not exist'))
      ) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message:
            'دالة جلب الزوار المحظورين (list_my_active_car_visitor_blocks) غير متاحة بعد على قاعدة البيانات. يرجى تطبيق ملف Migration المخصّص أولًا.',
        };
      }

      const mapped = mapRpcError(
        error.code,
        error.message,
        'جلب قائمة الزوار المحظورين محليًا'
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    const blocks: CarCardVisitorBlock[] = [];
    for (const row of rows) {
      const parsed = normalizeCarCardVisitorBlockRow(
        row,
        normalizedCardId.length > 0 ? normalizedCardId : undefined
      );
      if (parsed && parsed.status === 'active') {
        blocks.push(parsed);
      }
    }

    blocks.sort(
      (a, b) => parseTimestampMsSafe(b.createdAt) - parseTimestampMsSafe(a.createdAt)
    );

    return {
      ok: true,
      data: blocks,
      message:
        blocks.length === 0
          ? 'لا يوجد زوار محظورون حاليًا.'
          : 'تم جلب قائمة الزوار المحظورين محليًا بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم أثناء جلب حالة الحظر المحلية.',
    };
  }
}

/**
 * Lifts a SINGLE active local per-card visitor block via
 * `lift_car_visitor_block_by_card_owner(p_block_id)`.
 * Never affects other cards or global blocks, and never sets `lifted_by_admin_id`.
 */
export async function executeLiftCarVisitorBlock(
  client: DatabaseRpcClientLike | null,
  blockId: string
): Promise<ServiceResult<LiftCarVisitorBlockResult>> {
  const normalizedBlockId = blockId.trim();
  if (!normalizedBlockId) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'معرّف سجل الحظر مطلوب لفك الحظر المحلي.',
    };
  }

  const authCheck = await ensureAuthenticatedRpcClient(client);
  if (!authCheck.ok || !client) {
    return {
      ok: false,
      errorCode: authCheck.errorCode,
      message: authCheck.message,
    };
  }

  try {
    const { data, error } = await client.rpc('lift_car_visitor_block_by_card_owner', {
      p_block_id: normalizedBlockId,
    });

    if (error) {
      const code = (error.code ?? '').toUpperCase();
      const message = (error.message ?? '').toLowerCase();

      if (
        code === 'PGRST202' ||
        code === '42883' ||
        message.includes('could not find the function') ||
        (message.includes('function') && message.includes('does not exist'))
      ) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message:
            'دالة فك الحظر المحلي (lift_car_visitor_block_by_card_owner) غير متاحة بعد على قاعدة البيانات. يرجى تطبيق ملف Migration المخصّص أولًا.',
        };
      }

      const mapped = mapRpcError(error.code, error.message, 'فك الحظر المحلي عن الزائر');
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    const unwrapped = unwrapRpcPayload(data);
    if (!unwrapped) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم تحديث حالة فك الحظر المحلي.',
      };
    }

    const payloadError = extractFailureFromPayload(unwrapped, 'فك الحظر المحلي عن الزائر');
    if (payloadError) {
      return {
        ok: false,
        errorCode: payloadError.errorCode,
        message: payloadError.message,
      };
    }

    const returnedBlockId = asNonEmptyString(unwrapped.block_id) ?? normalizedBlockId;
    const cardId = asNonEmptyString(unwrapped.card_id);
    const visitorDeviceId = asNonEmptyString(unwrapped.visitor_device_id);
    const status = (asNonEmptyString(unwrapped.status) ?? '').toLowerCase();
    const liftedAt = asNonEmptyString(unwrapped.lifted_at);

    if (!cardId || !visitorDeviceId || status !== 'lifted' || !liftedAt) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة الخادم لفك الحظر المحلي غير مكتملة.',
      };
    }

    return {
      ok: true,
      data: {
        blockId: returnedBlockId,
        cardId,
        visitorDeviceId,
        status: 'lifted',
        liftedAt,
      },
      message: 'تم فك الحظر المحلي عن هذا الكارت فقط بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'RPC_ERROR',
      message: 'تعذر الاتصال بالخادم أثناء فك الحظر المحلي.',
    };
  }
}

/**
 * Supabase Database Repository (`get_my_cards`, reservation, activation, lifecycle RPCs,
 * owner-scoped `qr_card_notification_preferences`, and car visitor management RPCs).
 * Never queries protected card tables (`qr_cards`, `card_activations`, `services`) directly.
 */
class SupabaseDatabaseService implements DatabaseServicePort {
  get isConfigured(): boolean {
    return supabaseConfigStatus.isConfigured && supabase !== null;
  }

  async fetchOwnedCards(): Promise<ServiceResult<QrCard[]>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
      };
    }

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return {
          ok: false,
          errorCode: 'INVALID_CREDENTIALS',
          message: 'لا توجد جلسة مستخدم صالحة لجلب الكروت.',
        };
      }

      const { data, error } = await supabase.rpc('get_my_cards');

      if (error) {
        if (isNetworkErrorMessage(error.message)) {
          return {
            ok: false,
            errorCode: 'NETWORK_ERROR',
            message: 'تعذر الاتصال بالخادم لجلب الكروت. تحقق من اتصال الإنترنت وحاول مرة أخرى.',
          };
        }

        const lower = error.message.toLowerCase();
        if (
          error.code === '42501' ||
          lower.includes('permission denied') ||
          lower.includes('insufficient_privilege')
        ) {
          return {
            ok: false,
            errorCode: 'RPC_ACCESS_DENIED',
            message: 'تعذر جلب الكروت بسبب صلاحيات التنفيذ على الخادم.',
          };
        }

        return {
          ok: false,
          errorCode: 'RPC_ERROR',
          message: 'تعذر جلب قائمة الكروت من الخادم حاليًا. يرجى المحاولة مرة أخرى.',
        };
      }

      if (data === null || data === undefined || !Array.isArray(data)) {
        return {
          ok: false,
          errorCode: 'RPC_INVALID_RESPONSE',
          message: 'استجابة غير متوقعة من الخادم أثناء جلب قائمة الكروت.',
        };
      }

      const mappedCards: QrCard[] = [];
      for (const item of data) {
        const mapped = mapRpcRowToQrCard(item);
        if (!mapped) {
          return {
            ok: false,
            errorCode: 'RPC_INVALID_RESPONSE',
            message: 'بيانات الكروت المستلمة من الخادم غير مكتملة أو غير صالحة.',
          };
        }
        // Defensively exclude transferred/relinquished cards even if a legacy DB RPC returned them
        if (mapped.status === 'transferred' || mapped.status === 'relinquished') {
          continue;
        }
        mappedCards.push(mapped);
      }

      const cardsMissingPrefs = mappedCards
        .filter((card) => !card.notificationPreferences?.hasSavedRecord)
        .map((card) => card.id);

      let finalCards = mappedCards;
      if (cardsMissingPrefs.length > 0) {
        const prefsResult = await this.fetchCardNotificationPreferences(cardsMissingPrefs);
        if (prefsResult.ok && prefsResult.data) {
          const prefsByCardId = prefsResult.data;
          finalCards = mappedCards.map((card) => {
            const dbPrefs = prefsByCardId[card.id];
            if (!dbPrefs) {
              return card;
            }
            return {
              ...card,
              notificationPreferences: dbPrefs,
              settings: {
                ...card.settings,
                notifyOnScan: dbPrefs.notifyOnQrScan,
                notifyOnVisitorAlert: dbPrefs.notifyOnVisitorAlert,
                preferencesSyncedFromDb: dbPrefs.hasSavedRecord,
              },
            };
          });
        } else {
          console.warn('[databaseService] Could not fetch card notification preferences', {
            errorCode: prefsResult.errorCode,
          });
        }
      }

      return {
        ok: true,
        data: finalCards,
        message:
          finalCards.length === 0
            ? 'لا توجد كروت مفعّلة في حسابك حاليًا.'
            : 'تم جلب الكروت بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بقاعدة البيانات لجلب الكروت.',
      };
    }
  }

  async fetchOwnedCardById(cardId: string): Promise<ServiceResult<QrCard | null>> {
    const result = await this.fetchOwnedCards();
    if (!result.ok) {
      return {
        ok: false,
        data: null,
        errorCode: result.errorCode,
        message: result.message,
      };
    }

    const found = (result.data ?? []).find((card) => card.id === cardId) ?? null;
    return {
      ok: true,
      data: found,
      message: found ? 'تم جلب بيانات الكارت.' : 'لم يتم العثور على الكارت المطلوب.',
    };
  }

  async reserveCardByQrToken(qrToken: string): Promise<ServiceResult<CardReservation>> {
    return executeReserveCardByQrToken(
      supabase as unknown as DatabaseRpcClientLike | null,
      qrToken
    );
  }

  async releaseCardReservation(
    cardId: string,
    reservationId: string
  ): Promise<ServiceResult<void>> {
    return executeReleaseCardReservation(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      reservationId
    );
  }

  async completeCarCardActivation(
    cardId: string,
    reservationId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>> {
    return executeCompleteCarCardActivation(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      reservationId,
      profile,
      () => this.fetchOwnedCards()
    );
  }

  async updateCarVehicleProfile(
    cardId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>> {
    return executeUpdateCarVehicleProfile(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      profile,
      () => this.fetchOwnedCards()
    );
  }

  async fetchCarAlertTypes(): Promise<ServiceResult<CarAlertTypeCatalogItem[]>> {
    return executeFetchCarAlertTypes(
      supabase as unknown as CarAlertTypesClientLike | null
    );
  }

  async completeCarCardActivationV2(
    cardId: string,
    reservationId: string,
    profile: CarVehicleProfileInput,
    allowedAlertTypeKeys?: string[]
  ): Promise<ServiceResult<QrCard>> {
    return executeCompleteCarCardActivationV2(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      reservationId,
      profile,
      () => this.fetchOwnedCards(),
      allowedAlertTypeKeys
    );
  }

  async updateCarVehicleProfileV2(
    cardId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>> {
    return executeUpdateCarVehicleProfileV2(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      profile,
      () => this.fetchOwnedCards()
    );
  }

  async saveCarAlertPreferences(
    cardId: string,
    enabledAlertTypeKeys: string[],
    allowedAlertTypeKeys?: string[]
  ): Promise<ServiceResult<string[]>> {
    return executeSaveCarAlertPreferences(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      enabledAlertTypeKeys,
      allowedAlertTypeKeys
    );
  }

  async completePersonalCardActivationV1(
    cardId: string,
    reservationId: string,
    profile: PersonalCardProfileInput
  ): Promise<ServiceResult<QrCard>> {
    return executeCompletePersonalCardActivationV1(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      reservationId,
      profile,
      () => this.fetchOwnedCards()
    );
  }

  async fetchPersonalCardProfile(
    cardId: string
  ): Promise<ServiceResult<PersonalCardProfile | null>> {
    return executeFetchPersonalCardProfile(
      supabase as unknown as PersonalCardProfilesClientLike | null,
      cardId
    );
  }

  async updatePersonalCardProfile(
    cardId: string,
    profileId: string,
    profile: PersonalCardProfileInput
  ): Promise<ServiceResult<PersonalCardProfile>> {
    return executeUpdatePersonalCardProfile(
      supabase as unknown as PersonalCardProfilesClientLike | null,
      cardId,
      profileId,
      profile
    );
  }

  async pauseOwnedCard(cardId: string): Promise<ServiceResult<QrCard>> {
    return executeCardLifecycleAction(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      'pause',
      () => this.fetchOwnedCards()
    );
  }

  async resumeOwnedCard(cardId: string): Promise<ServiceResult<QrCard>> {
    return executeCardLifecycleAction(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      'resume',
      () => this.fetchOwnedCards()
    );
  }

  async deactivateOwnedCard(cardId: string): Promise<ServiceResult<QrCard>> {
    return executeCardLifecycleAction(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      'deactivate',
      () => this.fetchOwnedCards()
    );
  }

  async relinquishOwnedCard(cardId: string): Promise<ServiceResult<void>> {
    return executeCardLifecycleAction(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId,
      'relinquish',
      () => this.fetchOwnedCards()
    );
  }

  async fetchCardNotificationPreferences(
    cardIds: string[]
  ): Promise<ServiceResult<Record<string, CardNotificationPreferences>>> {
    return executeFetchCardNotificationPreferences(
      supabase as unknown as CardNotificationPreferencesClientLike | null,
      cardIds
    );
  }

  async saveCardNotificationPreferences(
    cardId: string,
    preferences: CardNotificationPreferencesInput
  ): Promise<ServiceResult<CardNotificationPreferences>> {
    return executeSaveCardNotificationPreferences(
      supabase as unknown as CardNotificationPreferencesClientLike | null,
      cardId,
      preferences,
      async (targetCardId, currentUserId) => {
        if (!supabase) {
          return {
            ok: false,
            errorCode: 'ENV_NOT_CONFIGURED',
            message: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.',
          };
        }
        const { data: rpcData, error: rpcError } = await supabase.rpc('get_my_cards');
        if (rpcError || !Array.isArray(rpcData)) {
          return {
            ok: false,
            errorCode: 'RPC_ERROR',
            message: 'تعذر التحقق من ملكية الكارت عبر الخادم قبل حفظ التفضيلات.',
          };
        }
        const ownsCard = rpcData.some((row) => {
          const mapped = mapRpcRowToQrCard(row);
          if (!mapped || mapped.id !== targetCardId) return false;
          if (
            mapped.notificationPreferences?.ownerUserId &&
            mapped.notificationPreferences.ownerUserId !== currentUserId
          ) {
            return false;
          }
          return mapped.status !== 'transferred' && mapped.status !== 'relinquished';
        });
        return {
          ok: true,
          data: ownsCard,
          message: ownsCard ? 'تم التحقق من ملكية الكارت.' : 'الكارت غير مملوك للحساب الحالي.',
        };
      }
    );
  }

  async fetchCarVisitorAlerts(cardId: string): Promise<ServiceResult<CarVisitorAlert[]>> {
    return executeFetchCarVisitorAlerts(
      supabase as unknown as CarVisitorAlertsClientLike | null,
      cardId
    );
  }

  async fetchCarAlertVisitorSummary(
    alertId: string
  ): Promise<ServiceResult<CarAlertVisitorSummary>> {
    return executeFetchCarAlertVisitorSummary(
      supabase as unknown as DatabaseRpcClientLike | null,
      alertId
    );
  }

  async fetchCarAlertVisitorDisplayCode(
    alertId: string
  ): Promise<ServiceResult<CarAlertVisitorDisplayCode>> {
    return executeFetchCarAlertVisitorDisplayCode(
      supabase as unknown as DatabaseRpcClientLike | null,
      alertId
    );
  }

  async submitCarVisitorReport(
    input: SubmitCarVisitorReportInput
  ): Promise<ServiceResult<void>> {
    return executeSubmitCarVisitorReport(
      supabase as unknown as DatabaseRpcClientLike | null,
      input
    );
  }

  async blockCarVisitorByCardOwner(
    input: BlockCarVisitorInput
  ): Promise<ServiceResult<void>> {
    return executeBlockCarVisitorByCardOwner(
      supabase as unknown as DatabaseRpcClientLike | null,
      input
    );
  }

  async fetchMyActiveCarVisitorBlocks(
    cardId?: string
  ): Promise<ServiceResult<CarCardVisitorBlock[]>> {
    return executeFetchMyActiveCarVisitorBlocks(
      supabase as unknown as DatabaseRpcClientLike | null,
      cardId
    );
  }

  async liftCarVisitorBlock(
    blockId: string
  ): Promise<ServiceResult<LiftCarVisitorBlockResult>> {
    return executeLiftCarVisitorBlock(
      supabase as unknown as DatabaseRpcClientLike | null,
      blockId
    );
  }
}

export const databaseService: DatabaseServicePort = new SupabaseDatabaseService();
