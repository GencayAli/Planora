import { DEFAULT_DESIGN, type DesignId, isDesignId } from '../domain/design';

export interface DesignPreferenceRepository {
  read(): Promise<unknown>;
  write(design: DesignId): Promise<void>;
}

export function createDesignPreferences(repository: DesignPreferenceRepository) {
  return {
    async load(): Promise<DesignId> {
      const stored = await repository.read();
      return isDesignId(stored) ? stored : DEFAULT_DESIGN;
    },
    async select(design: DesignId): Promise<void> {
      await repository.write(design);
    },
  };
}
