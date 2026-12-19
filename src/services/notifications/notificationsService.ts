import type { OwnerNotification, ServiceErrorCode, ServiceResult } from '../../types/service.types';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function isNetworkMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed')
  );
}

function isMissingTableOrColumn(codeRaw?: string, msgRaw?: string): boolean {
  const code = (codeRaw ?? '').toUpperCase();
  const msg = (msgRaw ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function parseTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function dedupeAndSortNotifications(
  items: OwnerNotification[]
): OwnerNotification[] {
  const byId = new Map<string, OwnerNotification>();
  for (const item of items) {
    if (!item.id) continue;
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    const existingMs = parseTimestampMs(existing.createdAt);
    const candidateMs = parseTimestampMs(item.createdAt);
    byId.set(item.id, candidateMs >= existingMs ? item : existing);
  }

  return Array.from(byId.values()).sort(
    (a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt)
  );
}

export function normalizeOwnerNotificationRow(raw: unknown): OwnerNotification | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const id = asNonEmptyString(raw.id);
  if (!id) {
    return null;
  }

  const type =
    asNonEmptyString(raw.notification_type) ??
    asNonEmptyString(raw.type) ??
    'system';

  const title =
    asNonEmptyString(raw.title) ??
    asNonEmptyString(raw.subject) ??
    'إشعار جديد من QREZA';

  const body =
    asNonEmptyString(raw.body) ??
    asNonEmptyString(raw.message) ??
    asNonEmptyString(raw.content) ??
    '';

  const readAt = asNonEmptyString(raw.read_at);
  const isRead =
    typeof raw.is_read === 'boolean'
      ? raw.is_read
      : Boolean(readAt);

  const createdAt =
    asNonEmptyString(raw.created_at) ?? new Date().toISOString();

  const cardId = asNonEmptyString(raw.card_id);
  const metadata = isPlainRecord(raw.metadata) ? raw.metadata : null;

  return {
    id,
    type,
    title,
    body,
    cardId,
    isRead,
    readAt,
    createdAt,
    metadata,
  };
}

export interface NotificationsClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        order: (
          column: string,
          opts?: { ascending?: boolean }
        ) => {
          limit: (count: number) => PromiseLike<{
            data: unknown[] | null;
            error: { code?: string; message?: string } | null;
          }>;
        };
      };
    };
  };
}

export async function executeFetchOwnerNotifications(
  client: NotificationsClientLike | null
): Promise<ServiceResult<OwnerNotification[]>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message:
        supabaseConfigStatus.message ??
        'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
    };
  }

  try {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'يجب تسجيل الدخول لعرض الإشعارات.',
      };
    }

    const currentUserId = userData.user.id;

    const { data, error } = await client
      .from('owner_notifications')
      .select('*')
      .eq('owner_user_id', currentUserId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isNetworkMessage(error.message ?? '')) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: 'تعذر الاتصال بالخادم لجلب الإشعارات. تحقق من الإنترنت.',
        };
      }
      if (isMissingTableOrColumn(error.code, error.message)) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message:
            'جدول أو حقول الإشعارات تتطلب تطبيق ملف تحديثات الإشعارات (SQL Migration) على قاعدة DEV.',
        };
      }
      const code = (error.code ?? '').toUpperCase();
      if (code === '42501' || (error.message ?? '').toLowerCase().includes('permission')) {
        return {
          ok: false,
          errorCode: 'RPC_ACCESS_DENIED',
          message: 'تعذر الوصول للإشعارات بسبب صلاحيات RLS على الخادم.',
        };
      }

      return {
        ok: false,
        errorCode: 'RPC_ERROR',
        message: 'تعذر جلب الإشعارات حاليًا. يرجى المحاولة مرة أخرى.',
      };
    }

    const rawList: OwnerNotification[] = [];
    for (const row of data ?? []) {
      if (isPlainRecord(row)) {
        const rowOwnerId = asNonEmptyString(row.owner_user_id);
        if (rowOwnerId && rowOwnerId !== currentUserId) {
          continue;
        }
      }
      const normalized = normalizeOwnerNotificationRow(row);
      if (normalized) {
        rawList.push(normalized);
      }
    }

    const list = dedupeAndSortNotifications(rawList);

    return {
      ok: true,
      data: list,
      message: list.length === 0 ? 'لا توجد إشعارات حاليًا.' : 'تم جلب الإشعارات بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkMessage(msg) ? 'NETWORK_ERROR' : 'UNKNOWN',
      message: 'تعذر الاتصال بالخادم لجلب الإشعارات.',
    };
  }
}

export interface DeleteNotificationsClientLike {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
  from: (table: string) => {
    delete: (options?: { count?: 'exact' | 'planned' | 'estimated' }) => {
      eq: (
        column: string,
        value: string
      ) => PromiseLike<{
        data?: unknown[] | null;
        count?: number | null;
        error: { code?: string; message?: string } | null;
      }>;
    };
  };
}

export async function executeDeleteAllOwnerNotifications(
  client: DeleteNotificationsClientLike | null
): Promise<ServiceResult<{ deletedCount: number | null }>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message:
        supabaseConfigStatus.message ??
        'إعدادات الاتصال بقاعدة بيانات Supabase غير مكتملة.',
    };
  }

  try {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'يجب تسجيل الدخول لحذف الإشعارات.',
      };
    }

    const currentUserId = userData.user.id?.trim();
    if (!currentUserId) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'يجب تسجيل الدخول لحذف الإشعارات.',
      };
    }

    const { error, count } = await client
      .from('owner_notifications')
      .delete({ count: 'exact' })
      .eq('owner_user_id', currentUserId);

    if (error) {
      const msg = error.message ?? '';
      const code = (error.code ?? '').toUpperCase();

      if (isNetworkMessage(msg)) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: 'تعذر الاتصال بالخادم لحذف الإشعارات. تحقق من الإنترنت وحاول مرة أخرى.',
        };
      }
      if (isMissingTableOrColumn(code, msg)) {
        return {
          ok: false,
          errorCode: 'MIGRATION_REQUIRED',
          message: 'تعذر العثور على جدول أو حقول الإشعارات في قاعدة البيانات.',
        };
      }
      if (
        code === '42501' ||
        msg.toLowerCase().includes('permission') ||
        msg.toLowerCase().includes('row-level security')
      ) {
        return {
          ok: false,
          errorCode: 'RPC_ACCESS_DENIED',
          message: 'ليست لديك صلاحية حذف الإشعارات من قاعدة البيانات. يرجى المحاولة لاحقًا.',
        };
      }

      return {
        ok: false,
        errorCode: 'RPC_ERROR',
        message: 'تعذر حذف جميع الإشعارات حاليًا. يرجى المحاولة مرة أخرى.',
      };
    }

    const deletedCount =
      typeof count === 'number' && Number.isFinite(count) ? count : null;

    return {
      ok: true,
      data: { deletedCount },
      message:
        deletedCount === 0
          ? 'لا توجد إشعارات لحذفها.'
          : 'تم حذف جميع الإشعارات بنجاح.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      errorCode: isNetworkMessage(msg) ? 'NETWORK_ERROR' : 'UNKNOWN',
      message: isNetworkMessage(msg)
        ? 'تعذر الاتصال بالخادم لحذف الإشعارات. تحقق من الإنترنت وحاول مرة أخرى.'
        : 'حدث خطأ غير متوقع أثناء حذف الإشعارات.',
    };
  }
}

function mapWriteError(codeRaw?: string, msgRaw?: string): { errorCode: ServiceErrorCode; message: string } {
  if (isMissingTableOrColumn(codeRaw, msgRaw)) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message: 'يتطلب تحديث حالة الإشعار تطبيق ملف Migration الخاص بالإشعارات على قاعدة DEV.',
    };
  }
  return {
    errorCode: 'RPC_ERROR',
    message: 'تعذر تحديث حالة قراءة الإشعار حاليًا.',
  };
}

export const notificationsService = {
  async fetchNotifications(): Promise<ServiceResult<OwnerNotification[]>> {
    return executeFetchOwnerNotifications(
      supabase as unknown as NotificationsClientLike | null
    );
  },

  async markAsRead(notificationId: string): Promise<ServiceResult<void>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: supabaseConfigStatus.message ?? 'إعدادات Supabase غير مكتملة.',
      };
    }

    try {
      const rpcRes = await supabase.rpc('mark_owner_notification_read', {
        p_notification_id: notificationId,
      });

      if (!rpcRes.error) {
        return { ok: true, message: 'تم تحديد الإشعار كمقروء.' };
      }

      const code = (rpcRes.error.code ?? '').toUpperCase();
      if (code === '42883' || code === 'PGRST202') {
        const { data: userData, error: userErr } = await supabase.auth.getUser();
        if (userErr || !userData.user) {
          return {
            ok: false,
            errorCode: 'UNAUTHENTICATED',
            message: 'يجب تسجيل الدخول لتحديث الإشعار.',
          };
        }

        const nowIso = new Date().toISOString();
        const { error: updateErr } = await supabase
          .from('owner_notifications')
          .update({ is_read: true, read_at: nowIso })
          .eq('id', notificationId)
          .eq('owner_user_id', userData.user.id);

        if (updateErr) {
          const mapped = mapWriteError(updateErr.code, updateErr.message);
          return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
        }
        return { ok: true, message: 'تم تحديد الإشعار كمقروء.' };
      }

      const mapped = mapWriteError(rpcRes.error.code, rpcRes.error.message);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لتحديث الإشعار.',
      };
    }
  },

  async markAllAsRead(): Promise<ServiceResult<void>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: supabaseConfigStatus.message ?? 'إعدادات Supabase غير مكتملة.',
      };
    }

    try {
      const rpcRes = await supabase.rpc('mark_all_owner_notifications_read');
      if (!rpcRes.error) {
        return { ok: true, message: 'تم تحديد جميع الإشعارات كمقروءة.' };
      }

      const code = (rpcRes.error.code ?? '').toUpperCase();
      if (code === '42883' || code === 'PGRST202') {
        const { data: userData, error: userErr } = await supabase.auth.getUser();
        if (userErr || !userData.user) {
          return {
            ok: false,
            errorCode: 'UNAUTHENTICATED',
            message: 'يجب تسجيل الدخول لتحديث الإشعارات.',
          };
        }

        const nowIso = new Date().toISOString();
        const { error: updateErr } = await supabase
          .from('owner_notifications')
          .update({ is_read: true, read_at: nowIso })
          .eq('owner_user_id', userData.user.id)
          .eq('is_read', false);

        if (updateErr) {
          const mapped = mapWriteError(updateErr.code, updateErr.message);
          return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
        }
        return { ok: true, message: 'تم تحديد جميع الإشعارات كمقروءة.' };
      }

      const mapped = mapWriteError(rpcRes.error.code, rpcRes.error.message);
      return { ok: false, errorCode: mapped.errorCode, message: mapped.message };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لتحديث الإشعارات.',
      };
    }
  },

  async deleteAllNotifications(): Promise<ServiceResult<{ deletedCount: number | null }>> {
    return executeDeleteAllOwnerNotifications(
      supabase as unknown as DeleteNotificationsClientLike | null
    );
  },
};
