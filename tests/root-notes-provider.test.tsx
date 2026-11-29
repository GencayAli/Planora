import { act, render, waitFor } from '@testing-library/react-native';

import { createNotesApplication } from '../src/features/notes/application/notes';
import { RootNotesProvider } from '../src/features/notes/presentation/RootNotesProvider';
import { useNotesController } from '../src/features/notes/presentation/useNotesController';
import { createBackupAdmissionController } from '../src/storage/backup-admission';
import { syntheticNotes } from './notes-ui-fixture';

it('keeps one Notes backup participant after its route child unmounts', async () => {
  const fixture = syntheticNotes();
  const app = createNotesApplication(fixture.deps);
  const book = await app.createNotebook('Book');
  if (book.kind !== 'ok') throw new Error('Book fixture failed');
  const section = await app.createSection(book.value.id, book.value.revision, 'Section');
  if (section.kind !== 'ok') throw new Error('Section fixture failed');
  const page = await app.createPage(section.value.id, section.value.revision, 'Page', 'Original');
  if (page.kind !== 'ok') throw new Error('Page fixture failed');
  const admission = createBackupAdmissionController();
  let current: ReturnType<typeof useNotesController> | null = null;
  function RouteChild() {
    current = useNotesController(fixture.deps, 'notes', 'modern-minimal', admission);
    return null;
  }
  const notes = () => {
    if (!current) throw new Error('Notes route did not mount');
    return current;
  };
  const shell = (show: boolean) => (
    <RootNotesProvider dependencies={fixture.deps} admission={admission} ownsStorage={() => true}>
      {show ? <RouteChild /> : null}
    </RootNotesProvider>
  );
  const view = await render(shell(true));
  await waitFor(() => expect(notes().notebookItems).toHaveLength(1));
  await act(async () => notes().openNotebook(book.value.id));
  await waitFor(() => expect(notes().sectionItems).toHaveLength(1));
  await act(async () => notes().openSection(section.value.id));
  await waitFor(() => expect(notes().pageItems).toHaveLength(1));
  await act(async () => notes().openPage(page.value.id));
  await act(async () => {
    expect(await notes().setNoteStage('editor')).toBe(true);
  });
  await act(async () => notes().setNoteText('Unmount-safe draft'));
  await view.rerender(shell(false));
  const barrier = admission.begin();
  try {
    expect(barrier.participants).toHaveLength(1);
    await act(async () => barrier.participants[0]!.flushAndVerify());
    barrier.freeze();
    expect((await app.getPage(page.value.id))?.contentText).toBe('Unmount-safe draft');
  } finally {
    barrier.release();
    await view.unmount();
  }
});
