import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { createNotesApplication } from '../src/features/notes/application/notes';
import { useNotesController } from '../src/features/notes/presentation/useNotesController';
import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { createBackupConsistencyCoordinator } from '../src/storage/backup-consistency';
import { syntheticNotes } from './notes-ui-fixture';

async function openedEditor() {
  const fixture = syntheticNotes();
  const app = createNotesApplication(fixture.deps);
  const book = await app.createNotebook('Notebook');
  if (book.kind !== 'ok') throw new Error('Synthetic notebook failed');
  const section = await app.createSection(book.value.id, book.value.revision, 'Section');
  if (section.kind !== 'ok') throw new Error('Synthetic section failed');
  const page = await app.createPage(section.value.id, section.value.revision, 'Page', 'Original');
  if (page.kind !== 'ok') throw new Error('Synthetic page failed');
  const admission = createBackupAdmissionController();
  const view = await renderHook(() =>
    useNotesController(fixture.deps, 'notes', 'modern-minimal', admission),
  );
  await waitFor(() => expect(view.result.current.notebookItems).toHaveLength(1));
  await act(async () => view.result.current.openNotebook(book.value.id));
  await waitFor(() => expect(view.result.current.sectionItems).toHaveLength(1));
  await act(async () => view.result.current.openSection(section.value.id));
  await waitFor(() => expect(view.result.current.pageItems).toHaveLength(1));
  await act(async () => view.result.current.openPage(page.value.id));
  await act(async () => {
    expect(await view.result.current.setNoteStage('editor')).toBe(true);
  });
  const coordinator = createBackupConsistencyCoordinator({
    admission,
    feature: {
      runForConsistency: async <T,>(operation: (db: SQLiteDatabase) => Promise<T>) =>
        operation({
          withTransactionAsync: async (task: () => Promise<void>) => task(),
        } as SQLiteDatabase),
    },
    readSettings: async () => 'modern-minimal',
    owner: { isOwned: () => true, subscribe: () => () => undefined },
  });
  return { app, fixture, page: page.value, admission, view, coordinator };
}

it('commits pending Notes text before snapshot eligibility and resumes editing', async () => {
  const h = await openedEditor();
  try {
    await act(async () => h.view.result.current.setNoteText('Draft café ☕'));
    let duringSnapshot = '';
    await act(async () => {
      await h.coordinator.withConsistentRead(async () => {
        duringSnapshot = (await h.app.getPage(h.page.id))?.contentText ?? '';
        h.view.result.current.setNoteText('Blocked edit');
        return undefined;
      });
    });
    expect(duringSnapshot).toBe('Draft café ☕');
    expect((await h.app.getPage(h.page.id))?.contentText).toBe('Draft café ☕');
    expect(h.view.result.current.noteText).toBe('Draft café ☕');
    await act(async () => h.view.result.current.setNoteText('After backup'));
    expect(h.view.result.current.noteText).toBe('After backup');
  } finally {
    h.view.unmount();
  }
});

it('rejects a failed autosave while retaining the draft', async () => {
  const h = await openedEditor();
  const write = h.fixture.repository.updatePageContent;
  h.fixture.repository.updatePageContent = async () => {
    throw new Error('synthetic write failure');
  };
  try {
    await act(async () => h.view.result.current.setNoteText('Unsaved draft'));
    await act(async () => {
      await expect(h.coordinator.withConsistentRead(async () => true)).rejects.toThrow(
        'Notes backup flush failed',
      );
    });
    expect(h.admission.getPhase()).toBe('idle');
    expect(h.view.result.current.noteText).toBe('Unsaved draft');
    expect((await h.app.getPage(h.page.id))?.contentText).toBe('Original');
  } finally {
    h.fixture.repository.updatePageContent = write;
    h.view.unmount();
  }
});

it('rejects a stale revision and preserves the local draft', async () => {
  const h = await openedEditor();
  try {
    await act(async () => h.view.result.current.setNoteText('My draft'));
    const external = await h.app.updatePageContent(h.page.id, h.page.revision, 'Other edit');
    expect(external.kind).toBe('ok');
    await act(async () => {
      await expect(h.coordinator.withConsistentRead(async () => true)).rejects.toThrow(
        'Notes backup flush failed',
      );
    });
    expect(h.admission.getPhase()).toBe('idle');
    expect(h.view.result.current.noteText).toBe('My draft');
    expect((await h.app.getPage(h.page.id))?.contentText).toBe('Other edit');
  } finally {
    h.view.unmount();
  }
});
