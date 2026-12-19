import React, { useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, CreditCard, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { AlertBanner } from '../../components/ui/AlertBanner';
import { Button } from '../../components/ui/Button';
import { ModalSheet } from '../../components/ui/ModalSheet';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateViews';
import { SurfaceCard } from '../../components/ui/SurfaceCard';
import type { OwnerNotification } from '../../types/service.types';
import type { AsyncViewState } from '../../types/ui.types';
import { cn } from '../../utils/cn';
import { formatArabicDateTime } from '../../utils/formatters';

interface NotificationsPageProps {
  notifications: OwnerNotification[];
  unreadCount: number;
  viewState: AsyncViewState;
  errorMessage: string | null;
  migrationRequired: boolean;
  isDeletingAll?: boolean;
  onReload: () => Promise<void>;
  onMarkAsRead: (notificationId: string) => Promise<{ ok: boolean; message: string }>;
  onMarkAllAsRead: () => Promise<{ ok: boolean; message: string }>;
  onDeleteAll: () => Promise<{ ok: boolean; message: string }>;
  onOpenCardDetails?: (cardId: string) => void;
}

const NOTIFICATION_TYPE_LABELS_AR: Record<string, string> = {
  scan_alert: 'تنبيه مسح كارت',
  car_alert: 'تنبيه مركبة',
  visitor_alert: 'تنبيه من زائر',
  card_status: 'تحديث حالة كارت',
  security: 'تنبيه أمني',
  system: 'إشعار نظام',
};

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  unreadCount,
  viewState,
  errorMessage,
  migrationRequired,
  isDeletingAll = false,
  onReload,
  onMarkAsRead,
  onMarkAllAsRead,
  onDeleteAll,
  onOpenCardDetails,
}) => {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [selectedNotification, setSelectedNotification] = useState<OwnerNotification | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const deleteInFlightRef = useRef(false);

  const isDeleteBusy = isDeletingAll || isConfirmingDelete;

  const visibleItems = useMemo(() => {
    if (filter === 'unread') {
      return notifications.filter((item) => !item.isRead);
    }
    return notifications;
  }, [notifications, filter]);

  const handleOpenNotification = async (item: OwnerNotification) => {
    setSelectedNotification(item);
    setActionError(null);
    if (!item.isRead) {
      const res = await onMarkAsRead(item.id);
      if (!res.ok && res.message) {
        setActionError(res.message);
      }
    }
  };

  const handleMarkAll = async () => {
    if (isMarkingAll || isDeleteBusy || unreadCount === 0) return;
    setIsMarkingAll(true);
    setActionError(null);
    try {
      const res = await onMarkAllAsRead();
      if (!res.ok && res.message) {
        setActionError(res.message);
      }
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleOpenDeleteConfirm = () => {
    if (notifications.length === 0 || isDeleteBusy) return;
    setDeleteError(null);
    setActionError(null);
    setIsDeleteConfirmOpen(true);
  };

  const handleCloseDeleteConfirm = () => {
    if (deleteInFlightRef.current || isDeleteBusy) return;
    setIsDeleteConfirmOpen(false);
    setDeleteError(null);
  };

  const handleConfirmDeleteAll = async () => {
    if (deleteInFlightRef.current || isDeleteBusy) return;

    deleteInFlightRef.current = true;
    setIsConfirmingDelete(true);
    setDeleteError(null);

    try {
      const res = await onDeleteAll();
      if (!res.ok) {
        setDeleteError(
          res.message || 'تعذر حذف جميع الإشعارات حاليًا. يرجى المحاولة مرة أخرى.'
        );
        return;
      }

      setSelectedNotification(null);
      setActionError(null);
      setDeleteError(null);
      setFilter('all');
      setIsDeleteConfirmOpen(false);
    } catch {
      setDeleteError('تعذر الاتصال بالخادم لحذف الإشعارات. يرجى المحاولة مرة أخرى.');
    } finally {
      deleteInFlightRef.current = false;
      setIsConfirmingDelete(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-lg font-extrabold text-[#F3D578]">مركز الإشعارات</h2>
          <p className="text-xs text-[#A69E88]">
            {unreadCount > 0
              ? `لديك ${unreadCount} إشعار غير مقروء مرتبط بحسابك وكروتك.`
              : 'تُعرض هنا تنبيهات الكروت وإشعارات النظام الفورية.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadCount > 0 && (
            <Button
              variant="secondary"
              onClick={() => void handleMarkAll()}
              isLoading={isMarkingAll}
              disabled={isDeleteBusy}
              leadingIcon={<CheckCheck className="h-4 w-4" aria-hidden="true" />}
            >
              تحديد الكل كمقروء
            </Button>
          )}
          {viewState !== 'loading' && notifications.length > 0 && (
            <Button
              variant="danger"
              onClick={handleOpenDeleteConfirm}
              disabled={isDeleteBusy}
              leadingIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              حذف جميع الإشعارات
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => void onReload()}
            disabled={isDeleteBusy}
            leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            تحديث
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="تصفية الإشعارات"
        className="inline-flex items-center gap-1 rounded-xl border border-[#D4AF37]/20 bg-[#121216] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          onClick={() => setFilter('all')}
          className={cn(
            'min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
            filter === 'all'
              ? 'bg-[#D4AF37] text-[#09090B] font-bold'
              : 'text-[#C8C0AA] hover:bg-white/5 hover:text-[#F3D578]'
          )}
        >
          الكل ({notifications.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          onClick={() => setFilter('unread')}
          className={cn(
            'min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer',
            filter === 'unread'
              ? 'bg-[#D4AF37] text-[#09090B] font-bold'
              : 'text-[#C8C0AA] hover:bg-white/5 hover:text-[#F3D578]'
          )}
        >
          غير مقروء ({unreadCount})
        </button>
      </div>

      {actionError && (
        <AlertBanner
          variant="error"
          title="تعذر تحديث حالة الإشعار"
          message={actionError}
        />
      )}

      {viewState === 'loading' ? (
        <LoadingState message="جارٍ تحميل الإشعارات..." />
      ) : viewState === 'error' ? (
        migrationRequired ? (
          <AlertBanner
            variant="warning"
            title="الإشعارات بانتظار تفعيل ملف التحديثات على DEV"
            message={
              errorMessage ??
              'يرجى مراجعة وتطبيق ملف SQL Migration الخاص بـ owner_notifications في لوحة Supabase DEV لتفعيل قراءة وتحديث الإشعارات.'
            }
          />
        ) : (
          <ErrorState
            title="تعذر تحميل الإشعارات"
            description={errorMessage ?? 'حدث خطأ أثناء الاتصال بالخادم.'}
            actionLabel="إعادة المحاولة"
            onAction={() => void onReload()}
          />
        )
      ) : viewState === 'empty' || visibleItems.length === 0 ? (
        <EmptyState
          title={filter === 'unread' ? 'لا توجد إشعارات غير مقروءة' : 'لا توجد إشعارات حاليًا'}
          description={
            filter === 'unread'
              ? 'تمت قراءة جميع الإشعارات الواردة.'
              : 'ستظهر هنا تنبيهات الكروت وإشعارات الحساب فور وصولها.'
          }
          actionLabel={filter === 'unread' ? 'عرض كل الإشعارات' : undefined}
          onAction={filter === 'unread' ? () => setFilter('all') : undefined}
        />
      ) : (
        <div className="space-y-2.5">
          {visibleItems.map((item) => {
            const typeLabel =
              NOTIFICATION_TYPE_LABELS_AR[item.type] ?? 'إشعار';
            return (
              <SurfaceCard
                key={item.id}
                padding="md"
                onClick={() => void handleOpenNotification(item)}
                className={cn(
                  'cursor-pointer transition-colors hover:border-[#D4AF37]/55',
                  !item.isRead && 'border-[#D4AF37]/45 bg-[#161510]'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={cn(
                        'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                        !item.isRead
                          ? 'border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F3D578]'
                          : 'border-white/10 bg-white/5 text-[#A69E88]'
                      )}
                    >
                      {item.type === 'security' ? (
                        <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <Bell className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-[#D4AF37]">{typeLabel}</span>
                        <span aria-hidden="true" className="text-[#78715E]">
                          ·
                        </span>
                        <span className="text-[#A69E88]">
                          {formatArabicDateTime(item.createdAt)}
                        </span>
                      </div>
                      <p
                        className={cn(
                          'text-sm',
                          !item.isRead
                            ? 'font-extrabold text-[#F5F0E1]'
                            : 'font-semibold text-[#C8C0AA]'
                        )}
                      >
                        {item.title}
                      </p>
                      {item.body && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-[#A69E88]">
                          {item.body}
                        </p>
                      )}
                    </div>
                  </div>

                  {!item.isRead && (
                    <span
                      aria-label="غير مقروء"
                      className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-[#D4AF37]"
                    />
                  )}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      <ModalSheet
        isOpen={selectedNotification !== null}
        onClose={() => setSelectedNotification(null)}
        title={selectedNotification?.title ?? 'تفاصيل الإشعار'}
        footer={
          <div className="flex justify-end gap-2">
            {selectedNotification?.cardId && onOpenCardDetails && (
              <Button
                variant="secondary"
                onClick={() => {
                  const cid = selectedNotification.cardId!;
                  setSelectedNotification(null);
                  onOpenCardDetails(cid);
                }}
                leadingIcon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
              >
                فتح الكارت المرتبط
              </Button>
            )}
            <Button variant="outline" onClick={() => setSelectedNotification(null)}>
              إغلاق
            </Button>
          </div>
        }
      >
        {selectedNotification && (
          <div className="space-y-3 text-sm leading-relaxed text-[#C8C0AA]">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-2 text-xs text-[#A69E88]">
              <span className="font-semibold text-[#D4AF37]">
                {NOTIFICATION_TYPE_LABELS_AR[selectedNotification.type] ?? 'إشعار'}
              </span>
              <span>{formatArabicDateTime(selectedNotification.createdAt)}</span>
            </div>
            <p className="whitespace-pre-wrap text-[#F5F0E1]">
              {selectedNotification.body || 'لا توجد تفاصيل إضافية لهذا الإشعار.'}
            </p>
          </div>
        )}
      </ModalSheet>

      <ModalSheet
        isOpen={isDeleteConfirmOpen}
        onClose={handleCloseDeleteConfirm}
        title="تأكيد حذف جميع الإشعارات"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={handleCloseDeleteConfirm}
              disabled={isDeleteBusy}
            >
              إلغاء
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleConfirmDeleteAll()}
              isLoading={isDeleteBusy}
              disabled={isDeleteBusy}
              leadingIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              نعم، احذف جميع الإشعارات
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <AlertBanner
            variant="warning"
            title="تنبيه: إجراء نهائي لا يمكن التراجع عنه"
            message="سيتم حذف جميع الإشعارات المرتبطة بحسابك نهائيًا، بما يشمل الإشعارات المقروءة وغير المقروءة."
          />
          {deleteError && (
            <AlertBanner
              variant="error"
              title="تعذر حذف الإشعارات"
              message={deleteError}
            />
          )}
        </div>
      </ModalSheet>
    </div>
  );
};
