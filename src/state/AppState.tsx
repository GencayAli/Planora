import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocales } from 'expo-localization';
import { useWindowDimensions } from 'react-native';
import { translate, type Key } from '../core/i18n';
import type { DesignId, Lang, LayoutClass, ProfileScope } from '../core/types';
import { getDb } from '../db/database';
import { loadSettings, saveSetting, type Settings } from '../db/repos';
import { THEMES, type Theme } from '../theme/tokens';

interface Ctx {
  settings: Settings;
  theme: Theme;
  layout: LayoutClass;
  width: number;
  version: number; // veri değişince artar; ekranlar buna bakarak yeniden yükler
  bump: () => void;
  t: (k: Key) => string;
  setDesign: (d: DesignId) => void;
  setLang: (l: Lang) => void;
  setScope: (s: ProfileScope) => void;
}

const AppCtx = createContext<Ctx | null>(null);

function deviceLang(): Lang {
  const code = getLocales()[0]?.languageCode;
  return code === 'de' || code === 'tr' ? code : 'en';
}

export function layoutFor(width: number): LayoutClass {
  if (width < 600) return 'phone';
  if (width <= 1024) return 'tablet';
  return 'desktop';
}

export type BootState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; settings: Settings };

export function useBoot(): BootState {
  const [state, setState] = useState<BootState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await getDb();
        const settings = await loadSettings(deviceLang());
        if (alive) setState({ status: 'ready', settings });
      } catch (e) {
        if (alive) setState({ status: 'error', message: String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

export function AppProvider({
  initial,
  children,
}: {
  initial: Settings;
  children: React.ReactNode;
}) {
  const [settings, setSettings] = useState<Settings>(initial);
  const [version, setVersion] = useState(0);
  const { width } = useWindowDimensions();

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  // Ayar değişimi yalnızca settings tablosuna yazar; kullanıcı kayıtlarına dokunmaz (FR-DES-04).
  const update = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    saveSetting(key, value).catch(() => undefined);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      settings,
      theme: THEMES[settings.design],
      layout: layoutFor(width),
      width,
      version,
      bump,
      t: (k) => translate(settings.lang, k),
      setDesign: (d) => update('design', d),
      setLang: (l) => update('lang', l),
      setScope: (s) => update('scope', s),
    }),
    [settings, width, version, bump, update],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp must be used inside AppProvider');
  return c;
}

/** Veri yükleyici: version veya bağımlılıklar değişince yeniden okur. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], initial: T): T {
  const { version } = useApp();
  const [data, setData] = useState<T>(initial);
  useEffect(() => {
    let alive = true;
    fn()
      .then((r) => {
        if (alive) setData(r);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return data;
}
