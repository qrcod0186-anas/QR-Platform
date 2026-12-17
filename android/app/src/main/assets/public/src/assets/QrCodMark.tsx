import React from 'react';
import { cn } from '../utils/cn';

interface QrCodMarkProps {
  className?: string;
}

export const QrCodMark: React.FC<QrCodMarkProps> = ({ className }) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('h-9 w-9 shrink-0', className)}
      aria-hidden="true"
    >
      <rect x="0.75" y="0.75" width="34.5" height="34.5" rx="9.25" fill="#121216" stroke="#D4AF37" strokeOpacity="0.55" strokeWidth="1.5" />
      <rect x="8" y="8" width="8" height="8" rx="2" stroke="#F3D578" strokeWidth="2.2" />
      <rect x="20" y="8" width="8" height="8" rx="2" stroke="#F3D578" strokeWidth="2.2" />
      <rect x="8" y="20" width="8" height="8" rx="2" stroke="#F3D578" strokeWidth="2.2" />
      <rect x="20" y="20" width="3.5" height="3.5" rx="1" fill="#D4AF37" />
      <rect x="25" y="20" width="3.5" height="3.5" rx="1" fill="#F3D578" />
      <rect x="20" y="25" width="8.5" height="3.5" rx="1" fill="#F3D578" />
    </svg>
  );
};
