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

export interface FcmDispatchSummary {
  attempted: number;
  sent: number;
  failed: number;
  disabledCount: number;
  skippedReason?:
    | 'firebase_env_missing'
    | 'firebase_env_invalid'
    | 'no_enabled_devices'
    | 'oauth_token_failed'
    | 'device_lookup_failed';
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

export interface FcmDispatcherDeps {
  store: PushDevicesAdminStore;
  getServiceAccountJson: () => string | undefined;
  fetchImpl?: typeof fetch;
  now?: () => Date;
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

  return {
    message: {
      token: deviceToken,
      notification: {
        title: safeTitle,
        body: safeBody,
      },
      data,
      android: {
        priority: 'HIGH',
        notification: {
          channel_id: QREZA_FCM_CHANNEL_ID,
          sound: 'default',
        },
      },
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
 * Best-effort FCM HTTP v1 dispatcher for a single owner notification.
 * Never throws so internal `owner_notifications` creation is never aborted.
 * Never logs tokens, credentials, or raw error bodies.
 */
export async function dispatchFcmForOwnerNotification(
  deps: FcmDispatcherDeps,
  input: FcmNotificationInput
): Promise<FcmDispatchSummary> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowDate = deps.now ? deps.now() : new Date();
  const nowIso = nowDate.toISOString();

  const summary: FcmDispatchSummary = {
    attempted: 0,
    sent: 0,
    failed: 0,
    disabledCount: 0,
  };

  try {
    const accountRes = parseFirebaseServiceAccount(deps.getServiceAccountJson());
    if (!accountRes.ok) {
      summary.skippedReason = accountRes.reason;
      return summary;
    }

    const tokenListRes = await deps.store.listEnabledAndroidTokens(input.ownerUserId);
    if (!tokenListRes.ok) {
      summary.skippedReason = 'device_lookup_failed';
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
      return summary;
    }

    const accessToken = await getGoogleAccessToken(
      accountRes.account,
      fetchImpl,
      nowDate.getTime()
    );
    if (!accessToken) {
      summary.skippedReason = 'oauth_token_failed';
      return summary;
    }

    const endpoint = `https://fcm.googleapis.com/v1/projects/${accountRes.account.project_id}/messages:send`;

    for (const deviceToken of uniqueTokens) {
      summary.attempted += 1;
      try {
        const payload = buildSafeFcmMessagePayload(deviceToken, input);
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          summary.sent += 1;
          continue;
        }

        summary.failed += 1;
        let errorBody: unknown = null;
        try {
          errorBody = await res.json();
        } catch {
          errorBody = null;
        }

        if (isInvalidFcmTokenError(res.status, errorBody)) {
          const disabled = await deps.store.disableToken(
            input.ownerUserId,
            deviceToken,
            nowIso
          );
          if (disabled) {
            summary.disabledCount += 1;
          }
        }
      } catch {
        summary.failed += 1;
      }
    }

    return summary;
  } catch {
    return summary;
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
