import type { PrototypeNotebook } from './types';

const baseDate = new Date();
const baseYear = baseDate.getFullYear();
const baseMonth = baseDate.getMonth();
const monthDate = (offset: number) => new Date(Date.UTC(baseYear, baseMonth + offset, 1));
export const monthTitle = (offset: number) =>
  monthDate(offset).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthName = (offset: number) =>
  monthDate(offset).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
export const monthYear = (offset: number) => monthDate(offset).getUTCFullYear();
export const calendarCells = (offset: number): readonly (number | null)[] => {
  const start = (monthDate(offset).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(baseYear, baseMonth + offset + 1, 0)).getUTCDate();
  const count = Math.ceil((start + days) / 7) * 7;
  return Array.from({ length: count }, (_, index) => {
    const day = index - start + 1;
    return day >= 1 && day <= days ? day : null;
  });
};

export const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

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

export const dayLabel = (day: number, offset: number) => `${day} ${monthTitle(offset)}`;
export const sampleDateIso = (day: number, offset: number) =>
  new Date(Date.UTC(baseYear, baseMonth + offset, day)).toISOString().slice(0, 10);
export const eventsForDay = (day: number, offset: number) =>
  offset === 0 ? events.filter((event) => event.day === day) : [];
