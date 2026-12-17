import React from 'react';
import { CreditCard, Home, LogOut, QrCode, Settings, User } from 'lucide-react';
import { QrCodMark } from '../assets/QrCodMark';
import type { AppRoute } from '../types/navigation.types';
import { cn } from '../utils/cn';
import { PRIMARY_NAV_ITEMS, type NavItemConfig } from './navConfig';

interface DesktopSidebarProps {
  currentRoute: AppRoute;
  userName: string;
  isDemoMode: boolean;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
}

function SidebarIcon({ iconKey }: { iconKey: NavItemConfig['iconKey'] }) {
  const cls = 'h-5 w-5 shrink-0';
  switch (iconKey) {
    case 'home':
      return <Home className={cls} aria-hidden="true" />;
    case 'cards':
      return <CreditCard className={cls} aria-hidden="true" />;
    case 'scan':
      return <QrCode className={cls} aria-hidden="true" />;
    case 'profile':
      return <User className={cls} aria-hidden="true" />;
    case 'settings':
      return <Settings className={cls} aria-hidden="true" />;
  }
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  currentRoute,
  userName,
  isDemoMode,
  onNavigate,
  onSignOut,
}) => {
  return (
    <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-l lg:border-slate-200 lg:bg-white dark:lg:border-slate-800 dark:lg:bg-slate-900">
      <div className="flex h-16 items-center gap-3 border-b border-slate-100 px-5 dark:border-slate-800">
        <QrCodMark className="h-8 w-8" />
        <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-100">
          QR Cod
        </span>
      </div>

      <nav aria-label="القائمة الجانبية" className="flex-1 space-y-1 p-4">
        {PRIMARY_NAV_ITEMS.map((item) => {
          const isActive =
            currentRoute === item.route ||
            (item.route === 'my_cards' && currentRoute === 'card_details');

          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onNavigate(item.route)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer',
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              )}
            >
              <SidebarIcon iconKey={item.iconKey} />
              <span>{item.labelAr}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-100 p-4 space-y-3 dark:border-slate-800">
        <div className="px-2">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {userName}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isDemoMode ? 'وضع المعاينة المحلية (DEMO)' : 'حساب نشط'}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isDemoMode ? 'العودة لشاشات الدخول' : 'تسجيل الخروج'}</span>
        </button>
      </div>
    </aside>
  );
};
