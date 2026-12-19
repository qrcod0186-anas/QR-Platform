import React from 'react';
import { Bell, Check, CreditCard, ShieldAlert } from 'lucide-react';
import type { OwnerNotification } from '../../types/service.types';
import { formatArabicDateTime } from '../../utils/formatters';
import { AlertBanner } from '../ui/AlertBanner';
import { Button } from '../ui/Button';
import { ModalSheet } from '../ui/ModalSheet';

interface InstantNotificationModalProps {
  notification: OwnerNotification | null;
  queuedCount: number;
  isSubmitting: boolean;
  actionError: string | null;
  onAcknowledge: () => void;
  onOpenCard: () => void;
  onDismiss: () => void;
}

const NOTIFICATION_TYPE_LABELS_AR: Record<string, string> = {
  scan_alert: 'تنبيه مسح كارت',
  car_alert: 'تنبيه مركبة',
  visitor_alert: 'تنبيه من زائر',
  card_status: 'تحديث حالة كارت',
  security: 'تنبيه أمني',
  system: 'إشعار نظام',
};

export const InstantNotificationModal: React.FC<InstantNotificationModalProps> = ({
  notification,
  queuedCount,
  isSubmitting,
  actionError,
  onAcknowledge,
  onOpenCard,
  onDismiss,
}) => {
  const isSecurity = notification?.type === 'security';
  const typeLabel = notification
    ? NOTIFICATION_TYPE_LABELS_AR[notification.type] ?? 'إشعار جديد'
    : 'إشعار جديد';

  return (
    <ModalSheet
      isOpen={notification !== null}
      onClose={onDismiss}
      title={notification?.title ?? 'إشعار جديد'}
      footer={
        <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            onClick={onAcknowledge}
            isLoading={isSubmitting}
            leadingIcon={<Check className="h-4 w-4" aria-hidden="true" />}
          >
            حسنًا
          </Button>
          <Button
            variant="primary"
            onClick={onOpenCard}
            isLoading={isSubmitting}
            leadingIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
          >
            الاطلاع على الكارت
          </Button>
        </div>
      }
    >
      {notification && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 border-b border-[#D4AF37]/15 pb-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F3D578]">
              {isSecurity ? (
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Bell className="h-5 w-5" aria-hidden="true" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-[#D4AF37]">{typeLabel}</span>
                <span aria-hidden="true" className="text-[#78715E]">
                  ·
                </span>
                <span className="tabular-nums text-[#A69E88]">
                  {formatArabicDateTime(notification.createdAt)}
                </span>
              </div>
              {queuedCount > 0 && (
                <p className="text-xs font-medium text-[#C8C0AA]">
                  يوجد {queuedCount} إشعار أحدث في الانتظار بعد إغلاق هذه النافذة.
                </p>
              )}
            </div>
          </div>

          <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#F5F0E1] sm:text-base">
            {notification.body || 'وصل إشعار جديد مرتبط بحسابك على QREZA.'}
          </p>

          {actionError && (
            <AlertBanner
              variant="error"
              title="تعذر تحديث حالة قراءة الإشعار"
              message={actionError}
            />
          )}
        </div>
      )}
    </ModalSheet>
  );
};
