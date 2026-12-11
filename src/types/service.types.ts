import type { CardTypeId, QrCard } from './card.types';
import type {
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from './user.types';

export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: 'BACKEND_NOT_CONNECTED' | 'INVALID_INPUT' | 'CAMERA_UNAVAILABLE' | 'UNKNOWN';
  message: string;
}

export interface CardServiceDefinition {
  typeId: CardTypeId;
  titleAr: string;
  shortDescriptionAr: string;
  categoryLabelAr: string;
  iconName: 'car' | 'smartphone' | 'id-card' | 'utensils' | 'layers';
  accentClass: string;
  surfaceTintClass: string;
  /** Phase 0 note explaining future independent field schema without rendering final forms */
  futureSchemaNoteAr: string;
  isAvailableInPhase0: boolean;
}

export interface AuthServicePort {
  readonly isConnected: boolean;
  signIn(payload: LoginPayload): Promise<ServiceResult<UserProfile>>;
  signUp(payload: RegisterPayload): Promise<ServiceResult<UserProfile>>;
  requestPasswordReset(payload: ForgotPasswordPayload): Promise<ServiceResult<void>>;
  signOut(): Promise<ServiceResult<void>>;
}

export interface DatabaseServicePort {
  readonly isConnected: boolean;
  fetchUserCards(userId: string): Promise<ServiceResult<QrCard[]>>;
  fetchCardById(cardId: string): Promise<ServiceResult<QrCard | null>>;
  activateCardByQrIdentity(qrIdentity: string): Promise<ServiceResult<QrCard>>;
  updateCardSettings(
    cardId: string,
    settings: Partial<QrCard['settings']>
  ): Promise<ServiceResult<QrCard>>;
}

export type CameraAvailability =
  | 'checking'
  | 'available'
  | 'permission_denied'
  | 'unsupported'
  | 'no_device';

export interface DevicePlatformPort {
  readonly runtime: 'web' | 'capacitor_android_pending';
  checkCameraSupport(): Promise<CameraAvailability>;
  canTriggerHaptics(): boolean;
  triggerLightImpact(): void;
}
