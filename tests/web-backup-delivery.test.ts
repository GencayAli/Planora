import { webcrypto } from 'node:crypto';

import {
  createBackupDownloadFilename,
  requestWebBackupDownload,
} from '../src/storage/web-backup-file';

describe('Web backup delivery request', () => {
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown) => {
    if (!originals.has(name))
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  };

  beforeEach(() => {
    setGlobal('crypto', webcrypto);
  });

  afterEach(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    originals.clear();
    jest.useRealTimers();
  });

  it('uses independent cryptographic identifiers even within one millisecond', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:34:56.789Z'));
    const names = Array.from({ length: 64 }, () => createBackupDownloadFilename());
    expect(new Set(names).size).toBe(names.length);
    for (const name of names)
      expect(name).toMatch(
        /^Planora_Backup_20261201T123456789Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/,
      );
  });

  it('uses secure random bytes when UUID is unavailable and fails closed without crypto', () => {
    setGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => webcrypto.getRandomValues(bytes),
    });
    const name = createBackupDownloadFilename();
    expect(name).toMatch(/^Planora_Backup_\d{8}T\d{9}Z_[0-9a-f]{32}\.json$/);
    setGlobal('crypto', undefined);
    expect(() => createBackupDownloadFilename()).toThrow('Secure backup filename');
  });

  it('requests distinct names for identical bytes without claiming persistence', () => {
    jest.useFakeTimers();
    const clicks: string[] = [];
    const removed = jest.fn();
    const revoked = jest.fn();
    const bytes = new Uint8Array([1, 2, 3]);
    setGlobal('window', { setTimeout });
    setGlobal('document', {
      body: { appendChild: jest.fn() },
      createElement: () => ({
        download: '',
        href: '',
        hidden: false,
        click() {
          clicks.push(this.download);
        },
        remove: removed,
      }),
    });
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:synthetic');
    URL.revokeObjectURL = revoked;
    try {
      const first = requestWebBackupDownload(bytes);
      const second = requestWebBackupDownload(bytes);
      expect(first.status).toBe('download-requested');
      expect(second.status).toBe('download-requested');
      expect(first.filename).not.toBe(second.filename);
      expect(clicks).toEqual([first.filename, second.filename]);
      expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
      expect(removed).toHaveBeenCalledTimes(2);
      expect(revoked).not.toHaveBeenCalled();
      jest.advanceTimersByTime(60_000);
      expect(revoked).toHaveBeenCalledTimes(2);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('revokes the URL immediately when the browser request throws', () => {
    const revoked = jest.fn();
    const removed = jest.fn();
    setGlobal('window', { setTimeout });
    setGlobal('document', {
      body: { appendChild: jest.fn() },
      createElement: () => ({
        click: () => {
          throw new Error('download request failed');
        },
        remove: removed,
      }),
    });
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:synthetic');
    URL.revokeObjectURL = revoked;
    try {
      expect(() => requestWebBackupDownload(new Uint8Array([1]))).toThrow(
        'download request failed',
      );
      expect(removed).toHaveBeenCalledTimes(1);
      expect(revoked).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });
});
