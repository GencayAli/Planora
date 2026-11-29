import { useEffect } from 'react';

import Index from '../../src/app/index';
import { backupAdmission } from '../../src/storage/backup-admission';
import { backupConsistency } from '../../src/storage/backup-consistency';
import { exportBackupBytes, readBackupRows } from '../../src/storage/backup-export';
import {
  createBackupPayload,
  encodeBackup,
  BACKUP_MAX_BYTES,
} from '../../src/storage/backup-format';
import { featureDatabase } from '../../src/storage/feature-database';
import Storage from 'expo-sqlite/kv-store';

const notebookId = '00000000-0000-4000-8000-000000000101';
const sectionId = '00000000-0000-4000-8000-000000000102';
const pageId = (index: number) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
const oneMiB = 1_048_576;
const designKey = 'planora.settings.design.v1';

type HeapInfo = { used: number | null; total: number | null };
function heap(): HeapInfo {
  const memory = (
    performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }
  ).memory;
  return { used: memory?.usedJSHeapSize ?? null, total: memory?.totalJSHeapSize ?? null };
}

export default function PerformanceProbe() {
  useEffect(() => {
    const api = {
      environment() {
        return {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          memoryApi: !!(performance as Performance & { memory?: unknown }).memory,
          uaMemoryApi:
            typeof (performance as Performance & { measureUserAgentSpecificMemory?: unknown })
              .measureUserAgentSpecificMemory === 'function',
          crossOriginIsolated: globalThis.crossOriginIsolated,
          deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
          hardwareConcurrency: navigator.hardwareConcurrency,
        };
      },
      heap,
      async uaMemory() {
        try {
          const api = performance as Performance & {
            measureUserAgentSpecificMemory?: () => Promise<{ bytes: number; breakdown: unknown[] }>;
          };
          if (!api.measureUserAgentSpecificMemory) return { available: false };
          const result = await api.measureUserAgentSpecificMemory();
          return { available: true, bytes: result.bytes, entries: result.breakdown.length };
        } catch (error) {
          return { available: true, error: String(error) };
        }
      },
      phase: () => backupAdmission.getPhase(),
      async initialize() {
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            await db.runAsync(
              `INSERT INTO notes_notebooks
              (id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
             VALUES (?, 'Synthetic performance notebook', 0, 1, 1, 1, NULL)`,
              notebookId,
            );
            await db.runAsync(
              `INSERT INTO notes_sections
              (id,notebook_id,title,position,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
             VALUES (?, ?, 'Synthetic performance section', 0, 1, 1, 1, NULL)`,
              sectionId,
              notebookId,
            );
            await db.execAsync(`INSERT INTO calendar_appointments
            (id,title,description,profile_key,time_zone_id,start_local_date,start_local_time,
             start_offset_seconds,start_utc_ms,end_local_date,end_local_time,end_offset_seconds,
             end_utc_ms,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('00000000-0000-4000-8000-000000000103','Synthetic performance',NULL,
              'work','UTC','2026-11-21','10:00',0,100,'2026-11-21','11:00',0,200,1,1,1,NULL);
            INSERT INTO tasks_items
            (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
             sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
            VALUES ('00000000-0000-4000-8000-000000000104','Synthetic performance task',
              '', 'personal',NULL,0,NULL,0,1,1,1,NULL);`);
          }),
        );
      },
      async prepare(targetBytes: number) {
        const count = Math.ceil(targetBytes / oneMiB);
        if (count < 1 || count > 51) throw new Error('Invalid synthetic workload');
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            await db.runAsync('DELETE FROM notes_pages');
            for (let index = 1; index <= count; index++)
              await db.runAsync(
                `INSERT INTO notes_pages
                (id,section_id,title,content_text,position,created_at_utc_ms,
                 modified_at_utc_ms,revision,deleted_at_utc_ms)
               VALUES (?, ?, ?, '', ?, 1, 1, 1, ?)`,
                pageId(index),
                sectionId,
                `Synthetic page ${index}`,
                index,
                index % 7 === 0 ? 2 : null,
              );
          }),
        );
        const base = (await exportBackupBytes()).length;
        const filler = targetBytes - base;
        if (filler < 0 || filler > count * oneMiB)
          throw new Error(`Workload cannot fit target: ${targetBytes}, base ${base}`);
        let remaining = filler;
        await featureDatabase.run(async (db) =>
          db.withTransactionAsync(async () => {
            for (let index = 1; index <= count; index++) {
              const length = Math.min(oneMiB, remaining);
              remaining -= length;
              if (length > 0)
                await db.runAsync(
                  'UPDATE notes_pages SET content_text = ? WHERE id = ?',
                  'x'.repeat(length),
                  pageId(index),
                );
            }
          }),
        );
        return { targetBytes, baseBytes: base, pages: count, fillerBytes: filler, remaining };
      },
      async measure() {
        let peak = heap().used;
        const sample = () => {
          const used = heap().used;
          if (used !== null && (peak === null || used > peak)) peak = used;
        };
        const baseline = heap();
        const timer = setInterval(sample, 10);
        let digestMs = 0;
        let digestCalls = 0;
        let digestBytes = 0;
        const subtle = crypto.subtle;
        const previous = Object.getOwnPropertyDescriptor(subtle, 'digest');
        const original = subtle.digest.bind(subtle);
        Object.defineProperty(subtle, 'digest', {
          configurable: true,
          value: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
            const start = performance.now();
            try {
              return await original(algorithm, data);
            } finally {
              digestMs += performance.now() - start;
              digestCalls++;
              digestBytes += data.byteLength;
              sample();
            }
          },
        });
        try {
          const snapshotStart = performance.now();
          const snapshot = await backupConsistency.withConsistentRead(async (db, design, signal) =>
            createBackupPayload(await readBackupRows(db, signal), design, Date.now()),
          );
          const snapshotMs = performance.now() - snapshotStart;
          const afterSnapshot = heap();
          sample();
          const encodeStart = performance.now();
          const encoded = await encodeBackup(snapshot);
          const encodeMs = performance.now() - encodeStart;
          const outputBytes = encoded.length;
          const afterEncode = heap();
          sample();
          return {
            outputBytes,
            snapshotMs,
            encodeMs,
            serializationAndUtf8Ms: encodeMs - digestMs,
            digestMs,
            digestCalls,
            digestBytes,
            baseline,
            afterSnapshot,
            afterEncode,
            phasePeakSampled: peak,
          };
        } finally {
          clearInterval(timer);
          if (previous) Object.defineProperty(subtle, 'digest', previous);
          else Reflect.deleteProperty(subtle, 'digest');
        }
      },
      async measureActual() {
        const baseline = heap();
        let peak = baseline.used;
        const sample = () => {
          const used = heap().used;
          if (used !== null && (peak === null || used > peak)) peak = used;
        };
        const timer = setInterval(sample, 10);
        try {
          const start = performance.now();
          const bytes = await exportBackupBytes();
          const totalExportMs = performance.now() - start;
          sample();
          return {
            outputBytes: bytes.length,
            totalExportMs,
            baseline,
            afterExport: heap(),
            peakSampled: peak,
          };
        } finally {
          clearInterval(timer);
        }
      },
      async attempt() {
        try {
          const result = await exportBackupBytes();
          return { ok: true, bytes: result.length, phase: backupAdmission.getPhase() };
        } catch (error) {
          return { ok: false, error: String(error), phase: backupAdmission.getPhase() };
        }
      },
      async checkRows() {
        return featureDatabase.run(async (db) => {
          const count = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM notes_pages',
          );
          const calendar = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM calendar_appointments',
          );
          const tasks = await db.getFirstAsync<{ count: number }>(
            'SELECT count(*) AS count FROM tasks_items',
          );
          return { pages: count?.count, calendar: calendar?.count, tasks: tasks?.count };
        });
      },
      async fingerprint() {
        const stable = await backupConsistency.withConsistentRead(async (db, design, signal) =>
          JSON.stringify({ rows: await readBackupRows(db, signal), design }),
        );
        const digest = new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable)),
        );
        return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      },
      async truncateLastPage(chars: number) {
        await featureDatabase.run(async (db) =>
          db.runAsync(
            `UPDATE notes_pages SET content_text = substr(content_text,1,length(content_text)-?)
            WHERE id=(SELECT id FROM notes_pages ORDER BY position DESC LIMIT 1)`,
            chars,
          ),
        );
      },
      async appendLastPage(chars: number) {
        await featureDatabase.run(async (db) =>
          db.runAsync(
            `UPDATE notes_pages SET content_text = content_text || ?
            WHERE id=(SELECT id FROM notes_pages ORDER BY position DESC LIMIT 1)`,
            'x'.repeat(chars),
          ),
        );
      },
      failingNotes() {
        return backupAdmission.registerNotes({
          freezeEdits: () => undefined,
          flushAndVerify: async () => {
            throw new Error('Injected Notes flush failure');
          },
          resumeEdits: () => undefined,
        });
      },
      async failure(kind: 'digest' | 'serialization' | 'sqlite' | 'settings' | 'cancel' | 'notes') {
        let restore: () => void = () => undefined;
        const signal = kind === 'cancel' ? AbortSignal.abort() : undefined;
        try {
          if (kind === 'digest') {
            const subtle = crypto.subtle;
            const previous = Object.getOwnPropertyDescriptor(subtle, 'digest');
            Object.defineProperty(subtle, 'digest', {
              configurable: true,
              value: async () => {
                throw new Error('Injected digest failure');
              },
            });
            restore = () => {
              if (previous) Object.defineProperty(subtle, 'digest', previous);
              else Reflect.deleteProperty(subtle, 'digest');
            };
          } else if (kind === 'serialization') {
            const previous = TextEncoder.prototype.encode;
            TextEncoder.prototype.encode = function (input?: string) {
              if (input?.startsWith('{"format":"planora-backup"'))
                throw new Error('Injected serialization failure');
              return previous.call(this, input);
            };
            restore = () => {
              TextEncoder.prototype.encode = previous;
            };
          } else if (kind === 'sqlite') {
            const previous = featureDatabase.runForConsistency;
            featureDatabase.runForConsistency = async () => {
              throw new Error('Injected SQLite read failure');
            };
            restore = () => {
              featureDatabase.runForConsistency = previous;
            };
          } else if (kind === 'settings') {
            const previous = Storage.getItem;
            Storage.getItem = () => {
              throw new Error('Injected Settings read failure');
            };
            restore = () => {
              Storage.getItem = previous;
            };
          } else if (kind === 'notes') restore = api.failingNotes();
          const result = await api.attemptWithSignal(signal);
          return result;
        } finally {
          restore();
        }
      },
      async attemptWithSignal(signal?: AbortSignal) {
        try {
          const result = await exportBackupBytes(signal);
          return { ok: true, bytes: result.length, phase: backupAdmission.getPhase() };
        } catch (error) {
          return { ok: false, error: String(error), phase: backupAdmission.getPhase() };
        }
      },
      async cancelDuringExport() {
        const controller = new AbortController();
        const pending = api.attemptWithSignal(controller.signal);
        const timer = setTimeout(() => controller.abort(), 1);
        try {
          return await pending;
        } finally {
          clearTimeout(timer);
        }
      },
      getMaxBytes: () => BACKUP_MAX_BYTES,
      async rawSettings() {
        return Storage.getItem(designKey);
      },
    };
    const registry = window as unknown as { __phase6b3?: typeof api };
    registry.__phase6b3 = api;
    return () => {
      delete registry.__phase6b3;
    };
  }, []);
  return <Index initialScreen="notes" />;
}
