/**
 * Month calendar maths for the date pickers (v3.1.4): Sailing → Plan → Departure and Arrive by.
 * Dates are plain calendar days ("YYYY-MM-DD") so no time zone can move them a day.
 */
export interface Ymd {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Weeks start on Monday (ISO 8601) */
export const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The YYYY-MM-DD at the start of a text ("2026-12-11" or "2026-12-11 07:00"), or null */
export function parseYmd(text: string | undefined | null): Ymd | null {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text ?? '');
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function toYmd({ year, month, day }: Ymd): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The device's calendar day */
export function todayYmd(now: Date = new Date()): Ymd {
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

export function compareYmd(a: Ymd, b: Ymd): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const i = year * 12 + (month - 1) + delta;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
}

/** The month as weeks of seven cells, Monday first; null outside the month */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const first = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // 0 = Monday
  const cells: (number | null)[] = [...Array(first).fill(null)];
  for (let d = 1; d <= daysInMonth(year, month); d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** "Arrive by" keeps its time when the day changes (12:00 when it has none) */
export function withDay(arriveBy: string, day: Ymd): string {
  const time = /(\d{1,2}:\d{2})\s*$/.exec(arriveBy)?.[1] ?? '12:00';
  return `${toYmd(day)} ${time.padStart(5, '0')}`;
}
