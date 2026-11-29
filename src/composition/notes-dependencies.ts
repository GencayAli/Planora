import * as Crypto from 'expo-crypto';

import { SqliteNotesRepository } from '../features/notes/infrastructure/sqlite-notes-repository';

export const notesDependencies = {
  repository: new SqliteNotesRepository(),
  ids: { newId: () => Crypto.randomUUID().toLowerCase() },
  clock: { nowUtcMs: () => Date.now() },
};
