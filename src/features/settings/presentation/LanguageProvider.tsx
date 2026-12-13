import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import type { PropsWithChildren } from 'react';

import {
  createLanguagePreferences,
  type LanguagePreferenceRepository,
} from '../application/language-preferences';
import { DEFAULT_LANGUAGE, type LanguageId } from '../domain/language';
import { useOptionalLiveMaintenance } from '../../../storage/LiveMaintenanceGate';
import { syncWebDocumentLanguage } from './web-document-language';

type LanguageContextValue = {
  language: LanguageId;
  ready: boolean;
  error: 'load' | 'invalid' | 'save' | null;
  selectLanguage: (language: LanguageId) => Promise<void>;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({
  children,
  repository,
}: PropsWithChildren<{ repository: LanguagePreferenceRepository }>) {
  const maintenance = useOptionalLiveMaintenance();
  const [lease] = useState(() => maintenance?.epoch.lease());
  useEffect(() => () => lease?.retire(), [lease]);
  const preferences = useMemo(
    () =>
      createLanguagePreferences(
        lease
          ? {
              read: () => {
                lease.assertCurrent();
                return repository.read();
              },
              write: (language) => {
                lease.assertCurrent();
                return repository.write(language);
              },
            }
          : repository,
      ),
    [repository, lease],
  );
  const [language, setLanguage] = useState<LanguageId>(DEFAULT_LANGUAGE);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<LanguageContextValue['error']>(null);

  useLayoutEffect(() => {
    syncWebDocumentLanguage(language);
  }, [language]);

  useEffect(() => {
    let active = true;
    preferences
      .load()
      .then(({ language: saved, invalidStoredValue }) => {
        if (!active) return;
        setLanguage(saved);
        setError(invalidStoredValue ? 'invalid' : null);
      })
      .catch(() => {
        if (active) {
          setError('load');
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [preferences]);

  const selectLanguage = useCallback(
    async (next: LanguageId) => {
      try {
        await preferences.select(next);
        setLanguage(next);
        setError(null);
      } catch {
        setError('save');
      }
    },
    [preferences],
  );

  return (
    <LanguageContext.Provider value={{ language, ready, error, selectLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguageSelection(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguageSelection must be used within LanguageProvider');
  return context;
}
