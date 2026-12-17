import type { CardStatus } from '../types/card.types';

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

export interface CardStatusMeta {
  labelAr: string;
  descriptionAr: string;
  textClass: string;
}

export function getCardStatusMeta(status: CardStatus): CardStatusMeta {
  switch (status) {
    case 'active':
      return {
        labelAr: 'مفعّل',
        descriptionAr: 'الكارت نشط وجاهز للمسح عبر صفحة الخدمة العامة.',
        textClass: 'text-emerald-300',
      };
    case 'unactivated':
      return {
        labelAr: 'غير مفعّل',
        descriptionAr: 'تم ربط الكارت أو شراؤه، وبانتظار التفعيل على حساب المستخدم.',
        textClass: 'text-[#F3D578]',
      };
    case 'paused':
      return {
        labelAr: 'موقوف مؤقتًا',
        descriptionAr: 'تم إيقاف الكارت مؤقتًا من قِبل المالك.',
        textClass: 'text-[#C8C0AA]',
      };
    case 'suspended':
      return {
        labelAr: 'موقوف',
        descriptionAr: 'تم إيقاف هذا الكارت ولا يعمل عبر صفحة المسح حاليًا.',
        textClass: 'text-rose-300',
      };
    case 'revoked':
      return {
        labelAr: 'ملغى',
        descriptionAr: 'تم إلغاء هذا الكارت نهائيًا.',
        textClass: 'text-rose-300',
      };
    case 'inactive':
      return {
        labelAr: 'غير نشط',
        descriptionAr: 'الكارت غير نشط حاليًا.',
        textClass: 'text-[#A69E88]',
      };
    case 'gifted':
      return {
        labelAr: 'مُهدى لشخص آخر',
        descriptionAr: 'جاهز ليقوم المستلم بمسحه وتفعيله على حسابه المستقل.',
        textClass: 'text-indigo-300',
      };
    default:
      return {
        labelAr: String(status),
        descriptionAr: 'حالة الكارت المسجلة في النظام.',
        textClass: 'text-[#C8C0AA]',
      };
  }
}
