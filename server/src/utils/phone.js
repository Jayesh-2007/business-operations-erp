/**
 * Normalize phone numbers into canonical E.164 format (defaulting 10-digit Indian numbers to +91).
 * Handles WhatsApp Cloud API formats (`919800000004`), Twilio (`whatsapp:+91...`),
 * and human-entered strings (`+91 98000-00004`, `09800000004`, `9800000004`).
 */
export function normalizeWhatsAppPhone(rawPhone) {
  if (typeof rawPhone !== 'string') return '';
  let cleaned = rawPhone.trim();
  if (!cleaned) return '';

  cleaned = cleaned.replace(/^whatsapp:/i, '').trim();
  const hasPlus = cleaned.startsWith('+');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  if (hasPlus) {
    if (digits.length < 7 || digits.length > 15) return '';
    return `+${digits}`;
  }

  if (digits.startsWith('00') && digits.length > 8) {
    const intl = digits.slice(2);
    return intl.length <= 15 ? `+${intl}` : '';
  }

  // 10-digit local Indian mobile number -> +91XXXXXXXXXX
  if (digits.length === 10) {
    return `+91${digits}`;
  }

  // 0-prefixed 11-digit Indian number -> +91XXXXXXXXXX
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }

  // 12-digit 91-prefixed WhatsApp Cloud API number -> +91XXXXXXXXXX
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }

  if (digits.length >= 7 && digits.length <= 15) {
    return `+${digits}`;
  }

  return '';
}

/**
 * Normalize vernacular aliases (array or comma-separated string) into deduplicated trimmed strings.
 */
export function normalizeAliases(rawAliases) {
  const list = Array.isArray(rawAliases)
    ? rawAliases
    : typeof rawAliases === 'string'
      ? rawAliases.split(',')
      : [];

  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed.slice(0, 80));
  }
  return result;
}
