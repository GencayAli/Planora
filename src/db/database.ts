import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';
import { MIGRATIONS } from './migrations';

const DB_NAME = 'planora.db';

export type Db = SQLite.SQLiteDatabase;

let opening: Promise<Db> | null = null;

/** Tek bağlantı sahibi: bütün okuma/yazma bu bağlantıdan geçer (web'de kilit sorunlarını önler). */
export function getDb(): Promise<Db> {
  if (!opening) {
    opening = open().catch((e) => {
      opening = null;
      throw e;
    });
  }
  return opening;
}

async function open(): Promise<Db> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  await migrate(db);
  return db;
}

async function migrate(db: Db): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= MIGRATIONS.length) return;

  // Mevcut veri varsa, şema değişmeden önce otomatik yedek al (SEC-02, DATA-08).
  if (current > 0) {
    await backupBeforeMigration(db, current);
  }

  for (let v = current; v < MIGRATIONS.length; v++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[v]!);
      await db.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

async function backupBeforeMigration(db: Db, fromVersion: number): Promise<void> {
  // Native: SQLite backup API ile ayrı bir yedek dosyası. Web'de desteklenmez;
  // orada kullanıcıya dışa aktarma sunulmalıdır (bkz. README, "Açık konular").
  if (Platform.OS === 'web') return;
  try {
    const backup = await SQLite.openDatabaseAsync(`planora-backup-v${fromVersion}.db`);
    await SQLite.backupDatabaseAsync({ sourceDatabase: db, destDatabase: backup });
    await backup.closeAsync();
  } catch (e) {
    // Yedek alınamazsa migration'a devam etme: veriyi riske atma.
    throw new Error(`Migration backup failed: ${String(e)}`);
  }
}
