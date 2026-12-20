import type {
  BlockCarVisitorInput,
  CardNotificationPreferences,
  CardNotificationPreferencesInput,
  CardReservation,
  CardTypeId,
  CarAlertTypeCatalogItem,
  CarAlertVisitorDisplayCode,
  CarAlertVisitorSummary,
  CarCardVisitorBlock,
  CarVehicleProfileInput,
  CarVisitorAlert,
  LiftCarVisitorBlockResult,
  PersonalCardProfile,
  PersonalCardProfileInput,
  QrCard,
  SubmitCarVisitorReportInput,
} from './card.types';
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
  | 'MIGRATION_REQUIRED'
  | 'EDGE_FUNCTION_NOT_DEPLOYED'
  | 'SCHEMA_VERIFICATION_REQUIRED'
  | 'INVALID_INPUT'
  | 'INVALID_QR_TOKEN'
  | 'CARD_UNAVAILABLE'
  | 'RESERVATION_EXPIRED'
  | 'RESERVATION_CONFLICT'
  | 'UNAUTHENTICATED'
  | 'OAUTH_CANCELLED'
  | 'OAUTH_ERROR'
  | 'OTP_REQUIRED'
  | 'CAMERA_UNAVAILABLE'
  | 'UNKNOWN';

export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: ServiceErrorCode;
  requiresEmailConfirmation?: boolean;
  requiresVerification?: boolean;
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
  futureSchemaNoteAr: string;
  isAvailableInPhase0: boolean;
}

export interface AuthSessionSnapshot {
  status: 'authenticated' | 'unauthenticated' | 'inactive_account' | 'connection_error';
  user: UserProfile | null;
  errorCode?: ServiceErrorCode;
  message?: string;
}

export interface OwnerNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  cardId?: string | null;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
}

export interface AuthServicePort {
  readonly isConfigured: boolean;
  readonly configErrorMessage: string | null;
  getCurrentSessionState(): Promise<AuthSessionSnapshot>;
  subscribeToAuthChanges(callback: (snapshot: AuthSessionSnapshot) => void): () => void;
  signIn(payload: LoginPayload): Promise<ServiceResult<UserProfile>>;
  signInWithGoogle(): Promise<ServiceResult<{ redirected: boolean }>>;
  handleOAuthCallbackUrl(url: string): Promise<ServiceResult<UserProfile>>;
  signUp(payload: RegisterPayload): Promise<ServiceResult<UserProfile>>;
  requestPasswordReset(payload: ForgotPasswordPayload): Promise<ServiceResult<void>>;
  updateDisplayName(displayName: string): Promise<ServiceResult<UserProfile>>;
  updatePhoneNumber(phoneE164: string): Promise<ServiceResult<UserProfile>>;
  deleteAccountPermanently(payload: {
    confirmation: string;
    password?: string;
  }): Promise<ServiceResult<void>>;
  signOut(): Promise<ServiceResult<void>>;
}

export interface DatabaseServicePort {
  readonly isConfigured: boolean;
  fetchOwnedCards(): Promise<ServiceResult<QrCard[]>>;
  fetchOwnedCardById(cardId: string): Promise<ServiceResult<QrCard | null>>;
  reserveCardByQrToken(qrToken: string): Promise<ServiceResult<CardReservation>>;
  releaseCardReservation(cardId: string, reservationId: string): Promise<ServiceResult<void>>;
  completeCarCardActivation(
    cardId: string,
    reservationId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>>;
  updateCarVehicleProfile(
    cardId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>>;
  fetchCarAlertTypes(): Promise<ServiceResult<CarAlertTypeCatalogItem[]>>;
  completeCarCardActivationV2(
    cardId: string,
    reservationId: string,
    profile: CarVehicleProfileInput,
    allowedAlertTypeKeys?: string[]
  ): Promise<ServiceResult<QrCard>>;
  updateCarVehicleProfileV2(
    cardId: string,
    profile: CarVehicleProfileInput
  ): Promise<ServiceResult<QrCard>>;
  saveCarAlertPreferences(
    cardId: string,
    enabledAlertTypeKeys: string[],
    allowedAlertTypeKeys?: string[]
  ): Promise<ServiceResult<string[]>>;
  completePersonalCardActivationV1(
    cardId: string,
    reservationId: string,
    profile: PersonalCardProfileInput
  ): Promise<ServiceResult<QrCard>>;
  fetchPersonalCardProfile(
    cardId: string
  ): Promise<ServiceResult<PersonalCardProfile | null>>;
  updatePersonalCardProfile(
    cardId: string,
    profileId: string,
    profile: PersonalCardProfileInput
  ): Promise<ServiceResult<PersonalCardProfile>>;
  pauseOwnedCard(cardId: string): Promise<ServiceResult<QrCard>>;
  resumeOwnedCard(cardId: string): Promise<ServiceResult<QrCard>>;
  deactivateOwnedCard(cardId: string): Promise<ServiceResult<QrCard>>;
  relinquishOwnedCard(cardId: string): Promise<ServiceResult<void>>;
  fetchCardNotificationPreferences(
    cardIds: string[]
  ): Promise<ServiceResult<Record<string, CardNotificationPreferences>>>;
  saveCardNotificationPreferences(
    cardId: string,
    preferences: CardNotificationPreferencesInput
  ): Promise<ServiceResult<CardNotificationPreferences>>;
  fetchCarVisitorAlerts(cardId: string): Promise<ServiceResult<CarVisitorAlert[]>>;
  fetchCarAlertVisitorSummary(
    alertId: string
  ): Promise<ServiceResult<CarAlertVisitorSummary>>;
  fetchCarAlertVisitorDisplayCode(
    alertId: string
  ): Promise<ServiceResult<CarAlertVisitorDisplayCode>>;
  submitCarVisitorReport(
    input: SubmitCarVisitorReportInput
  ): Promise<ServiceResult<void>>;
  blockCarVisitorByCardOwner(
    input: BlockCarVisitorInput
  ): Promise<ServiceResult<void>>;
  fetchMyActiveCarVisitorBlocks(
    cardId?: string
  ): Promise<ServiceResult<CarCardVisitorBlock[]>>;
  liftCarVisitorBlock(
    blockId: string
  ): Promise<ServiceResult<LiftCarVisitorBlockResult>>;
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
