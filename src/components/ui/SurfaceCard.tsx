import React from 'react';
import { cn } from '../../utils/cn';

type SurfaceTone = 'default' | 'emerald' | 'gold' | 'indigo';

interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  tone?: SurfaceTone;
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

const TONE_MAP: Record<SurfaceTone, string> = {
  default: 'border-[#D4AF37]/25 from-[#16161C] to-[#0D0D11]',
  emerald: 'border-emerald-500/35 from-emerald-950/30 to-[#0D0D11]',
  gold: 'border-[#D4AF37]/40 from-[#D4AF37]/15 to-[#0D0D11]',
  indigo: 'border-indigo-500/35 from-indigo-950/30 to-[#0D0D11]',
};

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  padding = 'md',
  tone = 'default',
  className,
  children,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-gradient-to-br shadow-lg shadow-black/25',
        TONE_MAP[tone],
        PADDING_MAP[padding],
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
};
