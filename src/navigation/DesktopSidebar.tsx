import React from 'react';
import { Ban, Bell, CreditCard, Home, LogOut, QrCode, Settings, User } from 'lucide-react';
import { QrCodMark } from '../assets/QrCodMark';
import type { AppRoute } from '../types/navigation.types';
import { cn } from '../utils/cn';
import { PRIMARY_NAV_ITEMS, type NavItemConfig } from './navConfig';

interface DesktopSidebarProps {
  currentRoute: AppRoute;
  userName: string;
  unreadNotificationsCount: number;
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
    case 'notifications':
      return <Bell className={cls} aria-hidden="true" />;
    case 'blocked':
      return <Ban className={cls} aria-hidden="true" />;
    case 'profile':
      return <User className={cls} aria-hidden="true" />;
    case 'settings':
      return <Settings className={cls} aria-hidden="true" />;
  }
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  currentRoute,
  userName,
  unreadNotificationsCount,
  onNavigate,
  onSignOut,
}) => {
  return (
    <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-l lg:border-[#D4AF37]/20 lg:bg-[#0D0D11]">
      <div className="flex h-16 items-center gap-3 border-b border-[#D4AF37]/20 px-5">
        <QrCodMark className="h-8 w-8" />
        <span className="text-lg font-extrabold tracking-tight text-[#F3D578] whitespace-nowrap">
          QREZA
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
                'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer',
                isActive
                  ? 'border border-[#D4AF37]/35 bg-[#D4AF37]/15 text-[#F3D578]'
                  : 'border border-transparent text-[#C8C0AA] hover:bg-white/5 hover:text-[#F3D578]'
              )}
            >
              <span className="flex items-center gap-3">
                <SidebarIcon iconKey={item.iconKey} />
                <span>{item.labelAr}</span>
              </span>

              {item.route === 'notifications' && unreadNotificationsCount > 0 && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#D4AF37] px-1.5 text-[11px] font-extrabold text-[#09090B] tabular-nums">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#D4AF37]/20 p-4 space-y-3">
        <div className="px-2">
          <p className="truncate text-sm font-bold text-[#F5F0E1]">{userName}</p>
          <p className="text-xs text-[#A69E88]">حساب نشط</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm font-medium text-[#C8C0AA] transition-colors hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </aside>
  );
};
