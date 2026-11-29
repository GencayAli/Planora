import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PrototypeState } from './types';

type Identity = 'modern' | 'planner' | 'workspace';

const palette = {
  modern: { surface: '#F4F8F4', ink: '#244332', muted: '#596E60', line: '#D6E4D8' },
  planner: { surface: '#FBF6ED', ink: '#584431', muted: '#806D59', line: '#DFD1BD' },
  workspace: { surface: '#F3F6FA', ink: '#233B55', muted: '#5C6D80', line: '#D8E1ED' },
};

export function AppointmentEditor({
  state,
  identity,
}: {
  state: PrototypeState;
  identity: Identity;
}) {
  const colors = palette[identity];
  return (
    <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Text style={[styles.heading, { color: colors.ink }]}>
        {state.appointmentEditing ? 'Edit appointment' : 'New appointment'}
      </Text>
      <Text
        testID="appointment-selected-date"
        style={[styles.selectedDate, { color: colors.muted }]}
      >
        For {state.appointmentDraft.date}
      </Text>
      <TextInput
        testID="appointment-title"
        accessibilityLabel="Appointment title"
        placeholder="Title"
        value={state.appointmentDraft.title}
        onChangeText={(title) => state.setAppointmentDraft({ title })}
        style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
      />
      <TextInput
        testID="appointment-date"
        accessibilityLabel="Appointment date"
        placeholder="YYYY-MM-DD"
        value={state.appointmentDraft.date}
        onChangeText={(date) => state.setAppointmentDraft({ date, startOccurrence: undefined })}
        style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
      />
      <View style={styles.timeRow}>
        <TextInput
          testID="appointment-start"
          accessibilityLabel="Start time"
          placeholder="Start HH:MM"
          value={state.appointmentDraft.start}
          onChangeText={(start) => state.setAppointmentDraft({ start, startOccurrence: undefined })}
          style={[styles.input, styles.timeInput, { borderColor: colors.line, color: colors.ink }]}
        />
        <TextInput
          testID="appointment-end"
          accessibilityLabel="End time"
          placeholder="End HH:MM"
          value={state.appointmentDraft.end}
          onChangeText={(end) => state.setAppointmentDraft({ end, endOccurrence: undefined })}
          style={[styles.input, styles.timeInput, { borderColor: colors.line, color: colors.ink }]}
        />
      </View>
      <TextInput
        testID="appointment-end-date"
        accessibilityLabel="Appointment end date"
        placeholder="End date YYYY-MM-DD"
        value={state.appointmentDraft.endDate}
        onChangeText={(endDate) => state.setAppointmentDraft({ endDate, endOccurrence: undefined })}
        style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
      />
      <TextInput
        testID="appointment-zone"
        accessibilityLabel="Appointment time zone"
        placeholder="IANA time zone"
        value={state.appointmentDraft.timeZoneId}
        onChangeText={(timeZoneId) =>
          state.setAppointmentDraft({
            timeZoneId,
            startOccurrence: undefined,
            endOccurrence: undefined,
          })
        }
        style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
      />
      <View style={styles.timeRow}>
        {(['work', 'personal'] as const).map((profile) => (
          <Pressable
            key={profile}
            testID={`appointment-profile-${profile}`}
            accessibilityRole="button"
            accessibilityState={{ selected: state.appointmentDraft.profileKey === profile }}
            onPress={() => state.setAppointmentDraft({ profileKey: profile })}
            style={[
              styles.choice,
              { borderColor: colors.line },
              state.appointmentDraft.profileKey === profile && { backgroundColor: colors.line },
            ]}
          >
            <Text style={{ color: colors.ink }}>{profile === 'work' ? 'Work' : 'Personal'}</Text>
          </Pressable>
        ))}
      </View>
      {(['start', 'end'] as const).map((endpoint) =>
        state.ambiguity(endpoint) ? (
          <View key={endpoint}>
            <Text style={{ color: colors.muted }}>
              {endpoint === 'start' ? 'Start' : 'End'} occurs twice. Choose an occurrence:
            </Text>
            <View style={styles.timeRow}>
              {(['earlier', 'later'] as const).map((choice) => (
                <Pressable
                  key={choice}
                  testID={`appointment-${endpoint}-${choice}`}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected:
                      state.appointmentDraft[
                        endpoint === 'start' ? 'startOccurrence' : 'endOccurrence'
                      ] === choice,
                  }}
                  onPress={() =>
                    state.setAppointmentDraft(
                      endpoint === 'start'
                        ? { startOccurrence: choice }
                        : { endOccurrence: choice },
                    )
                  }
                  style={[styles.choice, { borderColor: colors.line }]}
                >
                  <Text style={{ color: colors.ink }}>
                    {choice === 'earlier' ? 'Earlier' : 'Later'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null,
      )}
      <Pressable
        testID="appointment-details-toggle"
        accessibilityRole="button"
        accessibilityState={{ expanded: state.appointmentDetailsExpanded }}
        onPress={() => state.setAppointmentDetailsExpanded(!state.appointmentDetailsExpanded)}
        style={styles.action}
      >
        <Text style={{ color: colors.muted }}>
          {state.appointmentDetailsExpanded ? 'Hide details' : 'More details'}
        </Text>
      </Pressable>
      {state.appointmentDetailsExpanded ? (
        <TextInput
          accessibilityLabel="Appointment details"
          placeholder="Details (optional)"
          value={state.appointmentDraft.details}
          onChangeText={(details) => state.setAppointmentDraft({ details })}
          style={[styles.input, { borderColor: colors.line, color: colors.ink }]}
        />
      ) : null}
      {state.appointmentError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {state.appointmentError}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          testID="appointment-cancel"
          accessibilityRole="button"
          onPress={state.cancelAppointmentEditor}
          style={styles.action}
        >
          <Text style={{ color: colors.muted }}>Cancel</Text>
        </Pressable>
        <Pressable
          testID="appointment-save"
          accessibilityRole="button"
          accessibilityState={{ disabled: state.appointmentBusy }}
          onPress={state.saveAppointment}
          style={styles.action}
        >
          <Text style={[styles.save, { color: colors.ink }]}>
            {state.appointmentBusy
              ? 'Saving…'
              : state.appointmentEditing
                ? 'Save changes'
                : 'Add appointment'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10, marginTop: 12 },
  heading: { fontSize: 17, fontWeight: '700' },
  selectedDate: { fontSize: 13, marginTop: -4 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 15,
    backgroundColor: '#FFFFFF',
  },
  timeRow: { flexDirection: 'row', gap: 10 },
  timeInput: { flex: 1, minWidth: 0 },
  choice: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  save: { fontWeight: '700' },
  error: { color: '#A33737', fontSize: 13 },
});
