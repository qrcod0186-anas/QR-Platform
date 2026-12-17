export type BuiltInCardTypeId =
  | 'vehicle'
  | 'lost_phone'
  | 'personal_card'
  | 'restaurant_menu';

export type CardTypeId = BuiltInCardTypeId | (string & {});

export type CardStatus =
  | 'unactivated'
  | 'active'
  | 'paused'
  | 'gifted'
  | 'suspended'
  | 'revoked'
  | 'inactive'
  | (string & {});

export interface CardPrivacySettings {
  publicPageEnabled: boolean;
  requireScannerConfirmation: boolean;
  notifyOnScan: boolean;
}

export interface VehicleProfile {
  vehicleLabel: string | null;
  vehicleColor: string | null;
  plateHint: string | null;
  showOwnerName: boolean;
  showVehicleLabel: boolean;
  showVehicleColor: boolean;
  showPlateHint: boolean;
  showPhone: boolean;
}

export interface QrCard {
  id: string;
  /** Independent printed QR identity code (optional; only used in local DEMO preview, never qr_token_hash) */
  qrIdentity?: string;
  serialNumber: string;
  type: CardTypeId;
  title: string;
  status: CardStatus;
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
  /** Indicates whether service-specific data will be configured in a future service schema phase */
  serviceSchemaStatus: 'pending_schema' | 'configured';
  settings: CardPrivacySettings;
  isDemoData: boolean;
}

export interface CardSummaryMetrics {
  total: number;
  active: number;
  unactivated: number;
  paused: number;
  gifted: number;
}
