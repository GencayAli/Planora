import { useEffect, useRef, useState } from 'react';

import { featureDatabase } from '../../src/storage/feature-database';
import { createBackupOnlyController } from './backup-only-controller';
import { addOneByteToFixture, prepareExactMiB } from './size-fixture';

type Probe = {
  seed(): Promise<void>;
  prepare(sizeMiB: 1 | 3 | 5): Promise<number>;
  plusOne(): Promise<void>;
  fingerprint(): Promise<{ contentChars: number; sha256: string; tasks: number; pages: number }>;
  generate(): Promise<ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>>;
  download(): ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>;
  verify(): Promise<ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>>;
  inspect(): Promise<ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>>;
  failRead(): Promise<ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>>;
  snapshot(): ReturnType<ReturnType<typeof createBackupOnlyController>['getSnapshot']>;
};

declare global {
  interface Window {
    __phase6d3Memory?: Probe;
  }
}

/** Only exported through the temporary memory verification route. */
export default function MemoryProbe() {
  const [controller] = useState(createBackupOnlyController);
  const verifyInput = useRef<HTMLInputElement>(null);
  const inspectInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const snapshot = () => controller.getSnapshot();
    const selected = (input: HTMLInputElement | null) => {
      const file = input?.files?.[0];
      if (!file) throw new Error('No synthetic test file selected');
      return file;
    };
    window.__phase6d3Memory = {
      async seed() {
        const now = Date.now();
        await featureDatabase.run((db) =>
          db.runAsync(
            `INSERT OR IGNORE INTO tasks_items
             (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
              sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
             VALUES ('00000000-0000-4000-8000-00000000d399',
                     'Synthetic memory check', 'Synthetic only', 'personal', NULL, 0, NULL,
                     0, ?, ?, 1, NULL)`,
            now,
            now,
          ),
        );
      },
      prepare: prepareExactMiB,
      plusOne: addOneByteToFixture,
      async fingerprint() {
        const rows = await featureDatabase.run(async (db) => ({
          tasks: await db.getAllAsync<{ id: string; title: string }>(
            'SELECT id,title FROM tasks_items ORDER BY id',
          ),
          pages: await db.getAllAsync<{ id: string; content_text: string }>(
            'SELECT id,content_text FROM notes_pages ORDER BY id',
          ),
        }));
        const data = new TextEncoder().encode(JSON.stringify(rows));
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
        const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
        return {
          contentChars: rows.pages.reduce((total, page) => total + page.content_text.length, 0),
          sha256,
          tasks: rows.tasks.length,
          pages: rows.pages.length,
        };
      },
      async generate() {
        await controller.generate();
        return snapshot();
      },
      download() {
        controller.download();
        return snapshot();
      },
      async verify() {
        await controller.verify(selected(verifyInput.current));
        return snapshot();
      },
      async inspect() {
        await controller.inspect(selected(inspectInput.current));
        return snapshot();
      },
      async failRead() {
        await controller.verify({
          name: 'synthetic-read-failure.json',
          size: 1,
          arrayBuffer: async () => {
            throw new Error('Synthetic read failure');
          },
        });
        return snapshot();
      },
      snapshot,
    };
    return () => {
      delete window.__phase6d3Memory;
    };
  }, [controller]);

  return (
    <main>
      <h1>Isolated synthetic memory probe</h1>
      <input data-testid="memory-verify-file" ref={verifyInput} type="file" />
      <input data-testid="memory-inspect-file" ref={inspectInput} type="file" />
    </main>
  );
}
