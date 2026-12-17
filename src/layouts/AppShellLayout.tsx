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
    <div className="flex min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <DesktopSidebar
        currentRoute={currentRoute}
        userName={userName}
        isDemoMode={isDemoMode}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile & Desktop Top App Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 pt-safe backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:h-16">
            <div className="flex min-w-0 items-center gap-2.5">
              {showBackButton && onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="العودة للشاشة السابقة"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>
              ) : (
                <div className="lg:hidden">
                  <QrCodMark className="h-8 w-8" />
                </div>
              )}
              <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg dark:text-slate-100">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isDemoMode && (
                <span className="hidden text-xs font-medium text-amber-700 sm:inline dark:text-amber-400">
                  معاينة تجريبية محلية
                </span>
              )}
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                aria-label="الإعدادات"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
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
