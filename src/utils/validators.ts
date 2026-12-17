export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidQrIdentityInput(value: string): boolean {
  const cleaned = value.trim();
  return cleaned.length >= 6 && /^[A-Za-z0-9\-_]+$/.test(cleaned);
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
