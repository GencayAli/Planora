import type { ComponentRef } from 'react';
import type { TextInput } from 'react-native';

/** Selects the rendered draft without changing its value or requesting clipboard access. */
export function selectNotesDraftForCopy(
  input: ComponentRef<typeof TextInput> | null,
  draftLength: number,
  isWeb: boolean,
): void {
  if (!input) return;
  input.focus();
  if (isWeb) {
    // React Native Web forwards TextInput's ref to its textarea host node.
    (input as unknown as HTMLTextAreaElement).setSelectionRange(0, draftLength);
  } else {
    input.setNativeProps({ selection: { start: 0, end: draftLength } });
  }
}
