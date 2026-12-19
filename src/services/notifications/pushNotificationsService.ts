import { PushNotifications, type ActionPerformed, type PushNotificationSchema, type Token } from '@capacitor/push-notifications';
import type { ServiceErrorCode, ServiceResult } from '../../types/service.types';
import { deviceService } from '../platform/deviceService';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

export const QREZA_PUSH_CHANNEL_ID = 'qreza_alerts';
export const QREZA_PUSH_PLATFORM = 'android';
export const MAX_PUSH_TOKEN_LENGTH = 4096;
export const PUSH_DISABLE_TIMEOUT_MS = 2500;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PushNotificationRouteTarget {
  route: 'notifications' | 'card_details';
  cardId?: string;
  notificationId?: string;
  notificationType?: string;
}

export interface PushDeviceRegistrationResult {
  action: 'inserted' | 'updated';
  platform: 'android';
  isEnabled: true;
  previousTokenDisabled: boolean;
}

export interface PushDeviceDisableResult {
  disabled: boolean;
}

export interface PushDevicesQueryError {
  code?: string;
  message?: string;
}

export interface PushDevicesClientLike {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (col1: string, val1: string) => {
        eq: (col2: string, val2: string) => {
          maybeSingle: () => PromiseLike<{
            data: { id?: string } | null;
            error: PushDevicesQueryError | null;
          }>;
        };
      };
    };
    insert: (values: {
      owner_user_id: string;
      device_token: string;
      platform: string;
      is_enabled: boolean;
      last_seen_at: string;
      updated_at: string;
    }) => PromiseLike<{
      error: PushDevicesQueryError | null;
    }>;
    update: (values: {
      platform?: string;
      is_enabled: boolean;
      last_seen_at?: string;
      updated_at: string;
    }) => {
      eq: (col1: string, val1: string) => {
        eq: (col2: string, val2: string) => PromiseLike<{
          data?: unknown[] | null;
          error: PushDevicesQueryError | null;
        }> & {
          select: (columns: string) => PromiseLike<{
            data: Array<{ id?: string }> | null;
            error: PushDevicesQueryError | null;
          }>;
        };
      };
    };
  };
}

export interface PushListenerHandleLike {
  remove: () => Promise<void> | void;
}

export interface PushNotificationsPluginLike {
  checkPermissions: () => Promise<{ receive: string }>;
  requestPermissions: () => Promise<{ receive: string }>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description: string;
    importance: 1 | 2 | 3 | 4 | 5;
    visibility: -1 | 0 | 1;
    sound?: string;
    vibration?: boolean;
  }) => Promise<void>;
  register: () => Promise<void>;
  addListener: ((
    eventName: 'registration',
    listenerFunc: (token: Token) => void
  ) => Promise<PushListenerHandleLike>) &
    ((
      eventName: 'registrationError',
      listenerFunc: (error: unknown) => void
    ) => Promise<PushListenerHandleLike>) &
    ((
      eventName: 'pushNotificationReceived',
      listenerFunc: (notification: PushNotificationSchema) => void
    ) => Promise<PushListenerHandleLike>) &
    ((
      eventName: 'pushNotificationActionPerformed',
      listenerFunc: (action: ActionPerformed) => void
    ) => Promise<PushListenerHandleLike>);
  removeAllListeners?: () => Promise<void>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asValidUuid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : undefined;
}

function asSafeNotificationType(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  return /^[a-z0-9_-]+$/i.test(trimmed) ? trimmed : undefined;
}

function mapPushDeviceError(error: PushDevicesQueryError): {
  errorCode: ServiceErrorCode;
  message: string;
} {
  const code = (error.code ?? '').toUpperCase();
  const msg = (error.message ?? '').toLowerCase();

  if (code === '42501' || msg.includes('permission denied') || msg.includes('row-level security')) {
    return {
      errorCode: 'RPC_ACCESS_DENIED',
      message: 'تعذر تحديث تسجيل جهاز الإشعارات بسبب صلاحيات الوصول.',
    };
  }
  if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist')) {
    return {
      errorCode: 'MIGRATION_REQUIRED',
      message: 'جدول أجهزة الإشعارات غير متاح حاليًا على الخادم.',
    };
  }
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  ) {
    return {
      errorCode: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بالخادم لتسجيل جهاز الإشعارات.',
    };
  }

  return {
    errorCode: 'RPC_ERROR',
    message: 'تعذر تسجيل جهاز الإشعارات حاليًا.',
  };
}

function normalizePushToken(rawToken: string | null | undefined): string | null {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > MAX_PUSH_TOKEN_LENGTH) return null;
  return trimmed;
}

/**
 * Parses safe navigation intent exclusively from validated UUID/allowlisted data fields.
 * Never trusts notification title/body text and never grants data access on its own.
 */
export function parsePushNotificationTarget(
  rawData: unknown
): PushNotificationRouteTarget {
  if (!isPlainRecord(rawData)) {
    return { route: 'notifications' };
  }

  const cardId = asValidUuid(rawData.card_id ?? rawData.cardId);
  const notificationId = asValidUuid(rawData.notification_id ?? rawData.notificationId);
  const notificationType = asSafeNotificationType(
    rawData.notification_type ?? rawData.type
  );
  const rawRoute = typeof rawData.route === 'string' ? rawData.route.trim() : '';

  if (cardId && (rawRoute === '' || rawRoute === 'card_details')) {
    return {
      route: 'card_details',
      cardId,
      ...(notificationId ? { notificationId } : {}),
      ...(notificationType ? { notificationType } : {}),
    };
  }

  return {
    route: 'notifications',
    ...(cardId ? { cardId } : {}),
    ...(notificationId ? { notificationId } : {}),
    ...(notificationType ? { notificationType } : {}),
  };
}

/**
 * Disables a single device token strictly scoped to the authenticated owner.
 * Never deletes records and never touches other devices belonging to the same user.
 */
export async function executeDisablePushDeviceToken(
  client: PushDevicesClientLike | null,
  ownerUserId: string | null | undefined,
  deviceToken: string | null | undefined,
  options?: { nowIso?: string }
): Promise<ServiceResult<PushDeviceDisableResult>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message: supabaseConfigStatus.message ?? 'إعدادات الاتصال بـ Supabase غير مكتملة.',
    };
  }

  const cleanUserId = (ownerUserId ?? '').trim();
  if (!cleanUserId) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'لا يوجد مستخدم مسجل دخول لتعطيل جهاز الإشعارات.',
    };
  }

  const cleanToken = normalizePushToken(deviceToken);
  if (!cleanToken) {
    return {
      ok: true,
      data: { disabled: false },
      message: 'لا يوجد رمز جهاز نشط لتعطيله.',
    };
  }

  const nowIso = options?.nowIso ?? new Date().toISOString();

  try {
    const updateRes = await client
      .from('user_push_devices')
      .update({
        is_enabled: false,
        updated_at: nowIso,
      })
      .eq('owner_user_id', cleanUserId)
      .eq('device_token', cleanToken);

    if (updateRes.error) {
      const mapped = mapPushDeviceError(updateRes.error);
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    return {
      ok: true,
      data: { disabled: true },
      message: 'تم تعطيل إشعارات هذا الجهاز عند تسجيل الخروج.',
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'تعذر تعطيل جهاز الإشعارات بسبب مشكلة في الشبكة.',
    };
  }
}

/**
 * Registers or refreshes an Android FCM token in public.user_push_devices for the
 * authenticated user only. Prevents duplicate rows, updates last_seen_at/updated_at,
 * and disables the previous token when rotated on the same account.
 * Never logs raw device tokens.
 */
export async function executeRegisterPushDeviceToken(
  client: PushDevicesClientLike | null,
  ownerUserId: string | null | undefined,
  deviceToken: string | null | undefined,
  options?: {
    previousToken?: string | null;
    nowIso?: string;
    shouldAbort?: () => boolean;
    canCompensate?: () => Promise<boolean> | boolean;
  }
): Promise<ServiceResult<PushDeviceRegistrationResult>> {
  if (!client) {
    return {
      ok: false,
      errorCode: 'ENV_NOT_CONFIGURED',
      message: supabaseConfigStatus.message ?? 'إعدادات الاتصال بـ Supabase غير مكتملة.',
    };
  }

  const cleanUserId = (ownerUserId ?? '').trim();
  if (!cleanUserId) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'يجب تسجيل الدخول قبل تسجيل جهاز الإشعارات.',
    };
  }

  const cleanToken = normalizePushToken(deviceToken);
  if (!cleanToken) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'رمز جهاز الإشعارات غير صالح.',
    };
  }

  const shouldAbort = options?.shouldAbort ?? (() => false);
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const cleanPreviousToken = normalizePushToken(options?.previousToken);
  let previousTokenDisabled = false;

  const compensateIfAborted = async (): Promise<boolean> => {
    if (!shouldAbort()) return false;
    // Do NOT attempt a client-side RLS UPDATE blindly once the Supabase session has ended.
    if (options?.canCompensate) {
      try {
        const sessionActive = await options.canCompensate();
        if (!sessionActive) {
          return true;
        }
      } catch {
        return true;
      }
    }
    try {
      await executeDisablePushDeviceToken(client, cleanUserId, cleanToken, {
        nowIso: new Date().toISOString(),
      });
    } catch {
      // Defensive best-effort compensation must never throw
    }
    return true;
  };

  try {
    if (shouldAbort()) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'تم إلغاء تسجيل الجهاز بسبب انتهاء الجلسة.',
      };
    }

    // 1. If the token rotated for the same user, disable the old token only.
    if (cleanPreviousToken && cleanPreviousToken !== cleanToken) {
      const disablePrevRes = await executeDisablePushDeviceToken(
        client,
        cleanUserId,
        cleanPreviousToken,
        { nowIso }
      );
      previousTokenDisabled = disablePrevRes.ok && Boolean(disablePrevRes.data?.disabled);
    }

    if (shouldAbort()) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'تم إلغاء تسجيل الجهاز بسبب انتهاء الجلسة.',
      };
    }

    // 2. Check whether this owner already owns a row for this token (prevents duplicates).
    const existingRes = await client
      .from('user_push_devices')
      .select('id')
      .eq('owner_user_id', cleanUserId)
      .eq('device_token', cleanToken)
      .maybeSingle();

    if (existingRes.error) {
      const mapped = mapPushDeviceError(existingRes.error);
      return {
        ok: false,
        errorCode: mapped.errorCode,
        message: mapped.message,
      };
    }

    if (shouldAbort()) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'تم إلغاء تسجيل الجهاز بسبب انتهاء الجلسة.',
      };
    }

    if (existingRes.data?.id) {
      const updateRes = await client
        .from('user_push_devices')
        .update({
          platform: QREZA_PUSH_PLATFORM,
          is_enabled: true,
          last_seen_at: nowIso,
          updated_at: nowIso,
        })
        .eq('owner_user_id', cleanUserId)
        .eq('device_token', cleanToken);

      if (updateRes.error) {
        const mapped = mapPushDeviceError(updateRes.error);
        return {
          ok: false,
          errorCode: mapped.errorCode,
          message: mapped.message,
        };
      }

      if (await compensateIfAborted()) {
        return {
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          message: 'تم تعطيل الرمز فورًا لأن الجلسة انتهت أثناء التسجيل.',
        };
      }

      return {
        ok: true,
        data: {
          action: 'updated',
          platform: QREZA_PUSH_PLATFORM,
          isEnabled: true,
          previousTokenDisabled,
        },
        message: 'تم تحديث تسجيل جهاز الإشعارات.',
      };
    }

    // 3. Insert new row for this device token.
    const insertRes = await client.from('user_push_devices').insert({
      owner_user_id: cleanUserId,
      device_token: cleanToken,
      platform: QREZA_PUSH_PLATFORM,
      is_enabled: true,
      last_seen_at: nowIso,
      updated_at: nowIso,
    });

    if (!insertRes.error) {
      if (await compensateIfAborted()) {
        return {
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          message: 'تم تعطيل الرمز فورًا لأن الجلسة انتهت أثناء التسجيل.',
        };
      }

      return {
        ok: true,
        data: {
          action: 'inserted',
          platform: QREZA_PUSH_PLATFORM,
          isEnabled: true,
          previousTokenDisabled,
        },
        message: 'تم تسجيل جهاز الإشعارات بنجاح.',
      };
    }

    // 4. Handle unique_violation race condition gracefully without widening RLS.
    const errCode = (insertRes.error.code ?? '').toUpperCase();
    if (errCode === '23505') {
      if (shouldAbort()) {
        return {
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          message: 'تم إلغاء تسجيل الجهاز بسبب انتهاء الجلسة.',
        };
      }

      const retryUpdate = await client
        .from('user_push_devices')
        .update({
          platform: QREZA_PUSH_PLATFORM,
          is_enabled: true,
          last_seen_at: nowIso,
          updated_at: nowIso,
        })
        .eq('owner_user_id', cleanUserId)
        .eq('device_token', cleanToken)
        .select('id');

      if (!retryUpdate.error && (retryUpdate.data?.length ?? 0) > 0) {
        if (await compensateIfAborted()) {
          return {
            ok: false,
            errorCode: 'UNAUTHENTICATED',
            message: 'تم تعطيل الرمز فورًا لأن الجلسة انتهت أثناء التسجيل.',
          };
        }

        return {
          ok: true,
          data: {
            action: 'updated',
            platform: QREZA_PUSH_PLATFORM,
            isEnabled: true,
            previousTokenDisabled,
          },
          message: 'تم تحديث تسجيل جهاز الإشعارات.',
        };
      }

      return {
        ok: false,
        errorCode: 'RPC_ACCESS_DENIED',
        message:
          'هذا الجهاز مسجل حاليًا لحساب آخر. سجّل الخروج من الحساب السابق لإتاحة ربط الإشعارات.',
      };
    }

    const mapped = mapPushDeviceError(insertRes.error);
    return {
      ok: false,
      errorCode: mapped.errorCode,
      message: mapped.message,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'تعذر تسجيل جهاز الإشعارات بسبب مشكلة في الشبكة.',
    };
  }
}

export interface ForegroundPushPreview {
  title?: string | null;
  body?: string | null;
  ownerUserId?: string | null;
  receivedAt?: string | null;
}

export interface PushManagerHandlers {
  onForegroundNotification?: (
    target: PushNotificationRouteTarget,
    preview?: ForegroundPushPreview
  ) => void;
  onNotificationOpened?: (target: PushNotificationRouteTarget) => void;
}

export interface PushManagerDeps {
  getRuntime: () => 'web' | 'capacitor_android';
  getClient: () => PushDevicesClientLike | null;
  getPlugin: () => PushNotificationsPluginLike;
  canDisableToken?: (ownerUserId: string) => Promise<boolean> | boolean;
  disableTimeoutMs?: number;
}

function waitWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<void> {
  if (timeoutMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, timeoutMs);

    promise.then(
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      }
    );
  });
}

export function createPushNotificationManager(deps: PushManagerDeps) {
  const disableTimeoutMs = deps.disableTimeoutMs ?? PUSH_DISABLE_TIMEOUT_MS;
  let activeUserId: string | null = null;
  let activeToken: string | null = null;
  let lastAttemptedUserId: string | null = null;
  let lastAttemptedToken: string | null = null;
  const knownSessionTokens = new Set<string>();
  const inFlightRegistrations = new Set<Promise<void>>();
  let registrationChain: Promise<void> = Promise.resolve();
  let handles: PushListenerHandleLike[] = [];
  let isListening = false;
  let currentHandlers: PushManagerHandlers = {};
  let startGeneration = 0;

  const removeListeners = async () => {
    const toRemove = handles;
    handles = [];
    isListening = false;
    for (const handle of toRemove) {
      try {
        await handle.remove();
      } catch {
        // Ignore plugin cleanup errors
      }
    }
    const plugin = deps.getPlugin();
    if (plugin.removeAllListeners) {
      try {
        await plugin.removeAllListeners();
      } catch {
        // Ignore plugin cleanup errors
      }
    }
  };

  const disableTokensSafely = async (
    targetUserId: string,
    tokens: string[],
    pending: Array<Promise<void>>
  ): Promise<void> => {
    const deadlineMs = Date.now() + disableTimeoutMs;
    const remainingMs = () => Math.max(0, deadlineMs - Date.now());

    if (pending.length > 0 && remainingMs() > 0) {
      await waitWithTimeout(Promise.allSettled(pending), remainingMs());
    }

    if (!targetUserId || tokens.length === 0 || remainingMs() <= 0) {
      return;
    }

    const disableJobs = tokens.map((token) =>
      executeDisablePushDeviceToken(deps.getClient(), targetUserId, token).catch(() => ({
        ok: false as const,
        errorCode: 'NETWORK_ERROR' as const,
        message: 'تعذر تعطيل جهاز الإشعارات.',
      }))
    );

    await waitWithTimeout(Promise.allSettled(disableJobs), remainingMs());
  };

  const attachListeners = async (generation: number) => {
    if (isListening) return;
    const plugin = deps.getPlugin();
    isListening = true;

    const regHandle = await plugin.addListener('registration', (tokenEvent: Token) => {
      if (generation !== startGeneration) return;
      const boundUserId = activeUserId;
      if (!boundUserId) return;

      const nextToken = normalizePushToken(tokenEvent?.value);
      if (!nextToken) return;

      lastAttemptedUserId = boundUserId;
      lastAttemptedToken = nextToken;
      knownSessionTokens.add(nextToken);

      const isStale = () =>
        generation !== startGeneration || activeUserId !== boundUserId;

      const task = registrationChain
        .catch(() => undefined)
        .then(async () => {
          if (isStale()) return;

          const previousToken =
            activeUserId === boundUserId ? activeToken : null;

          const canCompensate = deps.canDisableToken
            ? () => deps.canDisableToken!(boundUserId)
            : undefined;

          const res = await executeRegisterPushDeviceToken(
            deps.getClient(),
            boundUserId,
            nextToken,
            {
              previousToken,
              shouldAbort: isStale,
              canCompensate,
            }
          );

          if (isStale()) {
            // Defensive safeguard: if registration succeeded right as session changed,
            // disable only when an active auth session for boundUserId still exists.
            if (res.ok) {
              let allowed = true;
              if (canCompensate) {
                try {
                  allowed = await canCompensate();
                } catch {
                  allowed = false;
                }
              }
              if (allowed) {
                await executeDisablePushDeviceToken(
                  deps.getClient(),
                  boundUserId,
                  nextToken
                ).catch(() => undefined);
              }
            }
            return;
          }

          if (res.ok) {
            activeToken = nextToken;
          }
        })
        .catch(() => undefined);

      inFlightRegistrations.add(task);
      registrationChain = task;
      void task.finally(() => {
        inFlightRegistrations.delete(task);
      });
    });

    const errHandle = await plugin.addListener('registrationError', () => {
      // Intentionally do not log raw native registration error payloads or tokens
    });

    const recvHandle = await plugin.addListener(
      'pushNotificationReceived',
      (notification: PushNotificationSchema) => {
        if (generation !== startGeneration || !activeUserId) return;
        const target = parsePushNotificationTarget(notification?.data);
        const rawData = isPlainRecord(notification?.data) ? notification.data : undefined;
        const rawOwnerId = rawData?.owner_user_id ?? rawData?.ownerUserId;
        const ownerUserId =
          typeof rawOwnerId === 'string' && rawOwnerId.trim().length > 0
            ? rawOwnerId.trim()
            : null;
        const preview: ForegroundPushPreview = {
          title: typeof notification?.title === 'string' ? notification.title : null,
          body: typeof notification?.body === 'string' ? notification.body : null,
          ownerUserId,
          receivedAt: new Date().toISOString(),
        };
        currentHandlers.onForegroundNotification?.(target, preview);
      }
    );

    const actionHandle = await plugin.addListener(
      'pushNotificationActionPerformed',
      (action: ActionPerformed) => {
        if (generation !== startGeneration) return;
        const target = parsePushNotificationTarget(action?.notification?.data);
        currentHandlers.onNotificationOpened?.(target);
      }
    );

    if (generation !== startGeneration) {
      await regHandle.remove();
      await errHandle.remove();
      await recvHandle.remove();
      await actionHandle.remove();
      return;
    }

    handles = [regHandle, errHandle, recvHandle, actionHandle];
  };

  return {
    getActiveToken(): string | null {
      return activeToken;
    },

    getActiveUserId(): string | null {
      return activeUserId;
    },

    async waitForPendingRegistrations(): Promise<void> {
      const pending = Array.from(inFlightRegistrations);
      if (pending.length > 0) {
        await Promise.allSettled(pending);
      }
    },

    async start(userId: string, handlers: PushManagerHandlers = {}): Promise<void> {
      const cleanUserId = userId.trim();
      if (!cleanUserId) return;

      currentHandlers = handlers;
      if (deps.getRuntime() !== 'capacitor_android') {
        activeUserId = cleanUserId;
        return;
      }

      if (activeUserId && activeUserId !== cleanUserId) {
        const previousUserId = activeUserId;
        const previousTokens = Array.from(
          new Set(
            [...knownSessionTokens, activeToken ?? '', lastAttemptedToken ?? ''].filter(
              Boolean
            )
          )
        );
        const pending = Array.from(inFlightRegistrations);

        startGeneration += 1;
        activeUserId = null;
        activeToken = null;
        lastAttemptedUserId = null;
        lastAttemptedToken = null;
        knownSessionTokens.clear();

        await removeListeners();
        await disableTokensSafely(previousUserId, previousTokens, pending);
      }

      activeUserId = cleanUserId;
      const generation = ++startGeneration;

      try {
        const plugin = deps.getPlugin();

        // Ensure QREZA notification channel exists on Android 8+
        if (plugin.createChannel) {
          try {
            await plugin.createChannel({
              id: QREZA_PUSH_CHANNEL_ID,
              name: 'تنبيهات QREZA',
              description: 'تنبيهات زوار المركبات وإشعارات الكروت من تطبيق QREZA',
              importance: 4,
              visibility: 0,
              sound: 'default',
              vibration: true,
            });
          } catch {
            // Channel may already exist or be unsupported on older Android APIs
          }
        }

        const currentPerm = await plugin.checkPermissions();
        let receiveStatus = currentPerm.receive;
        if (receiveStatus === 'prompt' || receiveStatus === 'prompt-with-rationale') {
          const reqPerm = await plugin.requestPermissions();
          receiveStatus = reqPerm.receive;
        }

        if (generation !== startGeneration || activeUserId !== cleanUserId) {
          return;
        }

        if (receiveStatus !== 'granted') {
          return;
        }

        await attachListeners(generation);
        if (generation !== startGeneration || activeUserId !== cleanUserId) {
          return;
        }

        await plugin.register();
      } catch {
        // Never disrupt app startup or auth flow when FCM registration fails
        // (for example, when google-services.json has not been added yet).
      }
    },

    async disableCurrentDevice(ownerUserId?: string | null): Promise<void> {
      const targetUserId = (
        ownerUserId ??
        activeUserId ??
        lastAttemptedUserId ??
        ''
      ).trim();
      const tokensToDisable = Array.from(
        new Set(
          [...knownSessionTokens, activeToken ?? '', lastAttemptedToken ?? ''].filter(
            Boolean
          )
        )
      );
      const pending = Array.from(inFlightRegistrations);

      activeUserId = null;
      activeToken = null;
      lastAttemptedUserId = null;
      lastAttemptedToken = null;
      knownSessionTokens.clear();
      startGeneration += 1;

      if (deps.getRuntime() === 'capacitor_android') {
        await removeListeners();
      }

      try {
        await disableTokensSafely(targetUserId, tokensToDisable, pending);
      } catch {
        // Logout must never be blocked by push device deactivation failures
      }
    },

    async stop(): Promise<void> {
      startGeneration += 1;
      activeUserId = null;
      currentHandlers = {};
      if (deps.getRuntime() === 'capacitor_android') {
        await removeListeners();
      }
    },
  };
}

export const pushNotificationsService = createPushNotificationManager({
  getRuntime: () => deviceService.runtime,
  getClient: () => supabase as unknown as PushDevicesClientLike | null,
  getPlugin: () => PushNotifications as unknown as PushNotificationsPluginLike,
  disableTimeoutMs: PUSH_DISABLE_TIMEOUT_MS,
  canDisableToken: async (ownerUserId: string) => {
    if (!supabase) return false;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.user?.id) {
        return false;
      }
      return data.session.user.id === ownerUserId;
    } catch {
      return false;
    }
  },
});
