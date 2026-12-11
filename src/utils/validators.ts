export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidQrIdentityInput(value: string): boolean {
  const cleaned = value.trim();
  return cleaned.length >= 6 && /^[A-Za-z0-9\-_]+$/.test(cleaned);
}
