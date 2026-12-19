// Shared FCM HTTP v1 helper for Supabase Edge Functions (Deno / Node 22 compatible).
// Secrets are read strictly from server environment variables — never hardcoded or logged.
// Do NOT log device tokens, access tokens, private keys, or full FCM response bodies.

export const QREZA_FCM_CHANNEL_ID = 'qreza_alerts';

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_MESSAGING_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT_ID_REGEX = /^[a-z0-9-]+$/i;

export interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface FcmNotificationInput {
  ownerUserId: string;
  notificationId?: string | null;
  cardId?: string | null;
  notificationType?: string | null;
  title?: string | null;
  body?: string | null;
}

export type FcmDispatchOutcome =
  | 'sent'
  | 'partial_retryable'
  | 'retryable_failure'
  | 'permanent_failure'
  | 'config_error'
  | 'skipped';

export type FcmSendErrorClass =
  | 'permanent_token_invalid'
  | 'retryable'
  | 'config_error';

export type FcmDeliveryAttemptStatus =
  | 'sending'
  | 'sent'
  | 'retryable_failed'
  | 'permanent_failed'
  | 'config_error';

export type FcmNotificationDispatchStatus =
  | 'processing'
  | 'completed'
  | 'no_enabled_devices'
  | 'retryable_failed'
  | 'config_error'
  | 'exhausted';

export const DEFAULT_FCM_LEASE_SECONDS = 60;

export interface FcmDispatchSummary {
  outcome: FcmDispatchOutcome;
  attempted: number;
  sent: number;
  skippedAlreadySent: number;
  skippedInFlight: number;
  skippedPermanentFailed: number;
  failed: number;
  retryableFailed: number;
  permanentFailed: number;
  configFailed: number;
  stateWriteFailures: number;
  tokenDisableFailures: number;
  disabledCount: number;
  deferredDevices: number;
  budgetExhausted: boolean;
  skippedReason?:
    | 'firebase_env_missing'
    | 'firebase_env_invalid'
    | 'no_enabled_devices'
    | 'oauth_token_failed'
    | 'device_lookup_failed'
    | 'notification_already_completed'
    | 'notification_no_enabled_devices'
    | 'notification_in_flight'
    | 'notification_config_error'
    | 'notification_exhausted'
    | 'notification_dispatch_claim_failed';
}

export interface PushDevicesAdminStore {
  listEnabledAndroidTokens(
    ownerUserId: string
  ): Promise<{ ok: true; tokens: string[] } | { ok: false }>;
  disableToken(
    ownerUserId: string,
    deviceToken: string,
    nowIso: string
  ): Promise<boolean>;
}

export type ClaimFcmAttemptResult =
  | {
      ok: true;
      claimed: true;
      status: 'sending';
      attemptCount: number;
      leaseToken: string;
      leaseExpiresAt: string;
    }
  | {
      ok: true;
      claimed: false;
      status: FcmDeliveryAttemptStatus | 'conflict';
      attemptCount: number;
      leaseExpiresAt?: string | null;
    }
  | {
      ok: false;
      errorCode: string;
    };

export type CompleteFcmAttemptResult =
  | {
      ok: true;
      updated: boolean;
      status: FcmDeliveryAttemptStatus | 'missing';
    }
  | {
      ok: false;
      errorCode: string;
    };

/**
 * Persistent atomic lease-based store backed by `public.fcm_delivery_attempts`
 * RPCs (`claim_fcm_delivery_attempt` / `complete_fcm_delivery_attempt`).
 * Stores ONLY SHA-256 hex digest of device tokens (`deviceTokenHash`).
 */
export interface FcmDeliveryAttemptStore {
  claimAttempt(params: {
    notificationId: string;
    deviceTokenHash: string;
    leaseSeconds: number;
    nowIso: string;
    allowConfigErrorRetry?: boolean;
  }): Promise<ClaimFcmAttemptResult>;
  completeAttempt(params: {
    notificationId: string;
    deviceTokenHash: string;
    leaseToken: string;
    status: Exclude<FcmDeliveryAttemptStatus, 'sending'>;
    errorCode: string | null;
    nowIso: string;
  }): Promise<CompleteFcmAttemptResult>;
}

export type ClaimFcmNotificationDispatchResult =
  | {
      ok: true;
      claimed: true;
      status: 'processing';
      attemptCount: number;
      leaseToken: string;
      leaseExpiresAt: string;
    }
  | {
      ok: true;
      claimed: false;
      status: FcmNotificationDispatchStatus | 'conflict';
      attemptCount: number;
      leaseExpiresAt?: string | null;
    }
  | {
      ok: false;
      errorCode: string;
    };

export type CompleteFcmNotificationDispatchResult =
  | {
      ok: true;
      updated: boolean;
      status: FcmNotificationDispatchStatus | 'missing';
      attemptCount?: number;
    }
  | {
      ok: false;
      errorCode: string;
    };

/**
 * Persistent notification-level dispatch store backed by
 * `public.fcm_notification_dispatches` RPCs (`claim_fcm_notification_dispatch`
 * / `complete_fcm_notification_dispatch`).
 * Ensures missed Webhooks, pre-claim DB failures, zero-device notifications,
 * and exhausted retry counts are all tracked durably without relying on a
 * per-device row existing first.
 */
export interface FcmNotificationDispatchStore {
  claimDispatch(params: {
    notificationId: string;
    leaseSeconds: number;
    maxAttempts: number;
    nowIso: string;
    allowConfigErrorRetry?: boolean;
    allowExhaustedRetry?: boolean;
  }): Promise<ClaimFcmNotificationDispatchResult>;
  completeDispatch(params: {
    notificationId: string;
    leaseToken: string;
    status: Exclude<FcmNotificationDispatchStatus, 'processing'>;
    errorCode: string | null;
    maxAttempts: number;
    nowIso: string;
  }): Promise<CompleteFcmNotificationDispatchResult>;
}

export interface FcmPendingRetryStore {
  listPendingNotificationIds(params: {
    limit: number;
    maxAttempts: number;
    nowIso: string;
    includeConfigErrors: boolean;
    includeExhausted?: boolean;
  }): Promise<{ ok: true; notificationIds: string[] } | { ok: false }>;
  getNotificationById(
    notificationId: string
  ): Promise<
    | { ok: true; notification: FcmNotificationInput | null }
    | { ok: false }
  >;
  countExhausted?(params: {
    maxAttempts: number;
  }): Promise<
    | { ok: true; notifications: number; deviceAttempts: number }
    | { ok: false }
  >;
}

export interface FcmRetryBatchSummary {
  httpStatus: number;
  ok: boolean;
  scanned: number;
  processed: number;
  succeeded: number;
  retryable: number;
  configErrors: number;
  exhausted: number;
  exhaustedNotifications: number;
  exhaustedDeviceAttempts: number;
  deferredNotifications: number;
  budgetExhausted: boolean;
  permanentOnly: number;
  skipped: number;
  missingNotifications: number;
  lookupFailed: boolean;
  includeConfigErrors: boolean;
  includeExhausted: boolean;
}

export interface PushDevicesDeleteCleanupStore {
  disableAllEnabledForUser(
    ownerUserId: string,
    nowIso: string
  ): Promise<{ ok: boolean }>;
}

export const DEFAULT_FCM_SEND_TIMEOUT_MS = 10_000;
export const DEFAULT_FCM_RETRY_MAX_ATTEMPTS = 8;
export const DEFAULT_FCM_RETRY_BATCH_LIMIT = 20;
export const DEFAULT_FCM_MAX_DEVICES_PER_RUN = 5;
export const DEFAULT_FCM_DISPATCH_BUDGET_MS = 35_000;
export const DEFAULT_FCM_RETRY_BUDGET_MS = 35_000;

export interface FcmDispatcherDeps {
  store: PushDevicesAdminStore;
  getServiceAccountJson: () => string | undefined;
  notificationDispatchStore?: FcmNotificationDispatchStore;
  attemptStore?: FcmDeliveryAttemptStore;
  leaseSeconds?: number;
  maxAttempts?: number;
  sendTimeoutMs?: number;
  maxDevicesPerRun?: number;
  maxExecutionMs?: number;
  allowConfigErrorRetry?: boolean;
  allowExhaustedRetry?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  monotonicNowMs?: () => number;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
  clientEmail: string;
}

let cachedToken: CachedAccessToken | null = null;

export function clearFcmAccessTokenCacheForTests(): void {
  cachedToken = null;
}

const SAFE_ERROR_CODE_REGEX = /^[A-Z0-9_:-]{1,64}$/;

/**
 * Computes a lowercase SHA-256 hex digest of an FCM registration token so the
 * raw device token is never persisted in `public.fcm_delivery_attempts` or logs.
 */
export async function hashDeviceTokenSha256(deviceToken: string): Promise<string> {
  const bytes = new TextEncoder().encode(deviceToken.trim());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Extracts strictly bounded, non-sensitive error codes safe to store in DB.
 * Never returns raw Firebase messages, response bodies, or device tokens.
 */
export function getSafeFcmErrorCode(
  httpStatus: number,
  responseBody: unknown,
  errorClass: FcmSendErrorClass
): string {
  if (typeof responseBody === 'object' && responseBody !== null) {
    const errorObj = (responseBody as { error?: unknown }).error;
    if (typeof errorObj === 'object' && errorObj !== null) {
      const errRec = errorObj as { status?: unknown; details?: unknown };
      if (Array.isArray(errRec.details)) {
        for (const detail of errRec.details) {
          if (typeof detail === 'object' && detail !== null) {
            const rawCode = (detail as { errorCode?: unknown }).errorCode;
            if (typeof rawCode === 'string') {
              const normalized = rawCode.trim().toUpperCase();
              if (SAFE_ERROR_CODE_REGEX.test(normalized)) {
                return normalized;
              }
            }
          }
        }
      }
      if (typeof errRec.status === 'string') {
        const normalized = errRec.status.trim().toUpperCase();
        if (SAFE_ERROR_CODE_REGEX.test(normalized)) {
          return normalized;
        }
      }
    }
  }

  if (Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) {
    return `HTTP_${httpStatus}`;
  }
  if (errorClass === 'permanent_token_invalid') {
    return 'INVALID_TOKEN';
  }
  if (errorClass === 'retryable') {
    return 'NETWORK_ERROR';
  }
  return 'CONFIG_ERROR';
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeJson(obj: Record<string, unknown>): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemPkcs8ToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function parseFirebaseServiceAccount(
  rawJson: string | undefined
):
  | { ok: true; account: FirebaseServiceAccount }
  | { ok: false; reason: 'firebase_env_missing' | 'firebase_env_invalid' } {
  const trimmed = (rawJson ?? '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'firebase_env_missing' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: 'firebase_env_invalid' };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'firebase_env_invalid' };
  }

  const rec = parsed as Record<string, unknown>;
  const projectId = typeof rec.project_id === 'string' ? rec.project_id.trim() : '';
  const clientEmail =
    typeof rec.client_email === 'string' ? rec.client_email.trim() : '';
  const privateKey =
    typeof rec.private_key === 'string' ? rec.private_key.trim() : '';

  if (
    !PROJECT_ID_REGEX.test(projectId) ||
    !clientEmail.includes('@') ||
    !privateKey.includes('PRIVATE KEY')
  ) {
    return { ok: false, reason: 'firebase_env_invalid' };
  }

  return {
    ok: true,
    account: {
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey,
    },
  };
}

export async function createServiceAccountJwt(
  account: FirebaseServiceAccount,
  nowMs = Date.now()
): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;

  const headerB64 = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
  const claimB64 = base64UrlEncodeJson({
    iss: account.client_email,
    scope: FCM_MESSAGING_SCOPE,
    aud: GOOGLE_OAUTH_TOKEN_URL,
    iat,
    exp,
  });

  const signingInput = `${headerB64}.${claimB64}`;
  const keyData = pemPkcs8ToArrayBuffer(account.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );

  return `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;
}

export async function getGoogleAccessToken(
  account: FirebaseServiceAccount,
  fetchImpl: typeof fetch = fetch,
  nowMs = Date.now()
): Promise<string | null> {
  if (
    cachedToken &&
    cachedToken.clientEmail === account.client_email &&
    nowMs < cachedToken.expiresAtMs - 60_000
  ) {
    return cachedToken.token;
  }

  try {
    const assertion = await createServiceAccountJwt(account, nowMs);
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });

    const response = await fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    const token =
      typeof json.access_token === 'string' ? json.access_token.trim() : '';
    const expiresInSec =
      typeof json.expires_in === 'number' && Number.isFinite(json.expires_in)
        ? json.expires_in
        : 3600;

    if (!token) {
      return null;
    }

    cachedToken = {
      token,
      expiresAtMs: nowMs + Math.max(60, expiresInSec) * 1000,
      clientEmail: account.client_email,
    };
    return token;
  } catch {
    return null;
  }
}

/**
 * Builds strictly sanitized FCM `data` payload containing only safe routing identifiers.
 * Never includes visitor_key_hash, visitor_device_id, network_hash, device_token,
 * IP address, or personal visitor details.
 */
export function buildSafeFcmMessagePayload(
  deviceToken: string,
  input: FcmNotificationInput
): Record<string, unknown> {
  const safeCardId =
    typeof input.cardId === 'string' && UUID_REGEX.test(input.cardId.trim())
      ? input.cardId.trim()
      : undefined;
  const safeNotificationId =
    typeof input.notificationId === 'string' &&
    UUID_REGEX.test(input.notificationId.trim())
      ? input.notificationId.trim()
      : undefined;
  const safeType =
    typeof input.notificationType === 'string' &&
    /^[a-z0-9_-]{1,64}$/i.test(input.notificationType.trim())
      ? input.notificationType.trim()
      : 'visitor_alert';

  const safeTitle =
    typeof input.title === 'string' && input.title.trim().length > 0
      ? input.title.trim().slice(0, 120)
      : 'إشعار جديد من QREZA';
  const safeBody =
    typeof input.body === 'string' && input.body.trim().length > 0
      ? input.body.trim().slice(0, 240)
      : 'لديك تنبيه جديد مرتبط بأحد كروتك. افتح التطبيق للمراجعة.';

  const data: Record<string, string> = {
    route: safeCardId ? 'card_details' : 'notifications',
    notification_type: safeType,
  };
  if (safeCardId) {
    data.card_id = safeCardId;
  }
  if (safeNotificationId) {
    data.notification_id = safeNotificationId;
  }

  const androidNotification: Record<string, string> = {
    channel_id: QREZA_FCM_CHANNEL_ID,
    sound: 'default',
  };
  const androidConfig: Record<string, unknown> = {
    priority: 'HIGH',
    notification: androidNotification,
  };
  if (safeNotificationId) {
    // Device-side replacement tag & collapse key as defense-in-depth on retries.
    // Does not replace server-side persistent deduplication.
    androidNotification.tag = safeNotificationId;
    androidConfig.collapse_key = safeNotificationId;
  }

  return {
    message: {
      token: deviceToken,
      notification: {
        title: safeTitle,
        body: safeBody,
      },
      data,
      android: androidConfig,
    },
  };
}

/**
 * Identifies permanently invalid/unregistered FCM registration tokens so ONLY
 * those tokens are disabled.
 *
 * Deliberately does NOT disable tokens on:
 *   - Bare HTTP 404 without explicit token-scoped error evidence
 *   - SENDER_ID_MISMATCH (indicates Firebase project/config mismatch)
 *   - THIRD_PARTY_AUTH_ERROR, QUOTA_EXCEEDED, UNAVAILABLE, INTERNAL
 *   - Auth/permission/rate-limit/transient statuses (401, 403, 429, 500, 503)
 */
export function isInvalidFcmTokenError(
  httpStatus: number,
  responseBody: unknown
): boolean {
  if (typeof responseBody !== 'object' || responseBody === null) {
    return false;
  }

  const errorObj = (responseBody as { error?: unknown }).error;
  if (typeof errorObj !== 'object' || errorObj === null) {
    return false;
  }

  const errRec = errorObj as {
    status?: unknown;
    message?: unknown;
    details?: unknown;
  };

  let hasUnregisteredDetail = false;
  if (Array.isArray(errRec.details)) {
    for (const detail of errRec.details) {
      if (typeof detail === 'object' && detail !== null) {
        const errorCode =
          typeof (detail as { errorCode?: unknown }).errorCode === 'string'
            ? (detail as { errorCode: string }).errorCode.toUpperCase()
            : '';

        // Never disable device tokens on project/credential/config mismatch or transient errors
        if (
          errorCode === 'SENDER_ID_MISMATCH' ||
          errorCode === 'THIRD_PARTY_AUTH_ERROR' ||
          errorCode === 'QUOTA_EXCEEDED' ||
          errorCode === 'UNAVAILABLE' ||
          errorCode === 'INTERNAL'
        ) {
          return false;
        }

        if (errorCode === 'UNREGISTERED') {
          hasUnregisteredDetail = true;
        }
      }
    }
  }

  if (hasUnregisteredDetail) {
    return true;
  }

  const statusText = typeof errRec.status === 'string' ? errRec.status.toUpperCase() : '';
  const msgText = typeof errRec.message === 'string' ? errRec.message.toLowerCase() : '';

  const referencesRegistrationToken =
    msgText.includes('registration token') ||
    msgText.includes('registration-token') ||
    msgText.includes('device token') ||
    msgText.includes('fcm token') ||
    msgText.includes('not a valid fcm');

  if (statusText === 'NOT_FOUND' && referencesRegistrationToken) {
    return true;
  }

  if (
    httpStatus === 400 &&
    statusText === 'INVALID_ARGUMENT' &&
    referencesRegistrationToken
  ) {
    return true;
  }

  return false;
}

/**
 * Classifies an FCM HTTP v1 failure into:
 *   - 'permanent_token_invalid': explicit evidence the registration token itself is invalid/unregistered
 *   - 'retryable': transient network/server/rate-limit/quota failures worth retrying
 *   - 'config_error': project/auth/sender/payload errors that should NOT disable tokens or trigger retry storms
 */
export function classifyFcmSendError(
  httpStatus: number,
  responseBody: unknown
): FcmSendErrorClass {
  if (isInvalidFcmTokenError(httpStatus, responseBody)) {
    return 'permanent_token_invalid';
  }

  if (
    httpStatus === 408 ||
    httpStatus === 429 ||
    httpStatus === 500 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504
  ) {
    return 'retryable';
  }

  if (typeof responseBody === 'object' && responseBody !== null) {
    const errorObj = (responseBody as { error?: unknown }).error;
    if (typeof errorObj === 'object' && errorObj !== null) {
      const errRec = errorObj as { status?: unknown; details?: unknown };
      const statusText =
        typeof errRec.status === 'string' ? errRec.status.toUpperCase() : '';
      if (
        statusText === 'UNAVAILABLE' ||
        statusText === 'INTERNAL' ||
        statusText === 'RESOURCE_EXHAUSTED' ||
        statusText === 'DEADLINE_EXCEEDED'
      ) {
        return 'retryable';
      }

      if (Array.isArray(errRec.details)) {
        for (const detail of errRec.details) {
          if (typeof detail === 'object' && detail !== null) {
            const errorCode =
              typeof (detail as { errorCode?: unknown }).errorCode === 'string'
                ? (detail as { errorCode: string }).errorCode.toUpperCase()
                : '';
            if (
              errorCode === 'QUOTA_EXCEEDED' ||
              errorCode === 'UNAVAILABLE' ||
              errorCode === 'INTERNAL'
            ) {
              return 'retryable';
            }
          }
        }
      }
    }
  }

  return 'config_error';
}

/**
 * Maps an FCM dispatch summary to an honest HTTP status code for internal callers:
 *   - 200: full success, no enabled devices, already-sent skips, or permanent-only failures after state recorded
 *   - 503: transient/retryable failures, active in-flight lease, DB state-write failure, or invalid-token disable failure
 *   - 500: non-retryable config/project/auth error (including missing/invalid Firebase secrets)
 */
export function getFcmDispatchHttpStatus(summary: FcmDispatchSummary): number {
  switch (summary.outcome) {
    case 'sent':
    case 'permanent_failure':
    case 'skipped':
      return 200;
    case 'partial_retryable':
    case 'retryable_failure':
      return 503;
    case 'config_error':
      return 500;
  }
}

function finalizeDispatchOutcome(summary: FcmDispatchSummary): FcmDispatchOutcome {
  if (
    summary.skippedReason === 'firebase_env_missing' ||
    summary.skippedReason === 'firebase_env_invalid' ||
    summary.skippedReason === 'notification_config_error'
  ) {
    return 'config_error';
  }
  if (
    summary.skippedReason === 'no_enabled_devices' ||
    summary.skippedReason === 'notification_already_completed' ||
    summary.skippedReason === 'notification_no_enabled_devices' ||
    summary.skippedReason === 'notification_exhausted'
  ) {
    return 'skipped';
  }
  if (
    summary.skippedReason === 'oauth_token_failed' ||
    summary.skippedReason === 'device_lookup_failed' ||
    summary.skippedReason === 'notification_in_flight' ||
    summary.skippedReason === 'notification_dispatch_claim_failed'
  ) {
    return 'retryable_failure';
  }
  if (
    summary.retryableFailed > 0 ||
    summary.deferredDevices > 0 ||
    summary.skippedInFlight > 0 ||
    summary.stateWriteFailures > 0 ||
    summary.tokenDisableFailures > 0
  ) {
    const hasOtherOutcome =
      summary.sent > 0 ||
      summary.skippedAlreadySent > 0 ||
      summary.permanentFailed > 0 ||
      summary.skippedPermanentFailed > 0 ||
      summary.configFailed > 0;
    return hasOtherOutcome ? 'partial_retryable' : 'retryable_failure';
  }
  if (summary.configFailed > 0) {
    return 'config_error';
  }
  if (
    summary.sent === 0 &&
    summary.skippedAlreadySent === 0 &&
    (summary.permanentFailed > 0 || summary.skippedPermanentFailed > 0)
  ) {
    return 'permanent_failure';
  }
  return 'sent';
}

interface ClaimedDevice {
  deviceToken: string;
  deviceTokenHash: string | null;
  leaseToken: string | null;
}

/**
 * Best-effort FCM HTTP v1 dispatcher for a single owner notification.
 * Uses atomic lease claiming when `attemptStore` and a valid `notificationId`
 * are supplied so concurrent calls and retries avoid duplicate sends.
 * Never throws so internal `owner_notifications` creation is never aborted.
 * Never logs tokens, credentials, or raw error bodies.
 *
 * NOTE: Delivery semantics are at-least-once with persistent deduplication,
 * NOT strictly guaranteed exactly-once (if FCM accepts a message and execution
 * crashes before `completeAttempt` commits, a retry after lease expiry may resend).
 */
export async function dispatchFcmForOwnerNotification(
  deps: FcmDispatcherDeps,
  input: FcmNotificationInput
): Promise<FcmDispatchSummary> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();
  const leaseSeconds = deps.leaseSeconds ?? DEFAULT_FCM_LEASE_SECONDS;
  const maxAttempts = Math.max(
    1,
    Math.min(deps.maxAttempts ?? DEFAULT_FCM_RETRY_MAX_ATTEMPTS, 20)
  );
  const sendTimeoutMs = deps.sendTimeoutMs ?? DEFAULT_FCM_SEND_TIMEOUT_MS;
  const maxDevicesPerRun = Math.max(
    1,
    Math.min(deps.maxDevicesPerRun ?? DEFAULT_FCM_MAX_DEVICES_PER_RUN, 50)
  );
  const maxExecutionMs =
    deps.maxExecutionMs === undefined
      ? DEFAULT_FCM_DISPATCH_BUDGET_MS
      : Math.max(0, deps.maxExecutionMs);
  const getElapsedClockMs = deps.monotonicNowMs ?? (() => Date.now());
  const startedAtMs = getElapsedClockMs();
  const deadlineMs =
    maxExecutionMs > 0 ? startedAtMs + maxExecutionMs : Number.POSITIVE_INFINITY;
  const minRemainingForSendMs = Math.min(1_000, Math.max(1, sendTimeoutMs));
  const allowConfigErrorRetry = Boolean(deps.allowConfigErrorRetry);
  const allowExhaustedRetry = Boolean(deps.allowExhaustedRetry);
  const safeNotificationId =
    typeof input.notificationId === 'string' &&
    UUID_REGEX.test(input.notificationId.trim())
      ? input.notificationId.trim()
      : null;

  const summary: FcmDispatchSummary = {
    outcome: 'skipped',
    attempted: 0,
    sent: 0,
    skippedAlreadySent: 0,
    skippedInFlight: 0,
    skippedPermanentFailed: 0,
    failed: 0,
    retryableFailed: 0,
    permanentFailed: 0,
    configFailed: 0,
    stateWriteFailures: 0,
    tokenDisableFailures: 0,
    disabledCount: 0,
    deferredDevices: 0,
    budgetExhausted: false,
  };

  let dispatchLeaseToken: string | null = null;

  const finalizeNotificationDispatch = async (
    forcedStatus?: Exclude<FcmNotificationDispatchStatus, 'processing'>,
    forcedErrorCode?: string | null
  ): Promise<void> => {
    if (
      !safeNotificationId ||
      !deps.notificationDispatchStore ||
      !dispatchLeaseToken
    ) {
      return;
    }

    let status: Exclude<FcmNotificationDispatchStatus, 'processing'>;
    let errorCode: string | null = null;

    if (forcedStatus) {
      status = forcedStatus;
      errorCode = forcedErrorCode ?? null;
    } else if (summary.skippedReason === 'firebase_env_missing') {
      status = 'config_error';
      errorCode = 'FIREBASE_ENV_MISSING';
    } else if (summary.skippedReason === 'firebase_env_invalid') {
      status = 'config_error';
      errorCode = 'FIREBASE_ENV_INVALID';
    } else if (summary.skippedReason === 'device_lookup_failed') {
      status = 'retryable_failed';
      errorCode = 'DEVICE_LOOKUP_FAILED';
    } else if (summary.skippedReason === 'no_enabled_devices') {
      status = 'no_enabled_devices';
    } else if (summary.skippedReason === 'oauth_token_failed') {
      status = 'retryable_failed';
      errorCode = 'OAUTH_TOKEN_FAILED';
    } else if (
      summary.outcome === 'sent' ||
      summary.outcome === 'permanent_failure'
    ) {
      status = 'completed';
    } else if (summary.outcome === 'config_error') {
      status = 'config_error';
      errorCode = 'CONFIG_ERROR';
    } else {
      status = 'retryable_failed';
      if (summary.stateWriteFailures > 0) {
        errorCode = 'STATE_WRITE_FAILED';
      } else if (summary.tokenDisableFailures > 0) {
        errorCode = 'TOKEN_DISABLE_FAILED';
      } else if (summary.deferredDevices > 0) {
        errorCode = 'BATCH_BUDGET_REACHED';
      } else if (summary.skippedInFlight > 0) {
        errorCode = 'IN_FLIGHT_DEVICES';
      } else {
        errorCode = 'RETRYABLE_FAILURE';
      }
    }

    try {
      const completeRes = await deps.notificationDispatchStore.completeDispatch({
        notificationId: safeNotificationId,
        leaseToken: dispatchLeaseToken,
        status,
        errorCode,
        maxAttempts,
        nowIso,
      });

      if (!completeRes.ok) {
        summary.stateWriteFailures += 1;
        summary.outcome = finalizeDispatchOutcome(summary);
        return;
      }

      if (!completeRes.updated) {
        const alreadyTerminal =
          (status === 'completed' && completeRes.status === 'completed') ||
          (status === 'no_enabled_devices' &&
            completeRes.status === 'no_enabled_devices');
        if (!alreadyTerminal) {
          summary.stateWriteFailures += 1;
          summary.outcome = finalizeDispatchOutcome(summary);
        }
      }
    } catch {
      summary.stateWriteFailures += 1;
      summary.outcome = finalizeDispatchOutcome(summary);
    } finally {
      dispatchLeaseToken = null;
    }
  };

  const recordCompletion = async (
    device: ClaimedDevice,
    status: Exclude<FcmDeliveryAttemptStatus, 'sending'>,
    errorCode: string | null
  ): Promise<void> => {
    if (
      !safeNotificationId ||
      !deps.attemptStore ||
      !device.deviceTokenHash ||
      !device.leaseToken
    ) {
      return;
    }

    try {
      const completeRes = await deps.attemptStore.completeAttempt({
        notificationId: safeNotificationId,
        deviceTokenHash: device.deviceTokenHash,
        leaseToken: device.leaseToken,
        status,
        errorCode,
        nowIso,
      });

      if (!completeRes.ok) {
        summary.stateWriteFailures += 1;
        return;
      }

      if (!completeRes.updated) {
        // Stale lease that could not finalize: safe only if another worker already recorded 'sent'
        if (!(status === 'sent' && completeRes.status === 'sent')) {
          summary.stateWriteFailures += 1;
        }
      }
    } catch {
      summary.stateWriteFailures += 1;
    }
  };

  const fetchWithTimeout = async (
    url: string,
    init: RequestInit,
    overrideTimeoutMs?: number
  ): Promise<Response> => {
    const effectiveTimeoutMs = overrideTimeoutMs ?? sendTimeoutMs;
    if (effectiveTimeoutMs <= 0 || typeof AbortController === 'undefined') {
      return fetchImpl(url, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, effectiveTimeoutMs);
    try {
      return await fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    // Step 0: Notification-level atomic lease claim BEFORE Firebase check or device lookup.
    // Closes the gap where a DB failure before the first per-device row loses the notification.
    if (safeNotificationId && deps.notificationDispatchStore) {
      let claimDispatchRes: ClaimFcmNotificationDispatchResult;
      try {
        claimDispatchRes = await deps.notificationDispatchStore.claimDispatch({
          notificationId: safeNotificationId,
          leaseSeconds,
          maxAttempts,
          nowIso,
          allowConfigErrorRetry,
          allowExhaustedRetry,
        });
      } catch {
        claimDispatchRes = { ok: false, errorCode: 'DISPATCH_CLAIM_EXCEPTION' };
      }

      if (!claimDispatchRes.ok) {
        summary.stateWriteFailures += 1;
        summary.skippedReason = 'notification_dispatch_claim_failed';
        summary.outcome = finalizeDispatchOutcome(summary);
        return summary;
      }

      if (!claimDispatchRes.claimed) {
        if (claimDispatchRes.status === 'completed') {
          summary.skippedReason = 'notification_already_completed';
        } else if (claimDispatchRes.status === 'no_enabled_devices') {
          summary.skippedReason = 'notification_no_enabled_devices';
        } else if (claimDispatchRes.status === 'processing') {
          summary.skippedReason = 'notification_in_flight';
        } else if (claimDispatchRes.status === 'config_error') {
          summary.skippedReason = 'notification_config_error';
        } else if (claimDispatchRes.status === 'exhausted') {
          summary.skippedReason = 'notification_exhausted';
        } else {
          summary.stateWriteFailures += 1;
          summary.skippedReason = 'notification_dispatch_claim_failed';
        }
        summary.outcome = finalizeDispatchOutcome(summary);
        return summary;
      }

      dispatchLeaseToken = claimDispatchRes.leaseToken;
    }

    const accountRes = parseFirebaseServiceAccount(deps.getServiceAccountJson());
    if (!accountRes.ok) {
      summary.skippedReason = accountRes.reason;
      summary.outcome = finalizeDispatchOutcome(summary);
      await finalizeNotificationDispatch();
      return summary;
    }

    const tokenListRes = await deps.store.listEnabledAndroidTokens(input.ownerUserId);
    if (!tokenListRes.ok) {
      summary.skippedReason = 'device_lookup_failed';
      summary.outcome = finalizeDispatchOutcome(summary);
      await finalizeNotificationDispatch();
      return summary;
    }

    const uniqueTokens = Array.from(
      new Set(
        tokenListRes.tokens
          .map((t) => (typeof t === 'string' ? t.trim() : ''))
          .filter((t) => t.length > 0)
      )
    );

    if (uniqueTokens.length === 0) {
      summary.skippedReason = 'no_enabled_devices';
      summary.outcome = finalizeDispatchOutcome(summary);
      await finalizeNotificationDispatch();
      return summary;
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${accountRes.account.project_id}/messages:send`;
    let accessToken: string | null = null;
    let oauthAttempted = false;

    // Claim each device JUST BEFORE sending so:
    //   1. If a worker crashes mid-batch OR hits the per-run device/time budget,
    //      later untouched devices are NOT left stuck holding unused 60s leases —
    //      the next retry pass picks them up immediately.
    //   2. If OAuth fails on the first device, later devices are NOT bumped in attempt_count.
    //   3. Concurrent workers still serialize strictly per (notification_id, sha256(token)).
    for (let tokenIndex = 0; tokenIndex < uniqueTokens.length; tokenIndex += 1) {
      const remainingMs = deadlineMs - getElapsedClockMs();
      if (
        summary.attempted >= maxDevicesPerRun ||
        (maxExecutionMs > 0 && remainingMs < minRemainingForSendMs)
      ) {
        summary.deferredDevices = uniqueTokens.length - tokenIndex;
        if (maxExecutionMs > 0 && remainingMs < minRemainingForSendMs) {
          summary.budgetExhausted = true;
        }
        break;
      }

      const deviceToken = uniqueTokens[tokenIndex];
      let device: ClaimedDevice = {
        deviceToken,
        deviceTokenHash: null,
        leaseToken: null,
      };

      if (safeNotificationId && deps.attemptStore) {
        const deviceTokenHash = await hashDeviceTokenSha256(deviceToken);
        let claimRes: ClaimFcmAttemptResult;
        try {
          claimRes = await deps.attemptStore.claimAttempt({
            notificationId: safeNotificationId,
            deviceTokenHash,
            leaseSeconds,
            nowIso,
            allowConfigErrorRetry,
          });
        } catch {
          claimRes = { ok: false, errorCode: 'CLAIM_EXCEPTION' };
        }

        if (!claimRes.ok) {
          summary.stateWriteFailures += 1;
          summary.failed += 1;
          summary.retryableFailed += 1;
          continue;
        }

        if (!claimRes.claimed) {
          if (claimRes.status === 'sent') {
            summary.skippedAlreadySent += 1;
          } else if (claimRes.status === 'sending') {
            summary.skippedInFlight += 1;
          } else if (claimRes.status === 'permanent_failed') {
            summary.skippedPermanentFailed += 1;
          } else if (claimRes.status === 'config_error') {
            summary.configFailed += 1;
          } else {
            summary.failed += 1;
            summary.retryableFailed += 1;
          }
          continue;
        }

        device = {
          deviceToken,
          deviceTokenHash,
          leaseToken: claimRes.leaseToken,
        };
      }

      if (!oauthAttempted) {
        oauthAttempted = true;
        accessToken = await getGoogleAccessToken(
          accountRes.account,
          fetchImpl,
          nowDate.getTime()
        );
      }

      if (!accessToken) {
        await recordCompletion(device, 'retryable_failed', 'OAUTH_TOKEN_FAILED');
        summary.skippedReason = 'oauth_token_failed';
        summary.outcome = finalizeDispatchOutcome(summary);
        await finalizeNotificationDispatch();
        return summary;
      }

      const remainingForRequestMs = deadlineMs - getElapsedClockMs();
      if (maxExecutionMs > 0 && remainingForRequestMs < minRemainingForSendMs) {
        // Release the just-claimed device cleanly without sending or leaving a 60s stuck lease
        await recordCompletion(device, 'retryable_failed', 'BATCH_BUDGET_REACHED');
        summary.deferredDevices = uniqueTokens.length - tokenIndex;
        summary.budgetExhausted = true;
        break;
      }

      const clampedSendTimeoutMs =
        maxExecutionMs > 0
          ? Math.max(1, Math.min(sendTimeoutMs, Math.floor(remainingForRequestMs)))
          : sendTimeoutMs;

      summary.attempted += 1;
      try {
        const payload = buildSafeFcmMessagePayload(device.deviceToken, input);
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          },
          clampedSendTimeoutMs
        );

        if (res.ok) {
          summary.sent += 1;
          await recordCompletion(device, 'sent', null);
          continue;
        }

        summary.failed += 1;
        let errorBody: unknown = null;
        try {
          errorBody = await res.json();
        } catch {
          errorBody = null;
        }

        const errorClass = classifyFcmSendError(res.status, errorBody);
        const safeErrorCode = getSafeFcmErrorCode(res.status, errorBody, errorClass);

        if (errorClass === 'permanent_token_invalid') {
          summary.permanentFailed += 1;
          let disabled = false;
          try {
            disabled = await deps.store.disableToken(
              input.ownerUserId,
              device.deviceToken,
              nowIso
            );
          } catch {
            disabled = false;
          }

          if (disabled) {
            summary.disabledCount += 1;
            await recordCompletion(device, 'permanent_failed', safeErrorCode);
          } else {
            // Do NOT hide token-disable failure behind HTTP 200, while recording
            // permanent_failed so future retries do not re-send to a dead token.
            summary.tokenDisableFailures += 1;
            await recordCompletion(device, 'permanent_failed', 'TOKEN_DISABLE_FAILED');
          }
        } else if (errorClass === 'retryable') {
          summary.retryableFailed += 1;
          await recordCompletion(device, 'retryable_failed', safeErrorCode);
        } else {
          summary.configFailed += 1;
          await recordCompletion(device, 'config_error', safeErrorCode);
        }
      } catch {
        summary.failed += 1;
        summary.retryableFailed += 1;
        await recordCompletion(device, 'retryable_failed', 'NETWORK_ERROR');
      }
    }

    summary.outcome = finalizeDispatchOutcome(summary);
    await finalizeNotificationDispatch();
    return summary;
  } catch {
    if (!summary.skippedReason && summary.attempted === 0) {
      summary.retryableFailed += 1;
      summary.failed += 1;
    }
    summary.outcome = finalizeDispatchOutcome(summary);
    await finalizeNotificationDispatch('retryable_failed', 'DISPATCH_EXCEPTION');
    return summary;
  }
}

/**
 * Real batch retry worker for `retryable_failed`, expired `'sending'` leases,
 * and (when explicitly requested after fixing Firebase config) `'config_error'` rows.
 * Skips every device whose attempt row is already `'sent'` or `'permanent_failed'`.
 */
export async function dispatchPendingFcmRetries(
  deps: FcmDispatcherDeps & {
    retryStore: FcmPendingRetryStore;
    attemptStore: FcmDeliveryAttemptStore;
  },
  options?: {
    limit?: number;
    maxAttempts?: number;
    maxExecutionMs?: number;
    maxDevicesPerRun?: number;
    includeConfigErrors?: boolean;
    includeExhausted?: boolean;
  }
): Promise<FcmRetryBatchSummary> {
  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();
  const limit = Math.max(
    1,
    Math.min(options?.limit ?? DEFAULT_FCM_RETRY_BATCH_LIMIT, 50)
  );
  const maxAttempts = Math.max(
    1,
    Math.min(options?.maxAttempts ?? DEFAULT_FCM_RETRY_MAX_ATTEMPTS, 20)
  );
  const maxDevicesPerRun = Math.max(
    1,
    Math.min(
      options?.maxDevicesPerRun ?? deps.maxDevicesPerRun ?? DEFAULT_FCM_MAX_DEVICES_PER_RUN,
      50
    )
  );
  const maxExecutionMs =
    options?.maxExecutionMs !== undefined
      ? Math.max(0, options.maxExecutionMs)
      : deps.maxExecutionMs !== undefined
        ? Math.max(0, deps.maxExecutionMs)
        : DEFAULT_FCM_RETRY_BUDGET_MS;
  const getElapsedClockMs = deps.monotonicNowMs ?? (() => Date.now());
  const batchStartMs = getElapsedClockMs();
  const batchDeadlineMs =
    maxExecutionMs > 0 ? batchStartMs + maxExecutionMs : Number.POSITIVE_INFINITY;
  const sendTimeoutMs = deps.sendTimeoutMs ?? DEFAULT_FCM_SEND_TIMEOUT_MS;
  const minRemainingForNotificationMs = Math.min(1_000, Math.max(1, sendTimeoutMs));
  const includeConfigErrors = Boolean(options?.includeConfigErrors);
  const includeExhausted = Boolean(options?.includeExhausted);

  const batch: FcmRetryBatchSummary = {
    httpStatus: 200,
    ok: true,
    scanned: 0,
    processed: 0,
    succeeded: 0,
    retryable: 0,
    configErrors: 0,
    exhausted: 0,
    exhaustedNotifications: 0,
    exhaustedDeviceAttempts: 0,
    deferredNotifications: 0,
    budgetExhausted: false,
    permanentOnly: 0,
    skipped: 0,
    missingNotifications: 0,
    lookupFailed: false,
    includeConfigErrors,
    includeExhausted,
  };

  let pendingRes: { ok: true; notificationIds: string[] } | { ok: false };
  try {
    pendingRes = await deps.retryStore.listPendingNotificationIds({
      limit,
      maxAttempts,
      nowIso,
      includeConfigErrors,
      includeExhausted,
    });
  } catch {
    pendingRes = { ok: false };
  }

  if (!pendingRes.ok) {
    batch.lookupFailed = true;
    batch.ok = false;
    batch.httpStatus = 503;
    return batch;
  }

  const uniqueIds = Array.from(
    new Set(
      pendingRes.notificationIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => UUID_REGEX.test(id))
    )
  ).slice(0, limit);

  batch.scanned = uniqueIds.length;

  for (let i = 0; i < uniqueIds.length; i += 1) {
    const remainingBatchMs = batchDeadlineMs - getElapsedClockMs();
    if (maxExecutionMs > 0 && remainingBatchMs < minRemainingForNotificationMs) {
      batch.deferredNotifications = uniqueIds.length - i;
      batch.budgetExhausted = true;
      break;
    }

    const notificationId = uniqueIds[i];
    let notifRes:
      | { ok: true; notification: FcmNotificationInput | null }
      | { ok: false };
    try {
      notifRes = await deps.retryStore.getNotificationById(notificationId);
    } catch {
      notifRes = { ok: false };
    }

    if (!notifRes.ok) {
      batch.retryable += 1;
      continue;
    }

    if (!notifRes.notification) {
      batch.missingNotifications += 1;
      continue;
    }

    batch.processed += 1;
    const summary = await dispatchFcmForOwnerNotification(
      {
        ...deps,
        maxAttempts,
        maxDevicesPerRun,
        maxExecutionMs: maxExecutionMs > 0 ? Math.max(0, remainingBatchMs) : 0,
        allowConfigErrorRetry: includeConfigErrors,
        allowExhaustedRetry: includeExhausted,
      },
      {
        ...notifRes.notification,
        notificationId,
      }
    );

    if (summary.budgetExhausted) {
      batch.budgetExhausted = true;
    }

    const status = getFcmDispatchHttpStatus(summary);
    if (status === 500) {
      batch.configErrors += 1;
    } else if (status === 503) {
      batch.retryable += 1;
    } else if (summary.skippedReason === 'notification_exhausted') {
      batch.exhausted += 1;
    } else if (summary.outcome === 'permanent_failure') {
      batch.permanentOnly += 1;
    } else if (summary.outcome === 'skipped') {
      batch.skipped += 1;
    } else {
      batch.succeeded += 1;
    }
  }

  if (deps.retryStore.countExhausted) {
    try {
      const exhaustedCounts = await deps.retryStore.countExhausted({ maxAttempts });
      if (exhaustedCounts.ok) {
        batch.exhaustedNotifications = exhaustedCounts.notifications;
        batch.exhaustedDeviceAttempts = exhaustedCounts.deviceAttempts;
      }
    } catch {
      // Non-blocking visibility metric: never fail an otherwise successful sweep
    }
  }

  if (batch.retryable > 0 || batch.deferredNotifications > 0) {
    batch.httpStatus = 503;
    batch.ok = false;
  } else if (batch.configErrors > 0) {
    batch.httpStatus = 500;
    batch.ok = false;
  } else {
    batch.httpStatus = 200;
    batch.ok = true;
  }

  return batch;
}

/**
 * Best-effort deactivation of all enabled push device tokens for a user being
 * deleted. Does NOT assume ON DELETE CASCADE exists on user_push_devices and
 * never throws so account deletion is never blocked by push cleanup errors.
 */
export async function disablePushDevicesForDeletedUser(
  store: PushDevicesDeleteCleanupStore,
  ownerUserId: string,
  nowIso = new Date().toISOString()
): Promise<{ attempted: boolean; disabled: boolean }> {
  const cleanUserId = (ownerUserId ?? '').trim();
  if (!cleanUserId) {
    return { attempted: false, disabled: false };
  }
  try {
    const res = await store.disableAllEnabledForUser(cleanUserId, nowIso);
    return { attempted: true, disabled: Boolean(res.ok) };
  } catch {
    return { attempted: true, disabled: false };
  }
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}
