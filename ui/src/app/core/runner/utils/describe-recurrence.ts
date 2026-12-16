import { ScheduleRecurrence } from '../runner.models';

/** Translate function shape used by the helpers below (TranslateService.instant). */
export type TranslateFn = (key: string, params?: Record<string, unknown>) => string;

const pad = (n: number) => String(n).padStart(2, '0');

function parseHm(time: string): [number, number] | null {
  const [hours, minutes] = String(time || '00:00')
    .split(':')
    .map(Number);
  return Number.isNaN(hours) || Number.isNaN(minutes) ? null : [hours, minutes];
}

/** "HH:MM" UTC -> viewer's local wall-clock time, e.g. "2:30 PM", for display only. */
export function utcTimeToLocalLabel(time: string): string {
  const hm = parseHm(time);
  if (!hm) return '';
  const d = new Date();
  d.setUTCHours(hm[0], hm[1], 0, 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** UTC "HH:MM" -> local "HH:MM", for a two-way-editable `<input type="time">`. */
export function utcTimeToLocalTimeValue(time: string): string {
  const hm = parseHm(time);
  if (!hm) return '00:00';
  const d = new Date();
  d.setUTCHours(hm[0], hm[1], 0, 0);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local "HH:MM" -> UTC "HH:MM" — inverse of utcTimeToLocalTimeValue. */
export function localTimeToUtcTimeValue(time: string): string {
  const hm = parseHm(time);
  if (!hm) return '00:00';
  const d = new Date();
  d.setHours(hm[0], hm[1], 0, 0);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Instant -> "YYYY-MM-DDTHH:mm" in UTC, for an `<input type="datetime-local">` that shows UTC. */
export function instantToUtcInputValue(instant: Date | null): string {
  if (!instant || Number.isNaN(instant.getTime())) return '';
  return `${instant.getUTCFullYear()}-${pad(instant.getUTCMonth() + 1)}-${pad(instant.getUTCDate())}T${pad(
    instant.getUTCHours(),
  )}:${pad(instant.getUTCMinutes())}`;
}

/** Instant -> "YYYY-MM-DDTHH:mm" in local time, for an `<input type="datetime-local">`. */
export function instantToLocalInputValue(instant: Date | null): string {
  if (!instant || Number.isNaN(instant.getTime())) return '';
  return `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}T${pad(
    instant.getHours(),
  )}:${pad(instant.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:mm" read as UTC -> instant (null when empty or invalid). */
export function utcInputValueToInstant(value: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value}:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "YYYY-MM-DDTHH:mm" read as local time -> instant (null when empty or invalid). */
export function localInputValueToInstant(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function describeRecurrence(recurrence: ScheduleRecurrence | null | undefined, t: TranslateFn): string {
  if (!recurrence) return '—';
  if (recurrence.type === 'once') {
    const at = new Date(recurrence.at).toLocaleString(undefined, {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    return t('recurrence.once', { at });
  }
  if (recurrence.type === 'daily') {
    const local = utcTimeToLocalLabel(recurrence.time);
    return local
      ? t('recurrence.dailyWithLocal', { time: recurrence.time, local })
      : t('recurrence.daily', { time: recurrence.time });
  }
  if (recurrence.type === 'cron') return t('recurrence.cron', { expression: recurrence.expression });
  return '—';
}
