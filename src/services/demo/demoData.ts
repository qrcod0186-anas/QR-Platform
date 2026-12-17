import type { QrCard } from '../../types/card.types';
import type { UserProfile } from '../../types/user.types';

/**
 * LOCAL DEMO DATA ONLY — Strictly separated from real authentication & database layers.
 * Used exclusively during Phase 0 UI preview mode.
 */
export const DEMO_USER_PROFILE: UserProfile = {
  id: 'demo-user-01',
  fullName: 'طارق المنصور',
  email: 'tariq.mansour@example.com',
  phone: '+966 50 482 1930',
  phoneSource: 'profile',
  city: 'الرياض',
  accountStatus: 'active',
  createdAt: '2026-10-12T09:00:00Z',
  isDemoData: true,
};

export const DEMO_CARDS: QrCard[] = [
  {
    id: 'card-demo-101',
    qrIdentity: 'QRC-VEH-8492-A1',
    serialNumber: 'QC-26-001849',
    type: 'vehicle',
    title: 'السيارة العائلية — تويوتا كامري',
    status: 'active',
    createdAt: '2026-10-15T10:30:00Z',
    activatedAt: '2026-10-16T14:15:00Z',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: true,
    },
    isDemoData: true,
  },
  {
    id: 'card-demo-102',
    qrIdentity: 'QRC-VEH-3109-B4',
    serialNumber: 'QC-26-002104',
    type: 'vehicle',
    title: 'سيارة العمل اليومية',
    status: 'paused',
    createdAt: '2026-11-01T08:00:00Z',
    activatedAt: '2026-11-02T11:20:00Z',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: false,
      requireScannerConfirmation: true,
      notifyOnScan: true,
    },
    isDemoData: true,
  },
  {
    id: 'card-demo-103',
    qrIdentity: 'QRC-PHN-5521-K9',
    serialNumber: 'QC-26-003492',
    type: 'lost_phone',
    title: 'ملصق الهاتف الشخصي',
    status: 'active',
    createdAt: '2026-11-08T16:45:00Z',
    activatedAt: '2026-11-08T17:05:00Z',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: true,
    },
    isDemoData: true,
  },
  {
    id: 'card-demo-104',
    qrIdentity: 'QRC-CRD-7740-M2',
    serialNumber: 'QC-26-004810',
    type: 'personal_card',
    title: 'الكارت المهني — النسخة المعدنية',
    status: 'unactivated',
    createdAt: '2026-11-22T12:10:00Z',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: false,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
    isDemoData: true,
  },
  {
    id: 'card-demo-105',
    qrIdentity: 'QRC-MNU-9914-R7',
    serialNumber: 'QC-26-005128',
    type: 'restaurant_menu',
    title: 'منيو ركن القهوة المختصة — طاولة 4',
    status: 'active',
    createdAt: '2026-11-28T09:15:00Z',
    activatedAt: '2026-11-29T10:00:00Z',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
    isDemoData: true,
  },
  {
    id: 'card-demo-106',
    qrIdentity: 'QRC-CRD-6183-G5',
    serialNumber: 'QC-26-006009',
    type: 'personal_card',
    title: 'كارت هدية — مخصص للإهداء',
    status: 'gifted',
    createdAt: '2026-12-03T18:20:00Z',
    giftedAt: '2026-12-04T15:00:00Z',
    giftRecipientHint: 'مُجهّز للتفعيل على حساب المستلم',
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: false,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
    isDemoData: true,
  },
];
