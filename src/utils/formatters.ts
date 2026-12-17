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
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'unactivated':
      return {
        labelAr: 'غير مفعّل',
        descriptionAr: 'تم ربط الكارت أو شراؤه، وبانتظار التفعيل على حساب المستخدم.',
        textClass: 'text-amber-700 dark:text-amber-400',
      };
    case 'paused':
      return {
        labelAr: 'موقوف مؤقتًا',
        descriptionAr: 'تم إيقاف الكارت مؤقتًا من قِبل المالك.',
        textClass: 'text-slate-600 dark:text-slate-400',
      };
    case 'suspended':
      return {
        labelAr: 'موقوف',
        descriptionAr: 'تم إيقاف هذا الكارت ولا يعمل عبر صفحة المسح حاليًا.',
        textClass: 'text-rose-700 dark:text-rose-400',
      };
    case 'revoked':
      return {
        labelAr: 'ملغى',
        descriptionAr: 'تم إلغاء هذا الكارت نهائيًا.',
        textClass: 'text-rose-700 dark:text-rose-400',
      };
    case 'inactive':
      return {
        labelAr: 'غير نشط',
        descriptionAr: 'الكارت غير نشط حاليًا.',
        textClass: 'text-slate-600 dark:text-slate-400',
      };
    case 'gifted':
      return {
        labelAr: 'مُهدى لشخص آخر',
        descriptionAr: 'جاهز ليقوم المستلم بمسحه وتفعيله على حسابه المستقل.',
        textClass: 'text-blue-700 dark:text-blue-400',
      };
    default:
      return {
        labelAr: String(status),
        descriptionAr: 'حالة الكارت المسجلة في النظام.',
        textClass: 'text-slate-600 dark:text-slate-400',
      };
  }
}
