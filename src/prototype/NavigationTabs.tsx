import type { ReactNode } from 'react';
import { Platform, Pressable, type PressableProps } from 'react-native';

import { SCREEN_IDS, SCREEN_LABELS, type PrototypeState, type ScreenId } from './types';

export const navigationPanelId = 'planora-navigation-panel';
export const navigationTabId = (id: ScreenId) => `planora-navigation-tab-${id}`;

export function NavigationTab({
  id,
  state,
  children,
  style,
}: {
  id: ScreenId;
  state: PrototypeState;
  children: ReactNode;
  style: PressableProps['style'];
}) {
  const selected = state.screen === id;
  const activate = (next: ScreenId) =>
    next === 'notes' ? state.openNotes() : state.setScreen(next);

  return (
    <Pressable
      testID={`nav-${id}`}
      nativeID={navigationTabId(id)}
      accessibilityRole="tab"
      accessibilityLabel={state.t(SCREEN_LABELS[id])}
      accessibilityState={{ selected }}
      aria-selected={selected}
      {...{ 'aria-controls': navigationPanelId }}
      tabIndex={selected ? 0 : -1}
      onPress={() => activate(id)}
      onKeyDown={(event) => {
        if (Platform.OS !== 'web') return;
        const key = (event.nativeEvent as KeyboardEvent).key;
        const index = SCREEN_IDS.indexOf(id);
        const next =
          key === 'Home'
            ? SCREEN_IDS[0]
            : key === 'End'
              ? SCREEN_IDS[SCREEN_IDS.length - 1]
              : key === 'ArrowRight' || key === 'ArrowDown'
                ? SCREEN_IDS[(index + 1) % SCREEN_IDS.length]
                : key === 'ArrowLeft' || key === 'ArrowUp'
                  ? SCREEN_IDS[(index - 1 + SCREEN_IDS.length) % SCREEN_IDS.length]
                  : null;
        if (!next) return;
        event.preventDefault();
        activate(next);
        document.getElementById(navigationTabId(next))?.focus();
      }}
      style={style}
    >
      {children}
    </Pressable>
  );
}
