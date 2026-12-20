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
import type { DateSnapshot } from '../../../core/date-lifecycle';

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

const pad = (value: number) => String(value).padStart(2, '0');

function shiftMonthKey(monthKey: string, delta: number): string {
  const date = new Date(`${monthKey}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function useCalendarController(
  deps: CalendarDependencies,
  dateSnapshot: DateSnapshot,
  screen: string,
  profileFilter: ProfileKey | 'all',
  setProfileFilter: Dispatch<SetStateAction<ProfileKey | 'all'>>,
  locale = 'en-US',
) {
  const [followCurrentMonth, setFollowCurrentMonth] = useState(true);
  const [browsedMonthKey, setBrowsedMonthKey] = useState(dateSnapshot.monthKey);
  const [browsedDate, setBrowsedDate] = useState(dateSnapshot.localDate);
  const visibleMonthKey = followCurrentMonth ? dateSnapshot.monthKey : browsedMonthKey;
  const selectedDate = followCurrentMonth ? dateSnapshot.localDate : browsedDate;
  const selectedDay = Number(selectedDate.slice(8, 10));
  const [monthItems, setMonthItems] = useState<{
    key: string;
    items: Record<number, CalendarEvent[]>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [todayResult, setTodayResult] = useState<{
    key: string;
    appointments: CalendarEvent[];
  } | null>(null);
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
  const monthQueryKey = `${dateSnapshot.zoneId}:${visibleMonthKey}:${profileFilter}:${refreshKey}`;
  const todayQueryKey = `${dateSnapshot.revision}:${profileFilter}:${refreshKey}`;
  const items = monthItems?.key === monthQueryKey ? monthItems.items : {};
  const todayAppointments = todayResult?.key === todayQueryKey ? todayResult.appointments : [];

  useEffect(() => {
    if (screen !== 'calendar') return;
    let mounted = true;
    (async () => {
      await Promise.resolve();
      if (!mounted) return;
      setLoading(true);
      setLoadError(null);
      const zone = dateSnapshot.zoneId;
      const month = deps.view.month(visibleMonthKey, zone);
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
      if (mounted) setMonthItems({ key: monthQueryKey, items: next });
    })()
      .catch((error) => {
        if (mounted) {
          setMonthItems({ key: monthQueryKey, items: {} });
          setLoadError(feedback(error));
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [
    screen,
    deps,
    visibleMonthKey,
    profileFilter,
    refreshKey,
    dateSnapshot.zoneId,
    monthQueryKey,
  ]);

  useEffect(() => {
    if (screen !== 'dashboard') return;
    let mounted = true;
    (async () => {
      const zone = dateSnapshot.zoneId;
      const today = dateSnapshot.localDate;
      const month = deps.view.month(dateSnapshot.monthKey, zone);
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
        setTodayResult({
          key: todayQueryKey,
          appointments: selected.map((row) => asEvent(row, deps, zone)),
        });
        setTodayError(null);
      }
    })().catch((error) => {
      if (mounted) {
        setTodayResult({ key: todayQueryKey, appointments: [] });
        setTodayError(feedback(error));
      }
    });
    return () => {
      mounted = false;
    };
  }, [
    screen,
    deps,
    profileFilter,
    refreshKey,
    dateSnapshot.revision,
    dateSnapshot.localDate,
    dateSnapshot.monthKey,
    dateSnapshot.zoneId,
    todayQueryKey,
  ]);

  let todayLabel = 'Today';
  let todayDay = '';
  let todayMonth = '';
  let todayYear = '';
  let todayWeekday = '';
  try {
    const today = dateSnapshot.localDate;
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
    setBrowsedSelection(visibleMonthKey, `${visibleMonthKey}-${pad(day)}`);
    if (!appointmentEditorOpen) setAppointmentDetail(null);
    setAppointmentFeedback(null);
  };
  const setBrowsedSelection = (monthKey: string, date: string) => {
    setFollowCurrentMonth(false);
    setBrowsedMonthKey(monthKey);
    setBrowsedDate(date);
  };
  const shiftMonth = (delta: number) => {
    const monthKey = shiftMonthKey(visibleMonthKey, delta);
    setBrowsedSelection(monthKey, `${monthKey}-01`);
    if (!appointmentEditorOpen) setAppointmentDetail(null);
    setAppointmentFeedback(null);
  };
  const resetMonth = () => {
    setFollowCurrentMonth(true);
    setBrowsedMonthKey(dateSnapshot.monthKey);
    setBrowsedDate(dateSnapshot.localDate);
    if (!appointmentEditorOpen) setAppointmentDetail(null);
    setAppointmentFeedback(null);
  };
  const setAppointmentDraft = (change: Partial<CalendarDraft>) => {
    setAppointmentDraftState((current) => ({ ...current, ...change }));
    setAppointmentError(null);
    setAppointmentFeedback(null);
  };
  const openAppointmentEditor = () => {
    try {
      setBrowsedSelection(visibleMonthKey, selectedDate);
      setAppointmentDraftState(blankDraft(selectedDate, dateSnapshot.zoneId));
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
      setBrowsedSelection(draft.date.slice(0, 7), draft.date);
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
    visibleMonthKey,
    selectedDate,
    followCurrentMonth,
    selectedDay,
    isCurrentDay: (day: number) =>
      visibleMonthKey === dateSnapshot.monthKey &&
      day === Number(dateSnapshot.localDate.slice(8, 10)),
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
