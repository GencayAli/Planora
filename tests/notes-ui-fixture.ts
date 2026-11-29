import type { NotesDependencies } from '../src/features/notes/application/notes';
import type { NotesRepository } from '../src/features/notes/application/notes-repository';
import type {
  Notebook,
  NoteRecordBase,
  Page,
  Section,
} from '../src/features/notes/domain/note-records';

export function syntheticNotes(): { deps: NotesDependencies; repository: NotesRepository } {
  const notebooks = new Map<string, Notebook>();
  const sections = new Map<string, Section>();
  const pages = new Map<string, Page>();
  let nextId = 0;
  const base = (id: string, title: string, position: number, nowUtcMs: number) => ({
    id,
    title,
    position,
    createdAtUtcMs: nowUtcMs,
    modifiedAtUtcMs: nowUtcMs,
    revision: 1,
    deletedAtUtcMs: null,
  });
  const active = <T extends { deletedAtUtcMs: number | null }>(row: T | undefined): row is T =>
    !!row && row.deletedAtUtcMs === null;
  const ordered = <T extends NoteRecordBase>(rows: T[]) =>
    rows.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const rename = async <T extends NoteRecordBase>(
    rows: Map<string, T>,
    id: string,
    expectedRevision: number,
    title: string,
    nowUtcMs: number,
  ) => {
    const current = rows.get(id);
    if (!current) return { kind: 'missing' as const };
    if (!active(current)) return { kind: 'deleted' as const };
    if (current.revision !== expectedRevision) return { kind: 'conflict' as const };
    const value = { ...current, title, revision: current.revision + 1, modifiedAtUtcMs: nowUtcMs };
    rows.set(id, value as T);
    return { kind: 'ok' as const, value: value as T };
  };
  const tombstone = <T extends NoteRecordBase>(rows: Map<string, T>, row: T, nowUtcMs: number) =>
    rows.set(row.id, {
      ...row,
      deletedAtUtcMs: nowUtcMs,
      modifiedAtUtcMs: nowUtcMs,
      revision: row.revision + 1,
    });
  const bump = <T extends NoteRecordBase>(rows: Map<string, T>, row: T, nowUtcMs: number) =>
    rows.set(row.id, { ...row, revision: row.revision + 1, modifiedAtUtcMs: nowUtcMs });
  const reorder = async <T extends NoteRecordBase>(
    rows: Map<string, T>,
    siblings: T[],
    expectedIds: readonly string[],
    orderedIds: readonly string[],
    nowUtcMs: number,
  ) => {
    if (
      ordered(siblings)
        .map((row) => row.id)
        .join('|') !== expectedIds.join('|')
    )
      return { kind: 'conflict' as const };
    for (const [position, id] of orderedIds.entries()) {
      const row = rows.get(id);
      if (!row) return { kind: 'conflict' as const };
      rows.set(id, {
        ...row,
        position,
        revision: row.revision + (row.position === position ? 0 : 1),
        modifiedAtUtcMs: row.position === position ? row.modifiedAtUtcMs : nowUtcMs,
      });
    }
    return { kind: 'ok' as const, value: undefined };
  };
  const repository: NotesRepository = {
    createNotebook: async ({ id, title, nowUtcMs }) => {
      const value = base(id, title, notebooks.size, nowUtcMs);
      notebooks.set(id, value);
      return { kind: 'ok', value };
    },
    getNotebook: async (id) => {
      const row = notebooks.get(id);
      return active(row) ? row : null;
    },
    listNotebooks: async () => ordered([...notebooks.values()].filter((row) => active(row))),
    renameNotebook: async ({ id, expectedRevision, title, nowUtcMs }) =>
      rename(notebooks, id, expectedRevision, title, nowUtcMs),
    reorderNotebooks: async ({ expectedIds, orderedIds, nowUtcMs }) =>
      reorder(
        notebooks,
        [...notebooks.values()].filter((row) => active(row)),
        expectedIds,
        orderedIds,
        nowUtcMs,
      ),
    deleteNotebook: async ({ id, expectedRevision, nowUtcMs }) => {
      const row = notebooks.get(id);
      if (!row) return { kind: 'missing' };
      if (!active(row)) return { kind: 'deleted' };
      if (row.revision !== expectedRevision) return { kind: 'conflict' };
      for (const section of sections.values())
        if (section.notebookId === id && active(section)) {
          for (const page of pages.values())
            if (page.sectionId === section.id && active(page)) tombstone(pages, page, nowUtcMs);
          tombstone(sections, section, nowUtcMs);
        }
      tombstone(notebooks, row, nowUtcMs);
      return { kind: 'ok', value: undefined };
    },
    createSection: async ({ id, notebookId, title, nowUtcMs, expectedNotebookRevision }) => {
      const parent = notebooks.get(notebookId);
      if (!active(parent)) return { kind: 'missing' };
      if (parent.revision !== expectedNotebookRevision) return { kind: 'conflict' };
      const value = { ...base(id, title, sections.size, nowUtcMs), notebookId };
      sections.set(id, value);
      notebooks.set(notebookId, { ...parent, revision: parent.revision + 1 });
      return { kind: 'ok', value };
    },
    getSection: async (id) => {
      const row = sections.get(id);
      return active(row) && active(notebooks.get(row.notebookId)) ? row : null;
    },
    listSections: async (notebookId) =>
      ordered(
        [...sections.values()].filter(
          (row) =>
            row.notebookId === notebookId && active(row) && active(notebooks.get(notebookId)),
        ),
      ),
    renameSection: async ({ id, expectedRevision, title, nowUtcMs }) =>
      rename(sections, id, expectedRevision, title, nowUtcMs),
    reorderSections: async ({
      parentId,
      expectedParentRevision,
      expectedIds,
      orderedIds,
      nowUtcMs,
    }) => {
      const parent = notebooks.get(parentId);
      if (!active(parent)) return { kind: 'missing' };
      if (parent.revision !== expectedParentRevision) return { kind: 'conflict' };
      const outcome = await reorder(
        sections,
        [...sections.values()].filter((row) => row.notebookId === parentId && active(row)),
        expectedIds,
        orderedIds,
        nowUtcMs,
      );
      if (outcome.kind === 'ok') bump(notebooks, parent, nowUtcMs);
      return outcome;
    },
    deleteSection: async ({ id, expectedRevision, nowUtcMs }) => {
      const row = sections.get(id);
      if (!row) return { kind: 'missing' };
      if (!active(row)) return { kind: 'deleted' };
      if (row.revision !== expectedRevision) return { kind: 'conflict' };
      for (const page of pages.values())
        if (page.sectionId === id && active(page)) tombstone(pages, page, nowUtcMs);
      tombstone(sections, row, nowUtcMs);
      const parent = notebooks.get(row.notebookId);
      if (parent) bump(notebooks, parent, nowUtcMs);
      return { kind: 'ok', value: undefined };
    },
    createPage: async ({
      id,
      sectionId,
      title,
      contentText,
      nowUtcMs,
      expectedSectionRevision,
    }) => {
      const parent = sections.get(sectionId);
      if (!active(parent) || !active(notebooks.get(parent.notebookId))) return { kind: 'missing' };
      if (parent.revision !== expectedSectionRevision) return { kind: 'conflict' };
      const value = { ...base(id, title, pages.size, nowUtcMs), sectionId, contentText };
      pages.set(id, value);
      sections.set(sectionId, { ...parent, revision: parent.revision + 1 });
      return { kind: 'ok', value };
    },
    getPage: async (id) => {
      const row = pages.get(id);
      const section = row ? sections.get(row.sectionId) : undefined;
      return active(row) && active(section) && active(notebooks.get(section.notebookId))
        ? row
        : null;
    },
    listPages: async (sectionId) =>
      ordered(
        [...pages.values()].filter(
          (row) => row.sectionId === sectionId && active(row) && active(sections.get(sectionId)),
        ),
      ).map(({ contentText: _contentText, ...summary }) => summary),
    listRecentPages: async (limit) =>
      [...pages.values()]
        .filter((row) => {
          const section = sections.get(row.sectionId);
          return active(row) && active(section) && active(notebooks.get(section.notebookId));
        })
        .sort((a, b) => b.modifiedAtUtcMs - a.modifiedAtUtcMs)
        .slice(0, limit)
        .map(({ contentText: _contentText, ...summary }) => summary),
    renamePage: async ({ id, expectedRevision, title, nowUtcMs }) =>
      rename(pages, id, expectedRevision, title, nowUtcMs),
    updatePageContent: async ({ id, expectedRevision, contentText, nowUtcMs }) => {
      const row = pages.get(id);
      if (!active(row)) return { kind: 'missing' };
      if (row.revision !== expectedRevision) return { kind: 'conflict' };
      const value = {
        ...row,
        contentText,
        revision: row.revision + 1,
        modifiedAtUtcMs: Math.max(nowUtcMs, row.modifiedAtUtcMs),
      };
      pages.set(id, value);
      return { kind: 'ok', value };
    },
    reorderPages: async ({
      parentId,
      expectedParentRevision,
      expectedIds,
      orderedIds,
      nowUtcMs,
    }) => {
      const parent = sections.get(parentId);
      if (!active(parent)) return { kind: 'missing' };
      if (parent.revision !== expectedParentRevision) return { kind: 'conflict' };
      const outcome = await reorder(
        pages,
        [...pages.values()].filter((row) => row.sectionId === parentId && active(row)),
        expectedIds,
        orderedIds,
        nowUtcMs,
      );
      if (outcome.kind === 'ok') bump(sections, parent, nowUtcMs);
      return outcome;
    },
    deletePage: async ({ id, expectedRevision, nowUtcMs }) => {
      const row = pages.get(id);
      if (!row) return { kind: 'missing' };
      if (!active(row)) return { kind: 'deleted' };
      if (row.revision !== expectedRevision) return { kind: 'conflict' };
      tombstone(pages, row, nowUtcMs);
      const parent = sections.get(row.sectionId);
      if (parent) bump(sections, parent, nowUtcMs);
      return { kind: 'ok', value: undefined };
    },
  };
  return {
    deps: {
      repository,
      ids: { newId: () => `123e4567-e89b-42d3-a456-${String(++nextId).padStart(12, '0')}` },
      clock: { nowUtcMs: () => Date.now() },
    },
    repository,
  };
}
