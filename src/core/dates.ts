import type { CalEvent, Lang } from './types';

export const LOCALES: Record<Lang, string> = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' };

const p2 = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

export function todayKey(): string {
  return dayKey(new Date());
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function addDays(key: string, n: number): string {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function addMonths(key: string, n: number): string {
  const d = parseDay(key);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dayKey(d);
}

export interface GridCell {
  key: string;
  inMonth: boolean;
  date: number;
}

/** Pazartesi başlangıçlı, 6 haftalık sabit ızgara (ay değişiminde yükseklik zıplamaz). */
export function monthGrid(anchor: string): GridCell[][] {
  const d = parseDay(anchor);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(1 - offset);
  const weeks: GridCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: GridCell[] = [];
    for (let i = 0; i < 7; i++) {
      const c = new Date(start);
      c.setDate(start.getDate() + w * 7 + i);
      row.push({ key: dayKey(c), inMonth: c.getMonth() === d.getMonth(), date: c.getDate() });
    }
    weeks.push(row);
  }
  return weeks;
}

export function weekDays(anchor: string): string[] {
  const d = parseDay(anchor);
  const offset = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(anchor, i - offset));
}

export function fmt(lang: Lang, key: string, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(LOCALES[lang], opts).format(parseDay(key));
  } catch {
    return key;
  }
}

export function minToText(min: number): string {
  return `${p2(Math.floor(min / 60))}:${p2(min % 60)}`;
}

export function timeLabel(event: CalEvent, allDayText: string): string {
  if (event.allDay || event.startMin === null) return allDayText;
  return minToText(event.startMin);
}

export function textToMin(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

export function isDayKey(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  return dayKey(parseDay(text)) === text;
}
