import React from 'react';
import { ArrowRight } from 'lucide-react';
import { QrCodMark } from '../assets/QrCodMark';

interface AuthLayoutProps {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
}

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  onBack,
  backLabel = 'العودة',
  children,
}) => {
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/80">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <QrCodMark className="h-8 w-8" />
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-100">
              QR Cod
            </span>
          </div>

          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              المرحلة صفر
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-12">
        {(title || subtitle) && (
          <div className="mx-auto mb-6 w-full max-w-md space-y-1.5 text-center sm:text-start">
            {title && (
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {subtitle}
              </p>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
};
