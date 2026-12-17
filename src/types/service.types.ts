import type { CardTypeId, QrCard } from './card.types';
import type {
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from './user.types';

export type ServiceErrorCode =
  | 'BACKEND_NOT_CONNECTED'
  | 'ENV_NOT_CONFIGURED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_ALREADY_EXISTS'
  | 'EMAIL_NOT_CONFIRMED'
  | 'PROFILE_NOT_FOUND'
  | 'PROFILE_ACCESS_DENIED'
  | 'PROFILE_QUERY_ERROR'
  | 'ACCOUNT_INACTIVE'
  | 'NETWORK_ERROR'
  | 'RPC_ACCESS_DENIED'
  | 'RPC_ERROR'
  | 'RPC_INVALID_RESPONSE'
  | 'SCHEMA_VERIFICATION_REQUIRED'
  | 'INVALID_INPUT'
  | 'INVALID_QR_TOKEN'
  | 'CARD_UNAVAILABLE'
  | 'UNAUTHENTICATED'
  | 'CAMERA_UNAVAILABLE'
  | 'UNKNOWN';

export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: ServiceErrorCode;
  requiresEmailConfirmation?: boolean;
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

export interface AuthSessionSnapshot {
  status: 'authenticated' | 'unauthenticated' | 'inactive_account' | 'connection_error';
  user: UserProfile | null;
  errorCode?: ServiceErrorCode;
  message?: string;
}

export interface AuthServicePort {
  readonly isConfigured: boolean;
  readonly configErrorMessage: string | null;
  getCurrentSessionState(): Promise<AuthSessionSnapshot>;
  subscribeToAuthChanges(callback: (snapshot: AuthSessionSnapshot) => void): () => void;
  signIn(payload: LoginPayload): Promise<ServiceResult<UserProfile>>;
  signUp(payload: RegisterPayload): Promise<ServiceResult<UserProfile>>;
  requestPasswordReset(payload: ForgotPasswordPayload): Promise<ServiceResult<void>>;
  signOut(): Promise<ServiceResult<void>>;
}

export interface DatabaseServicePort {
  readonly isConfigured: boolean;
  /** Fetches cards owned by the currently authenticated user via auth.uid() and RLS */
  fetchOwnedCards(): Promise<ServiceResult<QrCard[]>>;
  fetchOwnedCardById(cardId: string): Promise<ServiceResult<QrCard | null>>;
  activateCardByQrToken(qrToken: string): Promise<ServiceResult<QrCard>>;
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

export type ScannerStatus =
  | 'idle'
  | 'requesting_permission'
  | 'scanning'
  | 'no_code_yet'
  | 'detected'
  | 'permission_denied'
  | 'no_device'
  | 'unsupported'
  | 'error';

export interface DevicePlatformPort {
  readonly runtime: 'web' | 'capacitor_android';
  checkCameraSupport(): Promise<CameraAvailability>;
  canTriggerHaptics(): boolean;
  triggerLightImpact(): void;
}
