import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PrototypeState } from './types';

type Identity = 'modern' | 'planner' | 'workspace';
const palette = {
  modern: { ink: '#244332', muted: '#596E60', line: '#D6E4D8', surface: '#F4F8F4' },
  planner: { ink: '#584431', muted: '#806D59', line: '#DFD1BD', surface: '#FBF6ED' },
  workspace: { ink: '#233B55', muted: '#5C6D80', line: '#D8E1ED', surface: '#F3F6FA' },
};

export function CalendarFilters({
  state,
  identity,
}: {
  state: PrototypeState;
  identity: Identity;
}) {
  const colors = palette[identity];
  return (
    <View style={styles.filters} accessibilityLabel="Calendar profile filter">
      {(['all', 'work', 'personal'] as const).map((profile) => (
        <Pressable
          key={profile}
          testID={`calendar-filter-${profile}`}
          accessibilityRole="button"
          accessibilityState={{ selected: state.profileFilter === profile }}
          onPress={() => state.setProfileFilter(profile)}
          style={[
            styles.filter,
            { borderColor: colors.line },
            state.profileFilter === profile && { backgroundColor: colors.surface },
          ]}
        >
          <Text style={{ color: colors.ink }}>
            {profile === 'all' ? 'All' : profile === 'work' ? 'Work' : 'Personal'}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function CalendarFeedback({
  state,
  identity,
}: {
  state: PrototypeState;
  identity: Identity;
}) {
  const colors = palette[identity];
  return (
    <>
      {state.calendarLoading ? (
        <Text testID="calendar-loading" style={{ color: colors.muted }}>
          Loading appointments…
        </Text>
      ) : null}
      {state.calendarLoadError ? (
        <Text accessibilityRole="alert" testID="calendar-load-error" style={styles.error}>
          {state.calendarLoadError}
        </Text>
      ) : null}
      {state.appointmentFeedback ? (
        <Text
          testID="appointment-feedback"
          accessibilityRole="status"
          style={{ color: colors.muted }}
        >
          {state.appointmentFeedback}
        </Text>
      ) : null}
      {state.appointmentError && !state.appointmentEditorOpen ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {state.appointmentError}
        </Text>
      ) : null}
    </>
  );
}

export function AppointmentDetails({
  state,
  identity,
}: {
  state: PrototypeState;
  identity: Identity;
}) {
  const record = state.appointmentDetail;
  if (!record || state.appointmentEditorOpen) return null;
  const colors = palette[identity];
  return (
    <View
      testID="appointment-detail"
      style={[styles.detail, { backgroundColor: colors.surface, borderColor: colors.line }]}
    >
      <Text style={[styles.heading, { color: colors.ink }]}>{record.title}</Text>
      <Text style={{ color: colors.muted }}>
        {record.profileKey === 'work' ? 'Work' : 'Personal'} · {record.timeZoneId}
      </Text>
      <Text style={{ color: colors.ink }}>
        {record.start.localDate} {record.start.localTime} – {record.end.localDate}{' '}
        {record.end.localTime}
      </Text>
      {record.description ? <Text style={{ color: colors.ink }}>{record.description}</Text> : null}
      <View style={styles.actions}>
        <Pressable
          testID="appointment-detail-edit"
          accessibilityRole="button"
          onPress={state.editAppointment}
          style={styles.action}
        >
          <Text style={{ color: colors.ink }}>Edit</Text>
        </Pressable>
        <Pressable
          testID="appointment-detail-reload"
          accessibilityRole="button"
          onPress={state.reloadAppointmentDetails}
          style={styles.action}
        >
          <Text style={{ color: colors.muted }}>Reload</Text>
        </Pressable>
        <Pressable
          testID="appointment-detail-delete"
          accessibilityRole="button"
          onPress={state.deleteAppointment}
          style={styles.action}
        >
          <Text style={styles.error}>{state.deleteArmed ? 'Confirm delete' : 'Delete'}</Text>
        </Pressable>
        {state.deleteArmed ? (
          <Pressable
            testID="appointment-detail-keep"
            accessibilityRole="button"
            onPress={() => state.setDeleteArmed(false)}
            style={styles.action}
          >
            <Text style={{ color: colors.muted }}>Keep</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: 8, marginVertical: 10, flexWrap: 'wrap' },
  filter: {
    minHeight: 44,
    minWidth: 66,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  detail: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8, marginTop: 12 },
  heading: { fontSize: 17, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  error: { color: '#A33737', fontSize: 13 },
});
