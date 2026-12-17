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
  { container: string; iconColor: string; titleColor: string; Icon: React.FC<{ className?: string }> }
> = {
  info: {
    container: 'border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#E5D7AA]',
    iconColor: 'text-[#D4AF37]',
    titleColor: 'text-[#F3D578]',
    Icon: Info,
  },
  success: {
    container: 'border-emerald-500/35 bg-emerald-950/35 text-emerald-100',
    iconColor: 'text-emerald-300',
    titleColor: 'text-emerald-200',
    Icon: CheckCircle2,
  },
  warning: {
    container: 'border-[#D4AF37]/45 bg-[#D4AF37]/12 text-[#F5E6B8]',
    iconColor: 'text-[#F3D578]',
    titleColor: 'text-[#F3D578]',
    Icon: AlertTriangle,
  },
  error: {
    container: 'border-rose-500/40 bg-rose-950/40 text-rose-100',
    iconColor: 'text-rose-400',
    titleColor: 'text-rose-200',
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
        {title && <p className={cn('font-semibold', style.titleColor)}>{title}</p>}
        <p className="leading-relaxed">{message}</p>
        {action && <div className="pt-2">{action}</div>}
      </div>
    </div>
  );
};
