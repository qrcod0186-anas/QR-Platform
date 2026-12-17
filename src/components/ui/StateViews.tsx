import React from 'react';
import { AlertCircle, Inbox } from 'lucide-react';
import { Button } from './Button';
import { SurfaceCard } from './SurfaceCard';

interface StateViewProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const LoadingState: React.FC<{ message?: string }> = ({
  message = 'جارٍ تحميل البيانات...',
}) => {
  return (
    <SurfaceCard className="space-y-4">
      <div className="flex items-center gap-3 text-sm text-[#C8C0AA]">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-[#D4AF37] border-t-transparent"
          aria-hidden="true"
        />
        <span>{message}</span>
      </div>
      <div className="space-y-3">
        <div className="h-16 animate-pulse rounded-xl border border-[#D4AF37]/15 bg-white/5" />
        <div className="h-16 animate-pulse rounded-xl border border-[#D4AF37]/15 bg-white/5" />
        <div className="h-16 animate-pulse rounded-xl border border-[#D4AF37]/15 bg-white/5" />
      </div>
    </SurfaceCard>
  );
};

export const EmptyState: React.FC<StateViewProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <SurfaceCard className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37]">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-base font-bold text-[#F5E6B8]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[#A69E88]">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button onClick={onAction}>{actionLabel}</Button>
        </div>
      )}
    </SurfaceCard>
  );
};

export const ErrorState: React.FC<StateViewProps> = ({
  title,
  description,
  actionLabel = 'إعادة المحاولة',
  onAction,
}) => {
  return (
    <SurfaceCard className="flex flex-col items-center justify-center border-rose-500/40 bg-rose-950/20 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/35 bg-rose-500/15 text-rose-400">
        <AlertCircle className="h-6 w-6" />
      </div>
      <h3 className="text-base font-bold text-rose-200">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-rose-200/75">
        {description}
      </p>
      {onAction && (
        <div className="mt-5">
          <Button variant="outline" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </SurfaceCard>
  );
};
