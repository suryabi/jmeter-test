import { DateTime, Settings } from 'luxon';

/** Default zone for parsing and display. Change once here (e.g. 'Asia/Kolkata') if the app needs a fixed zone. */
export const DEFAULT_ZONE = 'local';
Settings.defaultZone = DEFAULT_ZONE;

/** Parses an ISO string; returns null when it is empty or invalid. */
export function parseIso(value: string | null | undefined): DateTime | null {
  if (!value) return null;
  const dt = DateTime.fromISO(value);
  return dt.isValid ? dt : null;
}

/** Formats an ISO string or Date with a luxon preset or token string; '' when invalid. */
export function formatDate(
  value: string | Date | null | undefined,
  format: string | Intl.DateTimeFormatOptions = DateTime.DATETIME_MED,
  locale?: string,
): string {
  const dt = value instanceof Date ? DateTime.fromJSDate(value) : parseIso(value);
  if (!dt) return '';
  const local = locale ? dt.setLocale(locale) : dt;
  return typeof format === 'string' ? local.toFormat(format) : local.toLocaleString(format);
}

/** "3 hours ago" style text. */
export function fromNow(value: string | Date | null | undefined, locale?: string): string {
  const dt = value instanceof Date ? DateTime.fromJSDate(value) : parseIso(value);
  return dt?.toRelative({ locale }) ?? '';
}

export function nowIso(): string {
  return DateTime.now().toISO() ?? new Date().toISOString();
}
