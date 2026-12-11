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
      <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-400">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
          aria-hidden="true"
        />
        <span>{message}</span>
      </div>
      <div className="space-y-3">
        <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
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
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500 dark:text-slate-400">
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
    <SurfaceCard className="flex flex-col items-center justify-center py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
        <AlertCircle className="h-6 w-6" />
      </div>
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500 dark:text-slate-400">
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
