/**
 * Sürümlü migration listesi. Her giriş bir kez, sırayla ve tek transaction içinde çalışır.
 * Mevcut girişleri ASLA değiştirme; yeni değişiklik için listenin sonuna yeni giriş ekle.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);

  CREATE TABLE events (
    id TEXT PRIMARY KEY NOT NULL,
    profile TEXT NOT NULL CHECK (profile IN ('work','personal')),
    title TEXT NOT NULL,
    day TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    start_min INTEGER,
    end_min INTEGER,
    description TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    reminder_min INTEGER,
    category TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    page_id TEXT,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE INDEX idx_events_day ON events(day);

  CREATE TABLE tasks (
    id TEXT PRIMARY KEY NOT NULL,
    profile TEXT NOT NULL CHECK (profile IN ('work','personal')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    due_day TEXT,
    priority INTEGER NOT NULL DEFAULT 0,
    done_at INTEGER,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
  );

  CREATE TABLE notebooks (
    id TEXT PRIMARY KEY NOT NULL,
    profile TEXT NOT NULL CHECK (profile IN ('work','personal')),
    name TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
  );

  CREATE TABLE sections (
    id TEXT PRIMARY KEY NOT NULL,
    notebook_id TEXT NOT NULL REFERENCES notebooks(id),
    name TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
  );

  CREATE TABLE pages (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL REFERENCES sections(id),
    title TEXT NOT NULL DEFAULT '',
    template TEXT NOT NULL DEFAULT 'blank',
    body TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    opened_at INTEGER,
    deleted_at INTEGER
  );

  -- El yazısı metinden ayrı tutulur: büyük notlar yavaşlamasın.
  CREATE TABLE page_strokes (
    page_id TEXT PRIMARY KEY NOT NULL REFERENCES pages(id),
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
];
