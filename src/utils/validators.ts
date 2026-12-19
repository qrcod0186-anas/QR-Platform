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

function normalizeArabicDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function isValidE164Phone(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  return /^\+[1-9]\d{7,14}$/.test(value.trim());
}

export type OptionalPhoneNormalizeResult =
  | { ok: true; value: string | null }
  | { ok: false; message: string };

/**
 * Safely normalizes an optional contact or WhatsApp phone number to strict E.164.
 * - Accepts Egyptian mobile numbers in local (010/011/012/015 + 8 digits),
 *   country-prefixed without plus (201[0125] + 8 digits), or international (+20 / 0020) formats.
 * - Accepts any valid international number starting with `+` or `00` without altering
 *   foreign country codes.
 * - Converts Arabic-Indic digits (٠-٩) before validation.
 * - Returns `{ ok: true, value: null }` when empty.
 */
export function normalizeOptionalContactPhoneToE164(
  rawPhone: string | null | undefined,
  fieldLabel = 'رقم الهاتف'
): OptionalPhoneNormalizeResult {
  const ascii = normalizeArabicDigits(rawPhone ?? '');
  const stripped = ascii.trim().replace(/[\s\-().]/g, '');

  if (!stripped) {
    return { ok: true, value: null };
  }

  if (stripped.startsWith('00')) {
    const intl = `+${stripped.slice(2)}`;
    if (/^\+2001[0125]\d{8}$/.test(intl)) {
      return {
        ok: false,
        message: `${fieldLabel} غير صالح: احذف الصفر الزائد بعد كود مصر (+20).`,
      };
    }
    if (/^\+[1-9]\d{7,14}$/.test(intl)) {
      return { ok: true, value: intl };
    }
    return {
      ok: false,
      message: `${fieldLabel} غير صالح. تأكد من إدخال رقم دولي صحيح بصيغة E.164.`,
    };
  }

  if (stripped.startsWith('+')) {
    if (/^\+2001[0125]\d{8}$/.test(stripped)) {
      return {
        ok: false,
        message: `${fieldLabel} غير صالح: احذف الصفر الزائد بعد كود مصر (+20).`,
      };
    }
    if (/^\+[1-9]\d{7,14}$/.test(stripped)) {
      return { ok: true, value: stripped };
    }
    return {
      ok: false,
      message: `${fieldLabel} غير صالح. تأكد من كتابة الرقم بصيغة دولية صحيحة مثل +201012345678.`,
    };
  }

  if (!/^\d+$/.test(stripped)) {
    return {
      ok: false,
      message: `${fieldLabel} يجب أن يحتوي على أرقام فقط (مع + اختياريًا للكود الدولي).`,
    };
  }

  // Egyptian mobile local format: 010/011/012/015 + 8 digits
  if (/^01[0125]\d{8}$/.test(stripped)) {
    return { ok: true, value: `+20${stripped.slice(1)}` };
  }

  // Egyptian mobile with country code missing leading '+': 201[0125] + 8 digits
  if (/^201[0125]\d{8}$/.test(stripped)) {
    return { ok: true, value: `+${stripped}` };
  }

  return {
    ok: false,
    message: `صيغة ${fieldLabel} غير واضحة. أدخل رقمًا مصريًا صحيحًا (مثل 01012345678) أو رقمًا دوليًا يبدأ بكود الدولة (مثل +9665XXXXXXXX).`,
  };
}
