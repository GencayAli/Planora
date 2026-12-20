import type { PrototypeNotebook } from './types';
import type { LanguageId } from '../features/settings/domain/language';

const locale = (language: LanguageId) =>
  language === 'de' ? 'de-DE' : language === 'tr' ? 'tr-TR' : 'en-US';

const monthDate = (monthKey: string) => new Date(`${monthKey}-01T00:00:00Z`);
export const monthTitle = (monthKey: string, language: LanguageId = 'en') =>
  monthDate(monthKey).toLocaleString(locale(language), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const monthName = (monthKey: string, language: LanguageId = 'en') =>
  monthDate(monthKey).toLocaleString(locale(language), { month: 'long', timeZone: 'UTC' });
export const monthYear = (monthKey: string) => monthDate(monthKey).getUTCFullYear();
export const calendarCells = (monthKey: string): readonly (number | null)[] => {
  const first = monthDate(monthKey);
  const start = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const count = Math.ceil((start + days) / 7) * 7;
  return Array.from({ length: count }, (_, index) => {
    const day = index - start + 1;
    return day >= 1 && day <= days ? day : null;
  });
};

export const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const weekDaysFor = (language: LanguageId) =>
  Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale(language), { weekday: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, index + 1)),
    ),
  );

export const events = [
  { day: 3, time: '09:00', title: 'Weekly planning', type: 'work' },
  { day: 5, time: '14:30', title: 'Design review', type: 'work' },
  { day: 9, time: '11:00', title: 'Coffee with Maya', type: 'personal' },
  { day: 14, time: '09:30', title: 'Focus time', type: 'work' },
  { day: 14, time: '17:00', title: 'Evening walk', type: 'personal' },
  { day: 18, time: '13:00', title: 'Project check-in', type: 'work' },
  { day: 24, time: '10:00', title: 'Read and reflect', type: 'personal' },
] as const;

export const notebooks: readonly PrototypeNotebook[] = [
  { title: 'Ideas & sketches', detail: '3 sections · 12 pages', icon: '✦', color: '#CFE8D4' },
  { title: 'Work journal', detail: '4 sections · 18 pages', icon: '▤', color: '#DCE7F1' },
  { title: 'Personal', detail: '2 sections · 7 pages', icon: '◌', color: '#F0E1D2' },
] as const;

export const recentPages = [
  { title: 'A clearer week', path: 'Ideas & sketches / Planning', date: 'Today' },
  { title: 'Project thoughts', path: 'Work journal / Notes', date: 'Yesterday' },
  { title: 'Weekend plans', path: 'Personal / Life', date: 'Nov 11' },
] as const;

export const sampleSection = (notebook: string) =>
  notebook === 'Personal' ? 'Life' : notebook === 'Work journal' ? 'Notes' : 'Planning';
export const samplePage = (notebook: string) =>
  notebook === 'Personal'
    ? 'Weekend plans'
    : notebook === 'Work journal'
      ? 'Project thoughts'
      : 'A clearer week';

export const dayLabel = (day: number, monthKey: string, language: LanguageId = 'en') =>
  new Intl.DateTimeFormat(locale(language), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${monthKey}-${String(day).padStart(2, '0')}T00:00:00Z`));
export const dayMonthLabel = (day: number, monthKey: string, language: LanguageId = 'en') =>
  new Intl.DateTimeFormat(locale(language), {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${monthKey}-${String(day).padStart(2, '0')}T00:00:00Z`));
export const displayIsoDate = (iso: string, language: LanguageId) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return iso;
  return new Intl.DateTimeFormat(locale(language), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
};
export const sampleDateIso = (day: number, monthKey: string) =>
  `${monthKey}-${String(day).padStart(2, '0')}`;
export const eventsForDay = (day: number, monthKey: string, todayMonthKey: string) =>
  monthKey === todayMonthKey ? events.filter((event) => event.day === day) : [];
