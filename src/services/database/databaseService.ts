import type { QrCard } from '../../types/card.types';
import type { DatabaseServicePort, ServiceResult } from '../../types/service.types';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

/**
 * Supabase Database Repository (Phase 1).
 * Uses auth.uid() & RLS — never accepts a userId argument from the client UI.
 *
 * NOTE: Direct PostgREST joins across `qr_cards`, `card_activations`, and `services`
 * are intentionally paused until the live DEV database columns, foreign-key relations,
 * and status enum values are verified against the project schema without guessing.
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

      // Paused safely without modifying database or guessing unverified column/relation names
      // across `qr_cards`, `card_activations`, and `services`.
      return {
        ok: false,
        data: [],
        errorCode: 'SCHEMA_VERIFICATION_REQUIRED',
        message:
          'تم إيقاف جلب الكروت مؤقتًا لأن أسماء الأعمدة والعلاقات الفعلية وحالات الكروت بين الجداول (qr_cards، card_activations، services) لم يتم التحقق منها بعد من مخطط قاعدة البيانات الفعلي.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بقاعدة البيانات لجلب الكروت.',
      };
    }
  }

  async fetchOwnedCardById(_cardId: string): Promise<ServiceResult<QrCard | null>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
      };
    }

    return {
      ok: false,
      data: null,
      errorCode: 'SCHEMA_VERIFICATION_REQUIRED',
      message:
        'جلب تفاصيل الكارت من قاعدة البيانات متوقف مؤقتًا لحين التحقق من بنية العلاقات بين الجداول.',
    };
  }

  async activateCardByQrIdentity(_qrIdentity: string): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'تفعيل كروت QR خارج نطاق المرحلة الأولى وسيتم تنفيذه في المرحلة المخصصة له.',
    };
  }

  async updateCardSettings(
    _cardId: string,
    _settings: Partial<QrCard['settings']>
  ): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'تعديل إعدادات الكارت على الخادم خارج نطاق المرحلة الأولى.',
    };
  }
}

export const databaseService: DatabaseServicePort = new SupabaseDatabaseService();
