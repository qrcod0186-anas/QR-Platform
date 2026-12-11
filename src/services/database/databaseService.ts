import type { QrCard } from '../../types/card.types';
import type { DatabaseServicePort, ServiceResult } from '../../types/service.types';

/**
 * Disconnected database repository adapter for Phase 0.
 * Keeps database contracts strictly separated from UI components and local demo data.
 */
class DisconnectedDatabaseService implements DatabaseServicePort {
  readonly isConnected = false;

  async fetchUserCards(_userId: string): Promise<ServiceResult<QrCard[]>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'قاعدة البيانات غير متصلة في المرحلة صفر.',
    };
  }

  async fetchCardById(_cardId: string): Promise<ServiceResult<QrCard | null>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'قاعدة البيانات غير متصلة في المرحلة صفر.',
    };
  }

  async activateCardByQrIdentity(_qrIdentity: string): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'تفعيل الكروت عبر الخادم غير متصل في المرحلة صفر.',
    };
  }

  async updateCardSettings(
    _cardId: string,
    _settings: Partial<QrCard['settings']>
  ): Promise<ServiceResult<QrCard>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message: 'حفظ الإعدادات على الخادم غير متصل في المرحلة صفر.',
    };
  }
}

export const databaseService: DatabaseServicePort = new DisconnectedDatabaseService();
