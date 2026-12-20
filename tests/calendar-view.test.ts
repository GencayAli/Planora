import { IntlCalendarView } from '../src/features/calendar/infrastructure/intl-calendar-view';

describe('Calendar viewing-zone day segments', () => {
  it('uses 23-hour and 25-hour Berlin days at DST transitions', () => {
    const view = new IntlCalendarView();
    const spring = view.month('2026-03', 'Europe/Berlin').intervals.get('2026-03-29');
    const fall = view.month('2026-10', 'Europe/Berlin').intervals.get('2026-10-25');
    expect(spring).toEqual([
      { startUtcMs: Date.UTC(2026, 2, 28, 23), endUtcMs: Date.UTC(2026, 2, 29, 22) },
    ]);
    expect(fall).toEqual([
      { startUtcMs: Date.UTC(2026, 9, 24, 22), endUtcMs: Date.UTC(2026, 9, 25, 23) },
    ]);
  });

  it('leaves the skipped Apia date empty without adding a fixed day', () => {
    const month = new IntlCalendarView().month('2011-12', 'Pacific/Apia');
    expect(month.intervals.get('2011-12-30')).toEqual([]);
    expect(month.intervals.get('2011-12-29')?.length).toBeGreaterThan(0);
    expect(month.intervals.get('2011-12-31')?.length).toBeGreaterThan(0);
  });
});
