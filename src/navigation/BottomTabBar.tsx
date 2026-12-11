import React from 'react';
import { CreditCard, Home, QrCode, Settings, User } from 'lucide-react';
import type { AppRoute } from '../types/navigation.types';
import { cn } from '../utils/cn';
import { PRIMARY_NAV_ITEMS, type NavItemConfig } from './navConfig';

interface BottomTabBarProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
}

function NavIcon({ iconKey, active }: { iconKey: NavItemConfig['iconKey']; active: boolean }) {
  const cls = cn('h-5 w-5 transition-transform duration-150', active && 'scale-105');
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

export const BottomTabBar: React.FC<BottomTabBarProps> = ({ currentRoute, onNavigate }) => {
  const bottomItems = PRIMARY_NAV_ITEMS.filter((item) => item.showInBottomTab);

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center px-2">
        {bottomItems.map((item) => {
          const isActive =
            currentRoute === item.route ||
            (item.route === 'my_cards' && currentRoute === 'card_details') ||
            (item.route === 'profile' && currentRoute === 'settings');

          return (
            <button
              key={item.route}
              type="button"
              onClick={() => onNavigate(item.route)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors cursor-pointer',
                isActive
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              )}
            >
              <NavIcon iconKey={item.iconKey} active={isActive} />
              <span className="text-[11px] font-medium whitespace-nowrap">{item.labelAr}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
