import React from 'react';
import { ArrowRight, Bell, Settings } from 'lucide-react';
import { QrCodMark } from '../assets/QrCodMark';
import { BottomTabBar } from '../navigation/BottomTabBar';
import { DesktopSidebar } from '../navigation/DesktopSidebar';
import { ROUTE_TITLES_AR } from '../navigation/navConfig';
import type { AppRoute } from '../types/navigation.types';
import { cn } from '../utils/cn';

interface AppShellLayoutProps {
  currentRoute: AppRoute;
  userName: string;
  unreadNotificationsCount: number;
  showBackButton?: boolean;
  onBack?: () => void;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
  currentRoute,
  userName,
  unreadNotificationsCount,
  showBackButton = false,
  onBack,
  onNavigate,
  onSignOut,
  children,
}) => {
  const pageTitle = ROUTE_TITLES_AR[currentRoute];

  return (
    <div className="flex min-h-dvh bg-[#09090B] text-[#F5F0E1]">
      <DesktopSidebar
        currentRoute={currentRoute}
        userName={userName}
        unreadNotificationsCount={unreadNotificationsCount}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile & Desktop Top App Bar */}
        <header className="sticky top-0 z-30 border-b border-[#D4AF37]/20 bg-[#09090B]/90 pt-safe backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:h-16">
            <div className="flex min-w-0 items-center gap-2.5">
              {showBackButton && onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="العودة للشاشة السابقة"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#C8C0AA] transition-colors hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>
              ) : (
                <div className="lg:hidden">
                  <QrCodMark className="h-8 w-8" />
                </div>
              )}
              <h1 className="truncate text-base font-extrabold text-[#F3D578] sm:text-lg">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                aria-label="الإشعارات"
                className={cn(
                  'relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors cursor-pointer',
                  currentRoute === 'notifications'
                    ? 'bg-[#D4AF37]/15 text-[#F3D578]'
                    : 'text-[#C8C0AA] hover:bg-white/5 hover:text-[#F3D578]'
                )}
              >
                <Bell className="h-5 w-5" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D4AF37] px-1 text-[10px] font-extrabold text-[#09090B] tabular-nums">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                aria-label="الإعدادات"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#C8C0AA] transition-colors hover:bg-white/5 hover:text-[#F3D578] lg:hidden cursor-pointer"
              >
                <Settings className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-24 sm:px-6 sm:pt-7 lg:pb-10">
          {children}
        </main>
      </div>

      <BottomTabBar currentRoute={currentRoute} onNavigate={onNavigate} />
    </div>
  );
};
