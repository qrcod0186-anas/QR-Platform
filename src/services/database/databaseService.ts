import type { CardStatus, QrCard, VehicleProfile } from '../../types/card.types';
import type { DatabaseServicePort, ServiceResult } from '../../types/service.types';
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
  const cardId = asNonEmptyString(row.card_id);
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
    isDemoData: false,
  };
}

/**
 * Supabase Database Repository (Phase 1 / get_my_cards RPC).
 * Uses `public.get_my_cards()` exclusively with auth.uid() enforced inside the RPC.
 * Never passes user_id from client and never queries protected tables directly.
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

  async activateCardByQrIdentity(_qrIdentity: string): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'تفعيل كروت QR خارج نطاق هذه المرحلة وسيتم تنفيذه في المرحلة المخصصة له.',
    };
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
