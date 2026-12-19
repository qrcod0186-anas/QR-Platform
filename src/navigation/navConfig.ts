import type { AppRoute } from '../types/navigation.types';

export interface NavItemConfig {
  route: AppRoute;
  labelAr: string;
  iconKey: 'home' | 'cards' | 'scan' | 'notifications' | 'blocked' | 'profile' | 'settings';
  showInBottomTab: boolean;
}

export const PRIMARY_NAV_ITEMS: NavItemConfig[] = [
  {
    route: 'home',
    labelAr: 'الرئيسية',
    iconKey: 'home',
    showInBottomTab: true,
  },
  {
    route: 'my_cards',
    labelAr: 'كروتي',
    iconKey: 'cards',
    showInBottomTab: true,
  },
  {
    route: 'add_card',
    labelAr: 'إضافة كارت',
    iconKey: 'scan',
    showInBottomTab: true,
  },
  {
    route: 'notifications',
    labelAr: 'الإشعارات',
    iconKey: 'notifications',
    showInBottomTab: false,
  },
  {
    route: 'blocked_visitors',
    labelAr: 'الزوار المحظورون',
    iconKey: 'blocked',
    showInBottomTab: false,
  },
  {
    route: 'profile',
    labelAr: 'الحساب',
    iconKey: 'profile',
    showInBottomTab: true,
  },
  {
    route: 'settings',
    labelAr: 'الإعدادات',
    iconKey: 'settings',
    showInBottomTab: false,
  },
];

export const ROUTE_TITLES_AR: Record<AppRoute, string> = {
  home: 'الرئيسية',
  my_cards: 'كروتي',
  card_details: 'تفاصيل الكارت',
  add_card: 'إضافة كارت',
  notifications: 'الإشعارات',
  blocked_visitors: 'الزوار المحظورون',
  profile: 'الملف الشخصي',
  settings: 'الإعدادات',
};
