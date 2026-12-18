import type { CardStatus, QrCard } from '../types/card.types';

export function formatArabicDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export function formatArabicDateTime(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export interface CardStatusMeta {
  labelAr: string;
  descriptionAr: string;
  textClass: string;
  canUserPause: boolean;
  canUserResume: boolean;
  canUserEdit: boolean;
  canUserDeactivate: boolean;
  canUserRelinquish: boolean;
  isAdminLocked: boolean;
}

export function resolveEffectiveCardStatus(card: Pick<QrCard, 'status' | 'pauseReason' | 'pausedByUser' | 'isAdminSuspended'>): CardStatus {
  if (card.isAdminSuspended || card.status === 'admin_suspended') {
    return 'admin_suspended';
  }
  if (card.pausedByUser || card.pauseReason === 'user' || card.status === 'user_paused') {
    return 'user_paused';
  }
  if (card.status === 'suspended' && card.pauseReason === 'admin') {
    return 'admin_suspended';
  }
  return card.status;
}

export function getCardStatusMeta(
  status: CardStatus,
  pauseReason?: 'user' | 'admin' | null
): CardStatusMeta {
  if (status === 'user_paused' || (status === 'paused' && pauseReason !== 'admin')) {
    return {
      labelAr: 'موقوف مؤقتًا (بواسطتك)',
      descriptionAr: 'تم إيقاف الكارت مؤقتًا من قبلك ولا تظهر بياناته للزائر حتى تعيد تنشيطه.',
      textClass: 'text-amber-300',
      canUserPause: false,
      canUserResume: true,
      canUserEdit: true,
      canUserDeactivate: true,
      canUserRelinquish: true,
      isAdminLocked: false,
    };
  }

  if (status === 'admin_suspended' || status === 'suspended') {
    return {
      labelAr: 'موقوف إداريًا',
      descriptionAr: 'تم إيقاف هذا الكارت إداريًا ولا يمكن إعادة تنشيطه من التطبيق.',
      textClass: 'text-rose-300',
      canUserPause: false,
      canUserResume: false,
      canUserEdit: false,
      canUserDeactivate: false,
      canUserRelinquish: false,
      isAdminLocked: true,
    };
  }

  switch (status) {
    case 'active':
      return {
        labelAr: 'مفعّل',
        descriptionAr: 'الكارت نشط وجاهز للمسح عبر صفحة الخدمة العامة.',
        textClass: 'text-emerald-300',
        canUserPause: true,
        canUserResume: false,
        canUserEdit: true,
        canUserDeactivate: true,
        canUserRelinquish: true,
        isAdminLocked: false,
      };
    case 'pending_activation':
      return {
        labelAr: 'قيد التفعيل',
        descriptionAr: 'تم حجز الكارت مؤقتًا وبانتظار إكمال وحفظ بيانات الخدمة لإتمام التفعيل.',
        textClass: 'text-sky-300',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: false,
        isAdminLocked: false,
      };
    case 'deactivated':
      return {
        labelAr: 'تم إلغاء تفعيله',
        descriptionAr: 'تم إلغاء تفعيل الكارت وفصل بيانات الخدمة مع الاحتفاظ بملكيتك له لإعادة التفعيل لاحقًا.',
        textClass: 'text-[#C8C0AA]',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: true,
        isAdminLocked: false,
      };
    case 'unactivated':
    case 'inactive':
      return {
        labelAr: 'غير مفعّل',
        descriptionAr: 'الكارت مرتبط بك وبانتظار إكمال مسار التفعيل وبيانات الخدمة.',
        textClass: 'text-[#F3D578]',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: true,
        isAdminLocked: false,
      };
    case 'transferred':
    case 'relinquished':
      return {
        labelAr: 'تم التنازل عنه',
        descriptionAr: 'تم التنازل عن هذا الكارت وإزالة ارتباطه بحسابك.',
        textClass: 'text-[#A69E88]',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: false,
        isAdminLocked: false,
      };
    case 'revoked':
      return {
        labelAr: 'ملغى',
        descriptionAr: 'تم إلغاء هذا الكارت نهائيًا من الإدارة.',
        textClass: 'text-rose-300',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: false,
        isAdminLocked: true,
      };
    case 'gifted':
      return {
        labelAr: 'مُهدى لشخص آخر',
        descriptionAr: 'جاهز ليقوم المستلم بمسحه وتفعيله على حسابه المستقل.',
        textClass: 'text-indigo-300',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: false,
        isAdminLocked: false,
      };
    default:
      return {
        labelAr: String(status),
        descriptionAr: 'حالة الكارت المسجلة في النظام.',
        textClass: 'text-[#C8C0AA]',
        canUserPause: false,
        canUserResume: false,
        canUserEdit: false,
        canUserDeactivate: false,
        canUserRelinquish: false,
        isAdminLocked: false,
      };
  }
}
