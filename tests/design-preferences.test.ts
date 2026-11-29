import { createDesignPreferences } from '../src/features/settings/application/design-preferences';
import type { DesignPreferenceRepository } from '../src/features/settings/application/design-preferences';

describe('design preferences', () => {
  let stored: unknown = null;
  const repository: DesignPreferenceRepository = {
    read: async () => stored,
    write: async (design) => {
      stored = design;
    },
  };

  beforeEach(() => {
    stored = null;
  });

  it('uses a safe default for missing or unrecognized values', async () => {
    const preferences = createDesignPreferences(repository);
    expect(await preferences.load()).toBe('modern-minimal');
    stored = 'old-design';
    expect(await preferences.load()).toBe('modern-minimal');
  });

  it('persists and reloads the selected design through the contract', async () => {
    const preferences = createDesignPreferences(repository);
    await preferences.select('digital-workspace');
    expect(await preferences.load()).toBe('digital-workspace');
  });

  it('propagates persistence errors', async () => {
    const failing = createDesignPreferences({
      read: async () => {
        throw new Error('read failed');
      },
      write: async () => {
        throw new Error('write failed');
      },
    });
    await expect(failing.load()).rejects.toThrow('read failed');
    await expect(failing.select('elegant-planner')).rejects.toThrow('write failed');
  });
});
