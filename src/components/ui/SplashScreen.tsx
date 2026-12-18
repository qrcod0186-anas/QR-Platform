import React from 'react';
import { QrCodMark } from '../../assets/QrCodMark';

interface SplashScreenProps {
  statusText?: string;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  statusText = 'جارٍ التحقق من الجلسة وتهيئة حسابك...',
}) => {
  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#09090B] px-6 text-[#F5F0E1]"
      role="status"
      aria-live="polite"
    >
      {/* Subtle Royal Gold Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div className="h-72 w-72 rounded-full bg-[#D4AF37]/10 blur-3xl" />
      </div>

      <div className="relative z-10 flex flex-col items-center text-center">
        {/* Authentic QREZA Brand Mark inside Animated QR Scan Frame */}
        <div className="relative flex h-32 w-32 items-center justify-center rounded-3xl border border-[#D4AF37]/40 bg-[#121216]/90 shadow-2xl shadow-[#D4AF37]/10">
          {/* Corner Brackets Inspired by Visitor QR Scanner */}
          <svg
            viewBox="0 0 128 128"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <path
              d="M12 34V18C12 14.6863 14.6863 12 18 12H34"
              stroke="#F3D578"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M94 12H110C113.314 12 116 14.6863 116 18V34"
              stroke="#F3D578"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M116 94V110C116 113.314 113.314 116 110 116H94"
              stroke="#F3D578"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M34 116H18C14.6863 116 12 113.314 12 110V94"
              stroke="#F3D578"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            {/* Smooth Animated Scan Laser */}
            <line
              x1="22"
              y1="64"
              x2="106"
              y2="64"
              stroke="#D4AF37"
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.85"
            >
              <animateTransform
                attributeName="transform"
                type="translate"
                values="0 -34; 0 34; 0 -34"
                dur="2.2s"
                repeatCount="indefinite"
              />
              <animate
                attributeName="opacity"
                values="0.35;1;0.35"
                dur="2.2s"
                repeatCount="indefinite"
              />
            </line>
          </svg>

          <QrCodMark className="h-16 w-16" />
        </div>

        <div className="mt-6 space-y-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#F3D578]">
            QREZA
          </h1>
          <p className="text-xs font-medium text-[#A69E88]">
            منصة إدارة الكروت الذكية متعددة الخدمات
          </p>
        </div>

        <div className="mt-8 flex items-center gap-2.5 text-xs text-[#C8C0AA]">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-[#D4AF37] border-t-transparent"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </div>
      </div>
    </div>
  );
};
