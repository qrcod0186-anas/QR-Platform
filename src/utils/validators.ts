export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export type QrTokenParseResult =
  | { ok: true; token: string }
  | {
      ok: false;
      reason: 'empty' | 'serial_not_allowed' | 'invalid_format';
      message: string;
    };

/**
 * Detects inputs that represent a printed serial number alone (e.g. 123456, SN-1042, QRC-1042)
 * rather than a raw QR token or QR card URL.
 */
export function looksLikeSerialNumberOnly(value: string): boolean {
  const cleaned = value.trim();
  if (!cleaned) {
    return false;
  }

  // Pure numeric serials
  if (/^\d+$/.test(cleaned)) {
    return true;
  }

  // Explicit serial prefixes like SN-1234, SER_9981, SERIAL:102
  if (/^(?:SN|SER|SERIAL)[-_:#]?\d+$/i.test(cleaned)) {
    return true;
  }

  // Short human-readable serial codes like QRC-1042 or CAR-00821 (letters + short digits only)
  if (/^[A-Z]{2,5}[-_]\d{3,8}$/i.test(cleaned)) {
    return true;
  }

  return false;
}

/**
 * Extracts a raw QR token from either a scanned QR URL or a direct raw token string.
 * Rejects empty values, malformed inputs, and serial-number-only inputs.
 */
export function extractQrToken(rawInput: string): QrTokenParseResult {
  const cleaned = rawInput.trim();
  if (!cleaned) {
    return {
      ok: false,
      reason: 'empty',
      message: 'يرجى مسح رمز QR المطبوع على الكارت أو إدخال رمز التفعيل الخاص به.',
    };
  }

  let candidate = cleaned;

  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const queryToken =
        parsed.searchParams.get('qr_token') ??
        parsed.searchParams.get('token') ??
        parsed.searchParams.get('t') ??
        parsed.searchParams.get('qr') ??
        parsed.searchParams.get('code');

      if (queryToken && queryToken.trim().length > 0) {
        candidate = queryToken.trim();
      } else {
        const segments = parsed.pathname
          .split('/')
          .map((seg) => seg.trim())
          .filter(Boolean);
        const lastSegment = segments[segments.length - 1] ?? '';
        candidate = decodeURIComponent(lastSegment).trim();
      }
    } catch {
      return {
        ok: false,
        reason: 'invalid_format',
        message: 'رابط رمز QR غير صالح. تأكد من مسح رمز QR الصحيح للكارت.',
      };
    }
  }

  if (!candidate) {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'لم يتم العثور على رمز تفعيل صالح داخل رمز QR.',
    };
  }

  if (looksLikeSerialNumberOnly(candidate)) {
    return {
      ok: false,
      reason: 'serial_not_allowed',
      message:
        'لا يمكن تفعيل الكارت باستخدام الرقم التسلسلي وحده. يرجى مسح رمز QR المطبوع أو إدخال رمز QR الخام الكامل.',
    };
  }

  if (candidate.length < 8 || /\s/.test(candidate) || !/^[\x21-\x7E]+$/.test(candidate)) {
    return {
      ok: false,
      reason: 'invalid_format',
      message: 'صيغة رمز QR غير صالحة. يجب أن يحتوي على رمز QR صحيح بدون مسافات.',
    };
  }

  return { ok: true, token: candidate };
}

/**
 * Normalizes an international phone number to strict E.164 format (+[country][number]).
 * Returns null if the input does not include a valid international prefix (+ or 00).
 */
export function normalizePhoneToE164(rawPhone: string): string | null {
  const stripped = rawPhone.trim().replace(/[\s\-().]/g, '');
  if (!stripped) {
    return null;
  }

  let candidate = stripped;
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  }

  if (!/^\+[1-9]\d{7,14}$/.test(candidate)) {
    return null;
  }

  return candidate;
}
