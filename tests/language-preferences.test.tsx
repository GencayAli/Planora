import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createLanguagePreferences } from '../src/features/settings/application/language-preferences';
import type { LanguagePreferenceRepository } from '../src/features/settings/application/language-preferences';
import { LanguageProvider } from '../src/features/settings/presentation/LanguageProvider';
import { syncWebDocumentLanguage } from '../src/features/settings/presentation/web-document-language';
import { LanguageChoices } from '../src/prototype/LanguageChoices';
import { de, formatCount, tr, translateUi } from '../src/prototype/i18n';
import {
  dayLabel,
  dayMonthLabel,
  displayIsoDate,
  monthName,
  monthTitle,
  weekDaysFor,
} from '../src/prototype/data';
import { noticeLanguage, StorageNotice } from '../src/storage/StorageNotice';

it.each(['en', 'de', 'tr'] as const)('sets the Web document language to %s', (language) => {
  const root = { lang: 'en' };
  syncWebDocumentLanguage(language, 'web', root);
  expect(root.lang).toBe(language);
});

it('does not access or modify a native document root', () => {
  const root = { lang: 'en' };
  syncWebDocumentLanguage('tr', 'ios', root);
  expect(root.lang).toBe('en');
  syncWebDocumentLanguage('de', 'android', root);
  expect(root.lang).toBe('en');
});

it('keeps an unknown saved value untouched and uses the documented English fallback', async () => {
  let stored: unknown = 'fr';
  let writes = 0;
  const preferences = createLanguagePreferences({
    read: async () => stored,
    write: async (value) => {
      stored = value;
      writes++;
    },
  });
  expect(await preferences.load()).toEqual({ language: 'en', invalidStoredValue: true });
  const fallbackRoot = { lang: 'de' };
  syncWebDocumentLanguage((await preferences.load()).language, 'web', fallbackRoot);
  expect(fallbackRoot.lang).toBe('en');
  expect(stored).toBe('fr');
  expect(writes).toBe(0);
  expect(translateUi('de', 'Missing UI key')).toBe('Missing UI key');
  expect(translateUi('tr', 'Missing UI key')).toBe('Missing UI key');
});

it('has complete German and Turkish entries and formats presentation dates without changing ISO input', () => {
  expect(Object.keys(tr).sort()).toEqual(Object.keys(de).sort());
  for (const key of Object.keys(de) as (keyof typeof de)[]) {
    expect(de[key].trim()).not.toBe('');
    expect(tr[key].trim()).not.toBe('');
    const parameters = (value: string) =>
      [...value.matchAll(/\{[a-zA-Z]+\}/g)].map(([item]) => item);
    expect(parameters(de[key]).sort()).toEqual(parameters(key).sort());
    expect(parameters(tr[key]).sort()).toEqual(parameters(key).sort());
  }
  expect(translateUi('de', 'Settings')).toBe('Einstellungen');
  expect(translateUi('tr', 'Settings')).toBe('Ayarlar');
  expect(translateUi('tr', 'SETTINGS')).toBe('AYARLAR');
  expect(monthName(0, 'de').length).toBeGreaterThan(0);
  expect(weekDaysFor('tr')).toHaveLength(7);
  expect(dayLabel(4, 0, 'de')).not.toBe(dayLabel(4, 0, 'en'));
  expect(displayIsoDate('2026-12-19', 'tr')).toContain('2026');
  expect(displayIsoDate('2026-12-19', 'de')).not.toBe('2026-12-19');
  expect(displayIsoDate('invalid', 'de')).toBe('invalid');
});

it('formats fixed English, German, and Turkish calendar dates and keeps ISO input intact', () => {
  const date = '2026-12-05';
  expect(displayIsoDate(date, 'en')).toBe('December 5, 2026');
  expect(displayIsoDate(date, 'de')).toBe('5. Dezember 2026');
  expect(displayIsoDate(date, 'tr')).toBe('5 Aralık 2026');
  expect(date).toBe('2026-12-05');
  const offset = (2026 - new Date().getFullYear()) * 12 + (11 - new Date().getMonth());
  expect(dayMonthLabel(5, offset, 'en')).toBe('December 5');
  expect(dayMonthLabel(5, offset, 'de')).toBe('5. Dezember');
  expect(dayMonthLabel(5, offset, 'tr')).toBe('5 Aralık');
  expect(dayLabel(5, offset, 'de')).toBe('5. Dezember 2026');
  expect(monthTitle(offset, 'en')).toBe('December 2026');
  expect(monthTitle(offset, 'de')).toBe('Dezember 2026');
  expect(monthTitle(offset, 'tr')).toBe('Aralık 2026');
  expect(monthTitle(offset + 1, 'en')).toBe('January 2027');
  expect(monthTitle(offset + 1, 'de')).toBe('Januar 2027');
  expect(monthTitle(offset + 1, 'tr')).toBe('Ocak 2027');
  expect(dayMonthLabel(1, offset + 1, 'de')).toBe('1. Januar');
});

it.each(['en', 'de', 'tr'] as const)(
  'uses complete zero, one, and multiple count phrases in %s',
  (language) => {
    const expected = {
      en: [
        'No open tasks',
        '1 open task',
        '2 open tasks',
        'No sections',
        '1 section',
        '2 sections',
        'No pages',
        '1 page',
        '2 pages',
        'No events',
        '1 event',
        '2 events',
      ],
      de: [
        'Keine offenen Aufgaben',
        '1 offene Aufgabe',
        '2 offene Aufgaben',
        'Keine Abschnitte',
        '1 Abschnitt',
        '2 Abschnitte',
        'Keine Seiten',
        '1 Seite',
        '2 Seiten',
        'Keine Termine',
        '1 Termin',
        '2 Termine',
      ],
      tr: [
        'Tamamlanmamış görev yok',
        '1 tamamlanmamış görev',
        '2 tamamlanmamış görev',
        'Bölüm yok',
        '1 bölüm',
        '2 bölüm',
        'Sayfa yok',
        '1 sayfa',
        '2 sayfa',
        'Etkinlik yok',
        '1 etkinlik',
        '2 etkinlik',
      ],
    }[language];
    expect([0, 1, 2].map((count) => formatCount(language, 'openTasks', count))).toEqual(
      expected.slice(0, 3),
    );
    expect([0, 1, 2].map((count) => formatCount(language, 'sections', count))).toEqual(
      expected.slice(3, 6),
    );
    expect([0, 1, 2].map((count) => formatCount(language, 'pages', count))).toEqual(
      expected.slice(6, 9),
    );
    expect([0, 1, 2].map((count) => formatCount(language, 'events', count))).toEqual(
      expected.slice(9),
    );
    expect(formatCount(language, 'openTasks', 42)).not.toContain('{count}');
  },
);

it('localizes a storage notice with the selected language and uses the document language before it loads', async () => {
  expect(noticeLanguage('en')).toBe('en');
  expect(noticeLanguage('tr')).toBe('tr');
  expect(noticeLanguage('de-DE')).toBe('de');
  expect(noticeLanguage(undefined)).toBe('en');
  const view = await render(
    <StorageNotice
      message="Planora storage is unavailable. Your data was not opened."
      language="tr"
    />,
  );
  expect(
    view.getByText('Planora depolama alanı kullanılamıyor. Verilerine erişilmedi.'),
  ).toBeTruthy();
});

it('covers every literal translation call in the five active destinations', () => {
  const files = [
    'src/prototype/designs/ModernMinimal.tsx',
    'src/prototype/designs/ElegantPlanner.tsx',
    'src/prototype/designs/DigitalWorkspace.tsx',
    'src/prototype/Phase1BViews.tsx',
    'src/prototype/CalendarInteractions.tsx',
    'src/prototype/AppointmentEditor.tsx',
  ];
  const keys = Object.keys(de);
  const missing = files.flatMap((file) => {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');
    return [...source.matchAll(/state\.t\(\s*(['"])(.*?)\1/g)]
      .map((match) => match[2]!)
      .filter(
        (key) =>
          !keys.includes(key) &&
          !(key === key.toUpperCase() && keys.some((entry) => entry.toUpperCase() === key)),
      )
      .map((key) => `${file}: ${key}`);
  });
  expect(missing).toEqual([]);
});

describe.each(['modern', 'planner', 'workspace'] as const)('%s language control', (identity) => {
  it('switches immediately, keeps accessible labels, and reloads the saved choice', async () => {
    let stored: unknown = null;
    const repository: LanguagePreferenceRepository = {
      read: async () => stored,
      write: async (language) => {
        stored = language;
      },
    };
    const screen = () => (
      <LanguageProvider repository={repository}>
        <LanguageChoices identity={identity} />
      </LanguageProvider>
    );
    const view = await render(screen());
    await waitFor(() =>
      expect(view.getByTestId('language-en').props.accessibilityState.selected).toBe(true),
    );
    expect(view.getByTestId('language-tr').props.accessibilityLabel).toBe('Türkçe');
    await fireEvent.press(view.getByTestId('language-de'));
    await waitFor(() =>
      expect(view.getByTestId('language-de').props.accessibilityState.selected).toBe(true),
    );
    expect(stored).toBe('de');
    expect(view.getByTestId('language-tr').props.accessibilityHint).toBe('App-Sprache ändern');
    await view.unmount();
    const reopened = await render(screen());
    await waitFor(() =>
      expect(reopened.getByTestId('language-de').props.accessibilityState.selected).toBe(true),
    );
    await fireEvent.press(reopened.getByTestId('language-tr'));
    await waitFor(() =>
      expect(reopened.getByTestId('language-tr').props.accessibilityState.selected).toBe(true),
    );
    expect(stored).toBe('tr');
  });
});
