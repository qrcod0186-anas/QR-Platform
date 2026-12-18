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

    const { data, error } = await client
      .from('owner_notifications')
      .select('*')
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

    const list: OwnerNotification[] = [];
    for (const row of data ?? []) {
      const normalized = normalizeOwnerNotificationRow(row);
      if (normalized) {
        list.push(normalized);
      }
    }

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
        const nowIso = new Date().toISOString();
        const { error: updateErr } = await supabase
          .from('owner_notifications')
          .update({ is_read: true, read_at: nowIso })
          .eq('id', notificationId);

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
        const nowIso = new Date().toISOString();
        const { error: updateErr } = await supabase
          .from('owner_notifications')
          .update({ is_read: true, read_at: nowIso })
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
};
