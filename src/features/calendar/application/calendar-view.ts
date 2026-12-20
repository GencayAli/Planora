export type UtcInterval = { startUtcMs: number; endUtcMs: number };

/** Projects an absolute civil month in the supplied viewing zone. */
export interface CalendarView {
  month(
    monthKey: string,
    zoneId: string,
  ): {
    dates: string[];
    query: UtcInterval;
    intervals: Map<string, UtcInterval[]>;
  };
  timeAt(instantUtcMs: number, zoneId: string): string;
}
