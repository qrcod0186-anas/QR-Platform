import type { AuthServicePort, ServiceResult } from '../../types/service.types';
import type {
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from '../../types/user.types';

/**
 * Disconnected authentication adapter for Phase 0.
 * Intentionally unlinked from any backend or database until the auth integration phase.
 */
class DisconnectedAuthService implements AuthServicePort {
  readonly isConnected = false;

  async signIn(_payload: LoginPayload): Promise<ServiceResult<UserProfile>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message:
        'خدمة المصادقة غير متصلة في المرحلة صفر. هذه الواجهة مجهزة للربط الآمن في مرحلة التكامل الخلفي.',
    };
  }

  async signUp(_payload: RegisterPayload): Promise<ServiceResult<UserProfile>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message:
        'خدمة إنشاء الحسابات غير متصلة في المرحلة صفر. سيتم تفعيل التسجيل عند ربط طبقة المصادقة.',
    };
  }

  async requestPasswordReset(_payload: ForgotPasswordPayload): Promise<ServiceResult<void>> {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONNECTED',
      message:
        'خدمة استعادة كلمة المرور غير متصلة في المرحلة صفر. يمكنك استخدام وضع المعاينة المحلية لتصفح واجهات التطبيق.',
    };
  }

  async signOut(): Promise<ServiceResult<void>> {
    return {
      ok: true,
      message: 'تم الخروج من وضع المعاينة المحلية.',
    };
  }
}

export const authService: AuthServicePort = new DisconnectedAuthService();
