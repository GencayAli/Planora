import {
  normalizeAppointmentDescription,
  normalizeAppointmentTitle,
  validateStoredAppointment,
} from '../src/features/calendar/domain/appointment';
import type { Appointment } from '../src/features/calendar/domain/appointment';

const saved: Appointment = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  title: 'Meeting',
  description: null,
  profileKey: 'work',
  timeZoneId: 'Europe/Berlin',
  start: {
    localDate: '2026-11-17',
    localTime: '09:00',
    offsetSeconds: 3600,
    instantUtcMs: 1794902400000,
  },
  end: {
    localDate: '2026-11-17',
    localTime: '10:00',
    offsetSeconds: 3600,
    instantUtcMs: 1794906000000,
  },
  createdAtUtcMs: 1794900000000,
  modifiedAtUtcMs: 1794900000000,
  revision: 1,
  deletedAtUtcMs: null,
};

describe('stored Calendar appointment validation', () => {
  it('normalizes text using Unicode code points and line endings', () => {
    expect(normalizeAppointmentTitle('  Cafe\u0301  ')).toBe('Café');
    expect(normalizeAppointmentDescription('one\r\ntwo\r')).toBe('one\ntwo\n');
    expect(normalizeAppointmentTitle('😀'.repeat(200))).toHaveLength(400);
    expect(() => normalizeAppointmentTitle('😀'.repeat(201))).toThrow();
    expect(() => normalizeAppointmentTitle('\u2003')).toThrow();
    expect(() => normalizeAppointmentTitle('A\u0001')).toThrow();
    expect(() => normalizeAppointmentDescription('\uD800')).toThrow();
    expect(() => normalizeAppointmentDescription('a\0b')).toThrow();
  });

  it('accepts a consistent saved snapshot without current zone rules', () => {
    expect(validateStoredAppointment(saved)).toEqual(saved);
    expect(validateStoredAppointment({ ...saved, timeZoneId: 'Old/Zone' })).toMatchObject({
      timeZoneId: 'Old/Zone',
    });
  });

  it('rejects invalid dates, arithmetic, duration, identity and unsafe integers', () => {
    expect(() => validateStoredAppointment({ ...saved, id: 'not-a-uuid' })).toThrow();
    expect(() =>
      validateStoredAppointment({ ...saved, profileKey: 'all' as Appointment['profileKey'] }),
    ).toThrow();
    expect(() =>
      validateStoredAppointment({ ...saved, start: { ...saved.start, localDate: '2025-02-29' } }),
    ).toThrow();
    expect(() =>
      validateStoredAppointment({
        ...saved,
        start: { ...saved.start, instantUtcMs: saved.start.instantUtcMs + 1 },
      }),
    ).toThrow();
    expect(() => validateStoredAppointment({ ...saved, end: saved.start })).toThrow();
    expect(() =>
      validateStoredAppointment({ ...saved, revision: Number.MAX_SAFE_INTEGER + 1 }),
    ).toThrow();
  });
});
