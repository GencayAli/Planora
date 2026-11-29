import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PropsWithChildren } from 'react';

import type { DesignId } from '../domain/design';
import { DEFAULT_DESIGN } from '../domain/design';
import type { DesignPreferenceRepository } from '../application/design-preferences';
import { createDesignPreferences } from '../application/design-preferences';
import { useOptionalLiveMaintenance } from '../../../storage/LiveMaintenanceGate';

type DesignContextValue = {
  design: DesignId;
  ready: boolean;
  error: string | null;
  selectDesign: (design: DesignId) => Promise<void>;
};

const DesignContext = createContext<DesignContextValue | null>(null);

export function DesignProvider({
  children,
  repository,
}: PropsWithChildren<{ repository: DesignPreferenceRepository }>) {
  const maintenance = useOptionalLiveMaintenance();
  const [lease] = useState(() => maintenance?.epoch.lease());
  useEffect(() => () => lease?.retire(), [lease]);
  const preferences = useMemo(
    () =>
      createDesignPreferences(
        lease
          ? {
              read: () => {
                lease.assertCurrent();
                return repository.read();
              },
              write: (design) => {
                lease.assertCurrent();
                return repository.write(design);
              },
            }
          : repository,
      ),
    [repository, lease],
  );
  const [design, setDesign] = useState<DesignId>(DEFAULT_DESIGN);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    preferences
      .load()
      .then((saved) => {
        if (active) setDesign(saved);
      })
      .catch(() => {
        if (active) setError('Could not load your design preference.');
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [preferences]);

  const selectDesign = useCallback(
    async (nextDesign: DesignId) => {
      try {
        await preferences.select(nextDesign);
        if (activeRef.current) {
          setDesign(nextDesign);
          setError(null);
        }
      } catch {
        if (activeRef.current) setError('Could not save your design preference.');
      }
    },
    [preferences],
  );

  return (
    <DesignContext.Provider value={{ design, ready, error, selectDesign }}>
      {children}
    </DesignContext.Provider>
  );
}

export function useDesignSelection(): DesignContextValue {
  const context = useContext(DesignContext);
  if (!context) throw new Error('useDesignSelection must be used within DesignProvider');
  return context;
}
