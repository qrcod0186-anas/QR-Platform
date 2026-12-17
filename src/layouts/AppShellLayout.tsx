import React from 'react';
import { ArrowRight, Settings } from 'lucide-react';
import { QrCodMark } from '../assets/QrCodMark';
import { BottomTabBar } from '../navigation/BottomTabBar';
import { DesktopSidebar } from '../navigation/DesktopSidebar';
import { ROUTE_TITLES_AR } from '../navigation/navConfig';
import type { AppRoute } from '../types/navigation.types';

interface AppShellLayoutProps {
  currentRoute: AppRoute;
  userName: string;
  isDemoMode: boolean;
  showBackButton?: boolean;
  onBack?: () => void;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const AppShellLayout: React.FC<AppShellLayoutProps> = ({
  currentRoute,
  userName,
  isDemoMode,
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
        isDemoMode={isDemoMode}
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

            <div className="flex items-center gap-2 shrink-0">
              {isDemoMode && (
                <span className="hidden text-xs font-medium text-[#E5C76B] sm:inline">
                  معاينة تجريبية محلية
                </span>
              )}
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
