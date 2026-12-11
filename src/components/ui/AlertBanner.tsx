import React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { cn } from '../../utils/cn';

type AlertVariant = 'info' | 'success' | 'warning' | 'error';

interface AlertBannerProps {
  variant?: AlertVariant;
  title?: string;
  message: string;
  action?: React.ReactNode;
  className?: string;
}

const ALERT_STYLES: Record<
  AlertVariant,
  { container: string; iconColor: string; Icon: React.FC<{ className?: string }> }
> = {
  info: {
    container:
      'border-blue-200 bg-blue-50/70 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-200',
    iconColor: 'text-blue-700 dark:text-blue-400',
    Icon: Info,
  },
  success: {
    container:
      'border-emerald-200 bg-emerald-50/70 text-slate-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-slate-200',
    iconColor: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  warning: {
    container:
      'border-amber-200 bg-amber-50/70 text-slate-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-slate-200',
    iconColor: 'text-amber-700 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  error: {
    container:
      'border-rose-200 bg-rose-50/70 text-slate-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-slate-200',
    iconColor: 'text-rose-700 dark:text-rose-400',
    Icon: AlertCircle,
  },
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = 'info',
  title,
  message,
  action,
  className,
}) => {
  const style = ALERT_STYLES[variant];
  const IconComponent = style.Icon;

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-2xl border p-4 text-sm',
        style.container,
        className
      )}
    >
      <IconComponent className={cn('mt-0.5 h-5 w-5 shrink-0', style.iconColor)} />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold text-slate-900 dark:text-slate-100">{title}</p>}
        <p className="leading-relaxed text-slate-700 dark:text-slate-300">{message}</p>
        {action && <div className="pt-2">{action}</div>}
      </div>
    </div>
  );
};
