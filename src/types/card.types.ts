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

export type PersonalCardDayKey =
  | 'saturday'
  | 'sunday'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday';

export interface PersonalCardPhoneItem {
  number: string;
  label?: string;
}

export interface PersonalCardAdditionalLink {
  title: string;
  url: string;
}

export interface PersonalCardWorkingDayHours {
  open: string;
  close: string;
  closed: boolean;
}

export type PersonalCardWorkingHours = Partial<
  Record<PersonalCardDayKey, PersonalCardWorkingDayHours>
>;

export type PersonalCardVisibilityKey =
  | 'honorific'
  | 'full_name'
  | 'job_title'
  | 'bio'
  | 'profile_photo_url'
  | 'office_name'
  | 'work_address'
  | 'google_maps_url'
  | 'phone_numbers'
  | 'whatsapp_url'
  | 'linkedin_url'
  | 'instagram_url'
  | 'x_url'
  | 'email'
  | 'website_url'
  | 'additional_links'
  | 'working_hours';

export type PersonalCardPublicVisibility = Partial<
  Record<PersonalCardVisibilityKey, boolean>
>;

export interface PersonalCardProfile {
  id: string;
  cardId: string;
  ownerUserId?: string;
  honorific: string | null;
  fullName: string;
  jobTitle: string | null;
  bio: string | null;
  profilePhotoUrl: string | null;
  officeName: string | null;
  workAddress: string | null;
  googleMapsUrl: string | null;
  whatsappUrl: string | null;
  linkedinUrl: string | null;
  instagramUrl: string | null;
  xUrl: string | null;
  email: string | null;
  websiteUrl: string | null;
  additionalLinks: PersonalCardAdditionalLink[];
  phoneNumbers: PersonalCardPhoneItem[];
  workingHours: PersonalCardWorkingHours;
  publicVisibility: PersonalCardPublicVisibility;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PersonalCardProfileInput {
  honorific?: string;
  fullName: string;
  jobTitle?: string;
  bio?: string;
  profilePhotoUrl?: string;
  officeName?: string;
  workAddress?: string;
  googleMapsUrl?: string;
  whatsappUrl?: string;
  linkedinUrl?: string;
  instagramUrl?: string;
  xUrl?: string;
  email?: string;
  websiteUrl?: string;
  additionalLinks: PersonalCardAdditionalLink[];
  phoneNumbers: PersonalCardPhoneItem[];
  workingHours: PersonalCardWorkingHours;
  publicVisibility: PersonalCardPublicVisibility;
}

export interface PersonalCardProfilePayload {
  honorific: string | null;
  full_name: string;
  job_title: string | null;
  bio: string | null;
  profile_photo_url: string | null;
  office_name: string | null;
  work_address: string | null;
  google_maps_url: string | null;
  whatsapp_url: string | null;
  linkedin_url: string | null;
  instagram_url: string | null;
  x_url: string | null;
  email: string | null;
  website_url: string | null;
  additional_links: PersonalCardAdditionalLink[];
  phone_numbers: PersonalCardPhoneItem[];
  working_hours: PersonalCardWorkingHours;
  public_visibility: PersonalCardPublicVisibility;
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
  personalProfile?: PersonalCardProfile | null;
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

