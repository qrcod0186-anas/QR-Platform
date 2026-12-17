import type { SupabaseClient } from '@supabase/supabase-js';
import type { CardStatus, QrCard, VehicleProfile } from '../../types/card.types';
import type { DatabaseServicePort, ServiceErrorCode, ServiceResult } from '../../types/service.types';
import { extractQrToken } from '../../utils/validators';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

interface RpcVehicleProfileRow {
  vehicle_label?: unknown;
  vehicle_color?: unknown;
  plate_hint?: unknown;
  show_owner_name?: unknown;
  show_vehicle_label?: unknown;
  show_vehicle_color?: unknown;
  show_plate_hint?: unknown;
  show_phone?: unknown;
}

interface RpcMyCardRow {
  card_id?: unknown;
  id?: unknown;
  serial_number?: unknown;
  status?: unknown;
  produced_at?: unknown;
  activated_at?: unknown;
  service_id?: unknown;
  service_code?: unknown;
  service_name_ar?: unknown;
  service_name_en?: unknown;
  vehicle_profile?: unknown;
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

function parseVehicleProfile(raw: unknown): VehicleProfile | null {
  if (raw === null || raw === undefined || !isPlainRecord(raw)) {
    return null;
  }

  const row = raw as RpcVehicleProfileRow;
  return {
    vehicleLabel: asNullableString(row.vehicle_label),
    vehicleColor: asNullableString(row.vehicle_color),
    plateHint: asNullableString(row.plate_hint),
    showOwnerName: asBoolean(row.show_owner_name, false),
    showVehicleLabel: asBoolean(row.show_vehicle_label, false),
    showVehicleColor: asBoolean(row.show_vehicle_color, false),
    showPlateHint: asBoolean(row.show_plate_hint, false),
    showPhone: asBoolean(row.show_phone, false),
  };
}

function mapRpcRowToQrCard(raw: unknown): QrCard | null {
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

  const normalizedType = serviceCode === 'car' ? 'vehicle' : serviceCode;
  const cardTitle =
    vehicleProfile?.vehicleLabel ?? serviceNameAr ?? serviceNameEn ?? `كارت ${serialNumber}`;

  const createdAt = activatedAt ?? producedAt ?? new Date(0).toISOString();

  return {
    id: cardId,
    serialNumber,
    type: normalizedType,
    title: cardTitle,
    status: rawStatus as CardStatus,
    createdAt,
    producedAt,
    activatedAt,
    serviceId,
    serviceCode,
    serviceNameAr,
    serviceNameEn,
    vehicleProfile,
    serviceSchemaStatus: vehicleProfile ? 'configured' : 'pending_schema',
    settings: {
      publicPageEnabled: rawStatus === 'active',
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
  };
}

function mapActivateRpcFailure(
  errorCodeRaw: string | undefined,
  messageRaw: string | undefined
): { errorCode: ServiceErrorCode; message: string } {
  const code = (errorCodeRaw ?? '').toUpperCase();
  const message = (messageRaw ?? '').toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بالخادم لتفعيل الكارت. تحقق من اتصال الإنترنت وحاول مرة أخرى.',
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
      message: 'يجب تسجيل الدخول بحساب صالح أولًا قبل تفعيل الكارت.',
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
      message: 'حسابك غير نشط حاليًا. لا يمكن تفعيل الكروت إلا من حساب نشط.',
    };
  }

  if (
    code === '42501' ||
    message.includes('permission denied') ||
    message.includes('insufficient_privilege') ||
    message.includes('row-level security')
  ) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'رفض الخادم تنفيذ التفعيل بسبب صلاحيات الحساب أو السياسات الأمنية.',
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
    message.includes('suspended') ||
    message.includes('gifted') ||
    code === '23505'
  ) {
    return {
      errorCode: 'CARD_UNAVAILABLE',
      message: 'هذا الكارت غير متاح للتفعيل أو تم تفعيله مسبقًا.',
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

  return {
    errorCode: 'RPC_ERROR',
    message: 'تعذر تفعيل الكارت عبر الخادم حاليًا. يرجى التحقق من الرمز والمحاولة مرة أخرى.',
  };
}

export interface ActivateCardClientLike {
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

/**
 * Core QR activation workflow invoking `public.activate_card_by_qr(p_qr_token)`.
 * Exported for deterministic unit testing as well as production usage.
 * Never logs or echoes the raw QR token.
 */
export async function executeActivateCardByQrToken(
  client: ActivateCardClientLike | null,
  rawQrInput: string,
  fetchOwnedCardsFn: () => Promise<ServiceResult<QrCard[]>>
): Promise<ServiceResult<QrCard>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message:
        supabaseConfigStatus.message ??
        'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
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
        message: 'يجب تسجيل الدخول بحساب نشط أولًا لتفعيل الكارت.',
      };
    }

    const { data, error } = await client.rpc('activate_card_by_qr', {
      p_qr_token: parsedToken.token,
    });

    if (error) {
      console.error('[databaseService] activate_card_by_qr RPC failed', {
        code: error.code ?? 'UNKNOWN',
      });
      const mappedError = mapActivateRpcFailure(error.code, error.message);
      return {
        ok: false,
        errorCode: mappedError.errorCode,
        message: mappedError.message,
      };
    }

    if (data === null || data === undefined) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'لم يؤكد الخادم تفعيل الكارت (استجابة فارغة غير متوقعة).',
      };
    }

    const unwrapped = Array.isArray(data) ? data[0] : data;
    if (!isPlainRecord(unwrapped)) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة غير متوقعة من الخادم أثناء تفعيل الكارت.',
      };
    }

    if (unwrapped.ok === false || unwrapped.success === false || unwrapped.activated === false) {
      const serverReason =
        asNullableString(unwrapped.error) ??
        asNullableString(unwrapped.code) ??
        asNullableString(unwrapped.reason) ??
        asNullableString(unwrapped.message) ??
        '';
      const mapped = mapActivateRpcFailure(
        asNullableString(unwrapped.error_code) ?? undefined,
        serverReason
      );
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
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
          message: 'تم رفض التفعيل لأن حالة الكارت ليست نشطة.',
        };
      }
      return {
        ok: true,
        data: mappedDirectCard,
        message: 'تم تفعيل الكارت وربطه بحسابك بنجاح.',
      };
    }

    const explicitSuccess =
      unwrapped.ok === true ||
      unwrapped.success === true ||
      unwrapped.activated === true ||
      asNonEmptyString(candidateRecord.status) === 'active';

    const returnedCardId =
      asNonEmptyString(candidateRecord.card_id) ?? asNonEmptyString(candidateRecord.id);
    const returnedSerial = asNonEmptyString(candidateRecord.serial_number);

    if (!explicitSuccess && !returnedCardId) {
      return {
        ok: false,
        errorCode: 'RPC_INVALID_RESPONSE',
        message: 'استجابة الخادم لم تؤكد تفعيل الكارت أو بياناته.',
      };
    }

    // Re-fetch owned cards via get_my_cards() to obtain verified server card data.
    const cardsResult = await fetchOwnedCardsFn();
    if (!cardsResult.ok) {
      return {
        ok: false,
        errorCode: cardsResult.errorCode ?? 'RPC_INVALID_RESPONSE',
        message: 'تعذر التحقق من بيانات الكارت المفعّل عبر قائمة كروتك.',
      };
    }

    const matchedCard = (cardsResult.data ?? []).find(
      (c) =>
        (returnedCardId && c.id === returnedCardId) ||
        (returnedSerial && c.serialNumber === returnedSerial)
    );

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
      message: 'تم تفعيل الكارت وربطه بحسابك بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    console.error('[databaseService] Unexpected exception in activate_card_by_qr', {
      type: err instanceof Error ? err.name : 'UnknownError',
    });
    if (isNetworkErrorMessage(msg)) {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لتفعيل الكارت. تحقق من اتصال الإنترنت.',
      };
    }
    return {
      ok: false,
      errorCode: 'RPC_ERROR',
      message: 'حدث خطأ غير متوقع أثناء تفعيل الكارت. يرجى المحاولة مرة أخرى.',
    };
  }
}

/**
 * Supabase Database Repository (`get_my_cards` & `activate_card_by_qr` RPCs).
 * Never queries protected tables (`qr_cards`, `card_activations`, `services`) directly.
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
        console.error('[databaseService] get_my_cards RPC failed', {
          code: error.code,
          message: error.message,
        });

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
        console.error('[databaseService] get_my_cards returned non-array payload', {
          receivedType: data === null ? 'null' : typeof data,
        });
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
          console.error('[databaseService] Invalid card item received from get_my_cards');
          return {
            ok: false,
            errorCode: 'RPC_INVALID_RESPONSE',
            message: 'بيانات الكروت المستلمة من الخادم غير مكتملة أو غير صالحة.',
          };
        }
        mappedCards.push(mapped);
      }

      return {
        ok: true,
        data: mappedCards,
        message:
          mappedCards.length === 0
            ? 'لا توجد كروت مفعّلة في حسابك حاليًا.'
            : 'تم جلب الكروت بنجاح.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      console.error('[databaseService] Unexpected exception in fetchOwnedCards', {
        message: msg,
      });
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

  async activateCardByQrToken(qrToken: string): Promise<ServiceResult<QrCard>> {
    return executeActivateCardByQrToken(
      supabase as unknown as ActivateCardClientLike | null,
      qrToken,
      () => this.fetchOwnedCards()
    );
  }

  async updateCardSettings(
    _cardId: string,
    _settings: Partial<QrCard['settings']>
  ): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'تعديل إعدادات الكارت على الخادم خارج نطاق هذه المرحلة.',
    };
  }
}

export const databaseService: DatabaseServicePort = new SupabaseDatabaseService();
