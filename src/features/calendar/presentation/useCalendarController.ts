import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

import {
  CreateAppointment,
  DeleteAppointment,
  GetAppointment,
  ListAppointments,
  UpdateAppointment,
  type AppointmentDependencies,
} from '../application/appointments';
import type { Appointment, ProfileKey } from '../domain/appointment';
import type { CalendarView } from '../application/calendar-view';

export type CalendarDraft = {
  title: string;
  date: string;
  start: string;
  endDate: string;
  end: string;
  details: string;
  profileKey: ProfileKey;
  timeZoneId: string;
  startOccurrence?: 'earlier' | 'later';
  endOccurrence?: 'earlier' | 'later';
};

export type CalendarEvent = {
  id: string;
  title: string;
  time: string;
  endTime: string;
  type: ProfileKey;
};

export type CalendarDependencies = AppointmentDependencies & { view: CalendarView };

function feedback(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('Invalid title')) return 'Enter a title between 1 and 200 characters.';
  if (message.includes('Nonexistent local time'))
    return 'This local time does not exist in the selected time zone. Choose another time.';
  if (message.includes('Repeated local time'))
    return 'This local time occurs twice. Choose earlier or later.';
  if (
    message.includes('Invalid local') ||
    message.includes('Invalid appointment duration') ||
    message.includes('Invalid start') ||
    message.includes('Invalid end')
  )
    return 'Enter valid dates and times with the end after the start.';
  if (message.includes('time-zone') || message.includes('time zone'))
    return 'Choose a recognized IANA time zone.';
  if (message.includes('Duplicate appointment ID'))
    return 'Could not create a unique appointment. Please try again.';
  return 'Calendar storage could not complete the request. Your entry is still here. Please try again.';
}

function blankDraft(date: string, zone: string): CalendarDraft {
  return {
    title: '',
    date,
    start: '09:00',
    endDate: date,
    end: '10:00',
    details: '',
    profileKey: 'work',
    timeZoneId: zone,
  };
}

function fromAppointment(value: Appointment): CalendarDraft {
  return {
    title: value.title,
    date: value.start.localDate,
    start: value.start.localTime,
    endDate: value.end.localDate,
    end: value.end.localTime,
    details: value.description ?? '',
    profileKey: value.profileKey,
    timeZoneId: value.timeZoneId,
  };
}

function asEvent(value: Appointment, deps: CalendarDependencies, zone: string): CalendarEvent {
  return {
    id: value.id,
    title: value.title,
    time: deps.view.timeAt(value.start.instantUtcMs, zone),
    endTime: deps.view.timeAt(value.end.instantUtcMs, zone),
    type: value.profileKey,
  };
}

export function useCalendarController(
  deps: CalendarDependencies,
  screen: string,
  design: string,
  profileFilter: ProfileKey | 'all',
  setProfileFilter: Dispatch<SetStateAction<ProfileKey | 'all'>>,
  locale = 'en-US',
) {
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(() => {
    try {
      return Number(deps.view.todayLocalDate().slice(8, 10));
    } catch {
      return 1;
    }
  });
  const [items, setItems] = useState<Record<number, CalendarEvent[]>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [todayAppointments, setTodayAppointments] = useState<CalendarEvent[]>([]);
  const [todayError, setTodayError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [appointmentEditorOpen, setAppointmentEditorOpen] = useState(false);
  const [appointmentDraft, setAppointmentDraftState] = useState<CalendarDraft>(() =>
    blankDraft('', ''),
  );
  const [appointmentDetailsExpanded, setAppointmentDetailsExpanded] = useState(false);
  const [appointmentError, setAppointmentError] = useState<string | null>(null);
  const [appointmentFeedback, setAppointmentFeedback] = useState<string | null>(null);
  const [appointmentBusy, setAppointmentBusy] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [appointmentDetail, setAppointmentDetail] = useState<Appointment | null>(null);
  const [deleteArmed, setDeleteArmed] = useState(false);

  const refresh = () => setRefreshKey((value) => value + 1);

  useEffect(() => {
    if (screen !== 'calendar') return;
    let mounted = true;
    (async () => {
      await Promise.resolve();
      if (!mounted) return;
      setLoading(true);
      setLoadError(null);
      const zone = deps.view.zoneId();
      const month = deps.view.month(monthOffset);
      const rows = await ListAppointments(deps.repository, {
        ...month.query,
        profile: profileFilter,
      });
      const next: Record<number, CalendarEvent[]> = {};
      for (const [index, date] of month.dates.entries()) {
        const intervals = month.intervals.get(date) ?? [];
        next[index + 1] = rows
          .filter((row) =>
            intervals.some(
              (interval) =>
                row.start.instantUtcMs < interval.endUtcMs &&
                row.end.instantUtcMs > interval.startUtcMs,
            ),
          )
          .map((row) => asEvent(row, deps, zone));
      }
      if (mounted) setItems(next);
    })()
      .catch((error) => {
        if (mounted) {
          setItems({});
          setLoadError(feedback(error));
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [screen, design, deps, monthOffset, profileFilter, refreshKey]);

  useEffect(() => {
    if (screen !== 'dashboard') return;
    let mounted = true;
    (async () => {
      const zone = deps.view.zoneId();
      const today = deps.view.todayLocalDate();
      const month = deps.view.month(0);
      const intervals = month.intervals.get(today) ?? [];
      const rows = await ListAppointments(deps.repository, {
        ...month.query,
        profile: profileFilter,
      });
      const selected = rows.filter((row) =>
        intervals.some(
          (interval) =>
            row.start.instantUtcMs < interval.endUtcMs &&
            row.end.instantUtcMs > interval.startUtcMs,
        ),
      );
      if (mounted) {
        setTodayAppointments(selected.map((row) => asEvent(row, deps, zone)));
        setTodayError(null);
      }
    })().catch((error) => {
      if (mounted) {
        setTodayAppointments([]);
        setTodayError(feedback(error));
      }
    });
    return () => {
      mounted = false;
    };
  }, [screen, design, deps, profileFilter, refreshKey]);

  let todayLabel = 'Today';
  let todayDay = '';
  let todayMonth = '';
  let todayYear = '';
  let todayWeekday = '';
  try {
    const today = deps.view.todayLocalDate();
    const date = new Date(`${today}T00:00:00Z`);
    todayLabel = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
    }).format(date);
    todayDay = String(date.getUTCDate());
    todayMonth = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'long' }).format(date);
    todayYear = String(date.getUTCFullYear());
    todayWeekday = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'long' }).format(
      date,
    );
  } catch {
    /* The load error is shown in the schedule panel. */
  }

  const selectDate = (day: number) => {
    setSelectedDay(day);
    if (!appointmentEditorOpen) setAppointmentDetail(null);
    setAppointmentFeedback(null);
  };
  const shiftMonth = (delta: number) => {
    setMonthOffset((value) => value + delta);
    selectDate(1);
  };
  const resetMonth = () => {
    try {
      setMonthOffset(0);
      selectDate(Number(deps.view.todayLocalDate().slice(8, 10)));
    } catch (error) {
      setLoadError(feedback(error));
    }
  };
  const setAppointmentDraft = (change: Partial<CalendarDraft>) => {
    setAppointmentDraftState((current) => ({ ...current, ...change }));
    setAppointmentError(null);
    setAppointmentFeedback(null);
  };
  const openAppointmentEditor = () => {
    try {
      const today = deps.view.todayLocalDate();
      const date = new Date(
        Date.UTC(
          Number(today.slice(0, 4)),
          Number(today.slice(5, 7)) - 1 + monthOffset,
          selectedDay,
        ),
      )
        .toISOString()
        .slice(0, 10);
      setAppointmentDraftState(blankDraft(date, deps.view.zoneId()));
      setEditing(null);
      setAppointmentDetail(null);
      setAppointmentDetailsExpanded(false);
      setAppointmentError(null);
      setAppointmentFeedback(null);
      setAppointmentEditorOpen(true);
    } catch (error) {
      setAppointmentError(feedback(error));
    }
  };
  const cancelAppointmentEditor = () => {
    setAppointmentEditorOpen(false);
    setEditing(null);
    setAppointmentError(null);
  };
  const openAppointmentDetails = async (id: string) => {
    if (appointmentEditorOpen) {
      setAppointmentError('Save or cancel the current entry before opening another appointment.');
      return;
    }
    setAppointmentError(null);
    try {
      const record = await GetAppointment(deps.repository, id);
      if (!record) {
        setAppointmentDetail(null);
        setAppointmentFeedback('This appointment is no longer available. Refresh the calendar.');
        refresh();
        return;
      }
      setAppointmentDetail(record);
      setDeleteArmed(false);
    } catch (error) {
      setAppointmentFeedback(feedback(error));
    }
  };
  const editAppointment = () => {
    if (!appointmentDetail) return;
    setEditing(appointmentDetail);
    setAppointmentDraftState(fromAppointment(appointmentDetail));
    setAppointmentDetailsExpanded(!!appointmentDetail.description);
    setAppointmentEditorOpen(true);
    setAppointmentError(null);
  };
  const reloadAppointmentDetails = async () => {
    if (!appointmentDetail) return;
    try {
      const latest = await GetAppointment(deps.repository, appointmentDetail.id);
      setAppointmentDetail(latest);
      setAppointmentFeedback(
        latest
          ? 'Appointment details refreshed. Your form entry is unchanged.'
          : 'This appointment is no longer available.',
      );
      refresh();
    } catch (error) {
      setAppointmentFeedback(feedback(error));
    }
  };
  const saveAppointment = async () => {
    if (appointmentBusy) return;
    setAppointmentBusy(true);
    setAppointmentError(null);
    try {
      const draft = appointmentDraft;
      if (editing) {
        const timeChanged =
          draft.date !== editing.start.localDate ||
          draft.start !== editing.start.localTime ||
          draft.endDate !== editing.end.localDate ||
          draft.end !== editing.end.localTime ||
          draft.timeZoneId !== editing.timeZoneId ||
          draft.startOccurrence !== undefined ||
          draft.endOccurrence !== undefined;
        const outcome = await UpdateAppointment(deps, {
          id: editing.id,
          expectedRevision: editing.revision,
          title: draft.title,
          description: draft.details,
          profileKey: draft.profileKey,
          ...(timeChanged
            ? {
                time: {
                  timeZoneId: draft.timeZoneId,
                  start: {
                    localDate: draft.date,
                    localTime: draft.start,
                    occurrence: draft.startOccurrence,
                  },
                  end: {
                    localDate: draft.endDate,
                    localTime: draft.end,
                    occurrence: draft.endOccurrence,
                  },
                },
              }
            : {}),
        });
        if (outcome !== 'updated') {
          setAppointmentError(
            outcome === 'conflict'
              ? 'This appointment changed elsewhere. Your edits are still here. Review the latest details before starting a new edit.'
              : 'This appointment is no longer available. Your entry is still here.',
          );
          return;
        }
        setAppointmentFeedback('Appointment saved.');
      } else {
        await CreateAppointment(deps, {
          title: draft.title,
          description: draft.details,
          profileKey: draft.profileKey,
          timeZoneId: draft.timeZoneId,
          start: {
            localDate: draft.date,
            localTime: draft.start,
            occurrence: draft.startOccurrence,
          },
          end: { localDate: draft.endDate, localTime: draft.end, occurrence: draft.endOccurrence },
        });
        setAppointmentFeedback('Appointment added.');
      }
      const date = new Date(`${draft.date}T00:00:00Z`);
      const today = deps.view.todayLocalDate();
      setMonthOffset(
        (date.getUTCFullYear() - Number(today.slice(0, 4))) * 12 +
          date.getUTCMonth() -
          (Number(today.slice(5, 7)) - 1),
      );
      setSelectedDay(date.getUTCDate());
      setAppointmentEditorOpen(false);
      setEditing(null);
      setAppointmentDetail(null);
      refresh();
    } catch (error) {
      setAppointmentError(feedback(error));
    } finally {
      setAppointmentBusy(false);
    }
  };
  const deleteAppointment = async () => {
    if (!appointmentDetail || !deleteArmed || appointmentBusy) {
      setDeleteArmed(true);
      return;
    }
    setAppointmentBusy(true);
    try {
      const outcome = await DeleteAppointment(
        deps,
        appointmentDetail.id,
        appointmentDetail.revision,
      );
      if (outcome === 'deleted') {
        setAppointmentDetail(null);
        setAppointmentFeedback('Appointment deleted.');
        refresh();
      } else
        setAppointmentFeedback(
          outcome === 'conflict'
            ? 'This appointment changed elsewhere. Reload details before deleting.'
            : 'This appointment is no longer available.',
        );
    } catch (error) {
      setAppointmentFeedback(feedback(error));
    } finally {
      setAppointmentBusy(false);
      setDeleteArmed(false);
    }
  };
  const ambiguity = (endpoint: 'start' | 'end') => {
    try {
      const draft = appointmentDraft;
      return (
        deps.resolver.possibleEndpoints(
          draft.timeZoneId,
          endpoint === 'start'
            ? { localDate: draft.date, localTime: draft.start }
            : { localDate: draft.endDate, localTime: draft.end },
        ).length === 2
      );
    } catch {
      return false;
    }
  };

  return {
    monthOffset,
    selectedDay,
    setSelectedDay,
    selectDate,
    shiftMonth,
    resetMonth,
    appointmentsForDay: (day: number): readonly CalendarEvent[] => items[day] ?? [],
    profileFilter,
    setProfileFilter,
    calendarLoading: loading,
    calendarLoadError: loadError,
    todayAppointments,
    todayError,
    todayLabel,
    todayDay,
    todayMonth,
    todayYear,
    todayWeekday,
    appointmentEditorOpen,
    appointmentEditing: !!editing,
    openAppointmentEditor,
    cancelAppointmentEditor,
    appointmentDraft,
    setAppointmentDraft,
    appointmentDetailsExpanded,
    setAppointmentDetailsExpanded,
    appointmentError,
    appointmentFeedback,
    appointmentBusy,
    saveAppointment,
    appointmentDetail,
    openAppointmentDetails,
    editAppointment,
    reloadAppointmentDetails,
    deleteAppointment,
    deleteArmed,
    setDeleteArmed,
    ambiguity,
  };
}
