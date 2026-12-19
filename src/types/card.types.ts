export type BuiltInCardTypeId =
  | 'vehicle'
  | 'lost_phone'
  | 'personal_card'
  | 'restaurant_menu';

export type CardTypeId = BuiltInCardTypeId | (string & {});

export type CardStatus =
  | 'unactivated'
  | 'pending_activation'
  | 'active'
  | 'user_paused'
  | 'paused'
  | 'admin_suspended'
  | 'suspended'
  | 'deactivated'
  | 'transferred'
  | 'relinquished'
  | 'revoked'
  | 'inactive'
  | 'gifted'
  | (string & {});

export interface CardNotificationPreferences {
  cardId: string;
  ownerUserId?: string;
  notifyOnVisitorAlert: boolean;
  notifyOnQrScan: boolean;
  hasSavedRecord: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CardNotificationPreferencesInput {
  notifyOnVisitorAlert: boolean;
  notifyOnQrScan: boolean;
}

export interface CardPrivacySettings {
  publicPageEnabled: boolean;
  requireScannerConfirmation: boolean;
  notifyOnScan: boolean;
  notifyOnVisitorAlert?: boolean;
  preferencesSyncedFromDb?: boolean;
}

export interface CarAlertTypeCatalogItem {
  alertTypeKey: string;
  titleAr: string;
  helperAr: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface VehicleProfile {
  ownerDisplayName?: string | null;
  vehicleLabel: string | null;
  vehicleColor: string | null;
  plateHint: string | null;
  contactPhoneE164?: string | null;
  whatsappPhoneE164?: string | null;
  showOwnerName: boolean;
  showVehicleLabel: boolean;
  showVehicleColor: boolean;
  showPlateHint: boolean;
  showPhone: boolean;
  showWhatsapp?: boolean;
  enabledAlertTypeKeys?: string[];
}

export interface CarVehicleProfileInput {
  ownerDisplayName?: string;
  vehicleLabel: string;
  vehicleColor: string;
  plateHint: string;
  contactPhone?: string;
  whatsappPhone?: string;
  contactPhoneE164?: string | null;
  whatsappPhoneE164?: string | null;
  showOwnerName: boolean;
  showVehicleLabel: boolean;
  showVehicleColor: boolean;
  showPlateHint: boolean;
  showPhone: boolean;
  showWhatsapp?: boolean;
  enabledAlertTypeKeys?: string[];
}

export interface ValidatedCarVehicleProfileV2Input {
  ownerDisplayName: string;
  vehicleLabel: string;
  vehicleColor: string;
  plateHint: string;
  contactPhoneE164: string | null;
  whatsappPhoneE164: string | null;
  showOwnerName: boolean;
  showVehicleLabel: boolean;
  showVehicleColor: boolean;
  showPlateHint: boolean;
  showPhone: boolean;
  showWhatsapp: boolean;
  enabledAlertTypeKeys: string[];
}

export interface CardReservation {
  reservationId: string;
  cardId: string;
  serialNumber: string;
  serviceId?: string;
  serviceCode: string;
  serviceNameAr?: string;
  serviceNameEn?: string;
  reservedUntil?: string | null;
}

export interface QrCard {
  id: string;
  serialNumber: string;
  type: CardTypeId;
  title: string;
  status: CardStatus;
  pauseReason?: 'user' | 'admin' | null;
  pausedByUser?: boolean;
  isAdminSuspended?: boolean;
  createdAt: string;
  producedAt?: string | null;
  activatedAt?: string | null;
  giftedAt?: string;
  giftRecipientHint?: string;
  serviceId?: string;
  serviceCode?: string;
  serviceNameAr?: string;
  serviceNameEn?: string;
  vehicleProfile?: VehicleProfile | null;
  notificationPreferences?: CardNotificationPreferences;
  /** Indicates whether service-specific data is configured or pending */
  serviceSchemaStatus: 'pending_schema' | 'configured';
  settings: CardPrivacySettings;
}

export interface CardSummaryMetrics {
  total: number;
  active: number;
  unactivated: number;
  pendingActivation: number;
  userPaused: number;
  adminSuspended: number;
  deactivated: number;
  paused: number;
  gifted: number;
}

export type CarVisitorReportCategory =
  | 'spam'
  | 'harassment'
  | 'false_alert'
  | 'automation'
  | 'other';

export interface CarVisitorAlert {
  id: string;
  cardId: string;
  visitorDeviceId: string;
  alertType: string;
  customDetails: string | null;
  status: string;
  createdAt: string;
}

export interface CarAlertVisitorSummary {
  visitorDeviceId: string;
  visitorCode: string;
  displayCode?: string;
  previousReportCount: number;
}

export interface CarAlertVisitorDisplayCode {
  visitorDeviceId: string;
  displayCode: string;
}

export interface SubmitCarVisitorReportInput {
  cardId: string;
  visitorDeviceId: string;
  category: CarVisitorReportCategory;
  details?: string;
}

export interface BlockCarVisitorInput {
  cardId: string;
  visitorDeviceId: string;
  reason?: string;
}

export interface CarCardVisitorBlock {
  blockId: string;
  cardId: string;
  visitorDeviceId: string;
  displayCode: string | null;
  reason: string | null;
  status: 'active' | 'lifted';
  createdAt: string;
}

export interface LiftCarVisitorBlockResult {
  blockId: string;
  cardId: string;
  visitorDeviceId: string;
  status: 'lifted';
  liftedAt: string;
}

