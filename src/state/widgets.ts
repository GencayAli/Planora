import { useCallback } from 'react';
import { getRaw, setRaw } from '../db/repos';
import { useApp, useLoad } from './AppState';

export type WidgetId = 'upcoming' | 'tasks' | 'important' | 'recent';
export interface WidgetPref {
  id: WidgetId;
  visible: boolean;
}

export const DEFAULT_WIDGETS: WidgetPref[] = [
  { id: 'upcoming', visible: true },
  { id: 'tasks', visible: true },
  { id: 'important', visible: true },
  { id: 'recent', visible: true },
];

function parse(raw: string | null): WidgetPref[] {
  if (!raw) return DEFAULT_WIDGETS;
  try {
    const arr: unknown = JSON.parse(raw);
    if (!Array.isArray(arr)) return DEFAULT_WIDGETS;
    const known = new Set(DEFAULT_WIDGETS.map((w) => w.id));
    const seen = new Set<string>();
    const out: WidgetPref[] = [];
    for (const x of arr as Partial<WidgetPref>[]) {
      if (x && typeof x.id === 'string' && known.has(x.id as WidgetId) && !seen.has(x.id)) {
        seen.add(x.id);
        out.push({ id: x.id as WidgetId, visible: x.visible !== false });
      }
    }
    for (const d of DEFAULT_WIDGETS) if (!seen.has(d.id)) out.push(d);
    return out;
  } catch {
    return DEFAULT_WIDGETS;
  }
}

export function useWidgets(): [WidgetPref[], (next: WidgetPref[]) => void] {
  const { bump } = useApp();
  const prefs = useLoad(async () => parse(await getRaw('widgets')), [], DEFAULT_WIDGETS);
  const save = useCallback(
    (next: WidgetPref[]) => {
      setRaw('widgets', JSON.stringify(next))
        .then(bump)
        .catch(() => undefined);
    },
    [bump],
  );
  return [prefs, save];
}
