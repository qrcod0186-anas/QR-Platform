export type BuiltInCardTypeId =
  | 'vehicle'
  | 'lost_phone'
  | 'personal_card'
  | 'restaurant_menu';

export type CardTypeId = BuiltInCardTypeId | (string & {});

export type CardStatus = 'unactivated' | 'active' | 'paused' | 'gifted';

export interface CardPrivacySettings {
  publicPageEnabled: boolean;
  requireScannerConfirmation: boolean;
  notifyOnScan: boolean;
}

export interface QrCard {
  id: string;
  /** Independent printed QR identity code (never replaced by a shareable static link) */
  qrIdentity: string;
  serialNumber: string;
  type: CardTypeId;
  title: string;
  status: CardStatus;
  createdAt: string;
  activatedAt?: string;
  giftedAt?: string;
  giftRecipientHint?: string;
  /** Indicates whether service-specific data will be configured in a future service schema phase */
  serviceSchemaStatus: 'pending_schema';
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
