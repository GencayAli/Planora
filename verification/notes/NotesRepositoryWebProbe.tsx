import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { createNotesApplication } from '../../src/features/notes/application/notes';
import type { NoteWriteResult } from '../../src/features/notes/application/notes-repository';
import { SqliteNotesRepository } from '../../src/features/notes/infrastructure/sqlite-notes-repository';
import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { featureDatabase } from '../../src/storage/feature-database';

const ids = Array.from({ length: 5 }, (_, i) => `123e4567-e89b-42d3-a456-${426614174100 + i}`);
const calendarId = '123e4567-e89b-42d3-a456-426614174110';

function value<T>(result: NoteWriteResult<T>): T {
  if (result.kind !== 'ok') throw new Error(`Notes operation returned ${result.kind}`);
  return result.value;
}

async function calendar() {
  return featureDatabase.run((db) =>
    db.getFirstAsync<{ title: string; revision: number }>(
      'SELECT title, revision FROM calendar_appointments WHERE id = ?',
      calendarId,
    ),
  );
}

export default function NotesRepositoryWebProbe() {
  const { ready, design, selectDesign } = useDesignSelection();
  const [status, setStatus] = useState('RUNNING');
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const mode = new URLSearchParams(window.location.search).get('mode') ?? 'verify';
    const repository = new SqliteNotesRepository();
    let index = 0;
    const app = createNotesApplication({
      repository,
      ids: { newId: () => ids[index++]! },
      clock: { nowUtcMs: () => Date.now() },
    });
    (async () => {
      if (mode === 'seed') {
        await selectDesign('elegant-planner');
        await featureDatabase.run((db) =>
          db.runAsync(
            `INSERT INTO calendar_appointments (id, title, profile_key, time_zone_id,
            start_local_date, start_local_time, start_offset_seconds, start_utc_ms,
            end_local_date, end_local_time, end_offset_seconds, end_utc_ms,
            created_at_utc_ms, modified_at_utc_ms, revision)
            VALUES (?, 'Synthetic Calendar preserved', 'work', 'UTC', '2026-11-18', '09:00', 0, 100,
              '2026-11-18', '10:00', 0, 200, 50, 50, 1)`,
            calendarId,
          ),
        );
        const notebook = value(await app.createNotebook('  Web Notebook ✨  '));
        const section = value(await app.createSection(notebook.id, notebook.revision, 'Section'));
        const first = value(
          await app.createPage(section.id, section.revision, 'First', 'One\n\nβ'),
        );
        const currentSection = (await app.getSection(section.id))!;
        const second = value(
          await app.createPage(section.id, currentSection.revision, 'Second', 'Delete me'),
        );
        value(
          await app.renameNotebook(
            notebook.id,
            (await app.getNotebook(notebook.id))!.revision,
            '  Web Notebook ✨  ',
          ),
        );
        value(
          await app.renameSection(
            section.id,
            (await app.getSection(section.id))!.revision,
            'Renamed section',
          ),
        );
        value(await app.renamePage(first.id, first.revision, 'Renamed page'));
        value(
          await app.updatePageContent(
            first.id,
            (await app.getPage(first.id))!.revision,
            'One\n\nβ updated',
          ),
        );
        value(
          await app.reorderPages(
            section.id,
            (await app.getSection(section.id))!.revision,
            [first.id, second.id],
            [second.id, first.id],
          ),
        );
        value(await app.deletePage(second.id, (await app.getPage(second.id))!.revision));
        if ((await app.updatePageContent(first.id, 1, 'stale')).kind !== 'conflict')
          throw new Error('Stale write was accepted');
      }
      if (mode === 'offline') {
        const page = await app.getPage(ids[2]!);
        if (!page) throw new Error('Page unavailable offline');
        value(await app.updatePageContent(page.id, page.revision, 'Saved offline β'));
      }
      if (design !== 'elegant-planner' && mode !== 'seed') throw new Error('Settings changed');
      const notebooks = await app.listNotebooks();
      const sections = await app.listSections(ids[0]!);
      const pages = await app.listPages(ids[1]!);
      const page = await app.getPage(ids[2]!);
      const recent = await app.listRecentPages(5);
      const appointment = await calendar();
      const expectedContent =
        mode === 'seed'
          ? 'One\n\nβ updated'
          : mode === 'offline' ||
              new URLSearchParams(window.location.search).get('expect') === 'offline'
            ? 'Saved offline β'
            : 'One\n\nβ updated';
      if (
        notebooks.length !== 1 ||
        notebooks[0]?.title !== '  Web Notebook ✨  ' ||
        sections.length !== 1 ||
        sections[0]?.title !== 'Renamed section' ||
        pages.length !== 1 ||
        pages[0]?.id !== ids[2] ||
        page?.title !== 'Renamed page' ||
        page.contentText !== expectedContent ||
        recent.length !== 1 ||
        recent[0]?.id !== ids[2] ||
        appointment?.title !== 'Synthetic Calendar preserved' ||
        appointment.revision !== 1 ||
        (await app.getPage(ids[3]!)) !== null
      )
        throw new Error('Repository persistence mismatch');
      return {
        mode,
        content: page.contentText,
        calendar: appointment.title,
        settings: mode === 'seed' ? 'elegant-planner' : design,
      };
    })().then(
      (result) => setStatus(`PASS ${JSON.stringify(result)}`),
      (error) => setStatus(`FAIL ${String(error)}`),
    );
  }, [ready, design, selectDesign]);
  return (
    <View>
      <Text testID="notes-repository-result">{status}</Text>
    </View>
  );
}
