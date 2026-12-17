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
    <div className="min-h-dvh bg-[#09090B] text-[#F5F0E1] flex flex-col">
      <header className="border-b border-[#D4AF37]/20 bg-[#09090B]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <QrCodMark className="h-8 w-8" />
            <span className="text-lg font-extrabold tracking-tight text-[#F3D578] whitespace-nowrap">
              QREZA
            </span>
          </div>

          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[#C8C0AA] transition-colors hover:bg-white/5 hover:text-[#F3D578] cursor-pointer"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          ) : (
            <span className="text-xs font-medium text-[#A69E88]">
              إدارة الكروت الذكية
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-12">
        {(title || subtitle) && (
          <div className="mx-auto mb-6 w-full max-w-md space-y-1.5 text-center sm:text-start">
            {title && (
              <h1 className="text-2xl font-extrabold tracking-tight text-[#F3D578] sm:text-3xl">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="text-sm leading-relaxed text-[#A69E88]">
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
