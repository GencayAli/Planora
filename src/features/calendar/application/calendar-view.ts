export type UtcInterval = { startUtcMs: number; endUtcMs: number };

/** Device-zone projection contract; implementations own platform time APIs. */
export interface CalendarView {
  zoneId(): string;
  todayLocalDate(): string;
  month(offset: number): {
    dates: string[];
    query: UtcInterval;
    intervals: Map<string, UtcInterval[]>;
  };
  timeAt(instantUtcMs: number, zoneId: string): string;
}
