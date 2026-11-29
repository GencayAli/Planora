import { useEffect, useRef } from 'react';

import { createWebPreRestoreHandoff } from '../../src/storage/pre-restore-handoff';
import { featureDatabase } from '../../src/storage/feature-database';
import SyntheticRestoreProbe from '../phase6c2c1/SyntheticRestoreProbe';

type Session = Awaited<ReturnType<ReturnType<typeof createWebPreRestoreHandoff>['begin']>>;

/** Disposable browser fixture. No normal route imports this component. */
export default function HandoffProbe() {
  const sessionRef = useRef<Session | null>(null);
  useEffect(() => {
    const api = {
      async begin() {
        sessionRef.current?.dispose();
        sessionRef.current = await createWebPreRestoreHandoff().begin();
        return true;
      },
      requestDelivery() {
        if (!sessionRef.current) throw new Error('No handoff session');
        sessionRef.current.requestDelivery();
      },
      async verifySelected() {
        if (!sessionRef.current) throw new Error('No handoff session');
        const input = document.querySelector<HTMLInputElement>('[data-testid="handoff-file"]');
        if (!input?.files?.[0]) throw new Error('No selected backup file');
        return sessionRef.current.verifyReselectedFile(input.files[0]);
      },
      async recheck() {
        if (!sessionRef.current) throw new Error('No handoff session');
        return sessionRef.current.assertCurrentUnchanged();
      },
      async mutate(kind: 'calendar' | 'notes' | 'tasks') {
        const table = {
          calendar: 'calendar_appointments',
          notes: 'notes_pages',
          tasks: 'tasks_items',
        }[kind];
        await featureDatabase.run((db) =>
          db.runAsync(
            `UPDATE ${table} SET revision = revision + 1 WHERE id = (SELECT id FROM ${table} LIMIT 1)`,
          ),
        );
      },
      dispose() {
        sessionRef.current?.dispose();
        sessionRef.current = null;
      },
    };
    const target = window as unknown as { __phase6c2c2a?: typeof api };
    target.__phase6c2c2a = api;
    return () => {
      api.dispose();
      delete target.__phase6c2c2a;
    };
  }, []);
  return (
    <div>
      <button data-testid="handoff-download" onClick={() => sessionRef.current?.requestDelivery()}>
        Request synthetic backup download
      </button>
      <input data-testid="handoff-file" type="file" accept=".json,application/json" />
      <SyntheticRestoreProbe />
    </div>
  );
}
