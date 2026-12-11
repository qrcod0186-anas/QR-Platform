import React from 'react';
import { cn } from '../../utils/cn';

interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  padding = 'md',
  className,
  children,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
        PADDING_MAP[padding],
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
};
