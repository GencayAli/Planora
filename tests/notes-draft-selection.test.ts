import { selectNotesDraftForCopy } from '../src/prototype/notes-draft-selection';

type DraftInput = NonNullable<Parameters<typeof selectNotesDraftForCopy>[0]>;

function webEditor(text: string) {
  const editor = {
    value: text,
    focused: false,
    start: text.length,
    end: text.length,
    calls: [] as string[],
    focus() {
      this.focused = true;
      this.calls.push('focus');
    },
    setSelectionRange(start: number, end: number) {
      this.start = start;
      this.end = end;
      this.calls.push('select');
    },
  };
  return editor;
}

it.each([
  ['empty draft', ''],
  ['multiline draft', 'first line\nsecond line'],
  ['German characters', 'Ärger über Straße\nGrüße'],
  ['Turkish characters', 'İstanbul, ıslak, Şırnak\nçığ'],
  ['Unicode and emoji', 'Café 📝\n👩🏽‍💻 notes'],
])('selects the complete %s without changing its content', (_label, text) => {
  const editor = webEditor(text);
  selectNotesDraftForCopy(editor as unknown as DraftInput, text.length, true);
  expect(editor.focused).toBe(true);
  expect(editor.calls).toEqual(['focus', 'select']);
  expect([editor.start, editor.end]).toEqual([0, text.length]);
  expect(editor.value.slice(editor.start, editor.end)).toBe(text);
  expect(editor.value).toBe(text);
});

it('selects only the active editor after page navigation and on repeated requests', () => {
  const first = webEditor('First failed draft');
  const second = webEditor('Second failed draft 📝');
  selectNotesDraftForCopy(first as unknown as DraftInput, first.value.length, true);
  selectNotesDraftForCopy(second as unknown as DraftInput, second.value.length, true);
  second.start = second.end;
  selectNotesDraftForCopy(second as unknown as DraftInput, second.value.length, true);
  expect([first.start, first.end]).toEqual([0, first.value.length]);
  expect([second.start, second.end]).toEqual([0, second.value.length]);
  expect(second.calls).toEqual(['focus', 'select', 'focus', 'select']);
  expect(first.value).toBe('First failed draft');
  expect(second.value).toBe('Second failed draft 📝');
});

it('retains the native TextInput selection path and does nothing without an editor', () => {
  const calls: unknown[] = [];
  const input = {
    focus: () => calls.push('focus'),
    setNativeProps: (props: unknown) => calls.push(props),
  } as unknown as DraftInput;
  selectNotesDraftForCopy(null, 5, false);
  expect(calls).toEqual([]);
  selectNotesDraftForCopy(input, 5, false);
  expect(calls).toEqual(['focus', { selection: { start: 0, end: 5 } }]);
});
