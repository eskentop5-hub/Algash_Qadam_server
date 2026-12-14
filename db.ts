import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Встроенный SQLite из Node.js (нужен Node 22.13+): ничего не компилируется, Visual Studio не нужна.
export type DB = DatabaseSync;

// Все таблицы. Персональных данных нет: только случайные коды, класс-диапазон и выбранные интересы.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  grade INTEGER NOT NULL,
  interests TEXT NOT NULL,
  goal TEXT NOT NULL,
  when_pref TEXT NOT NULL,
  lang TEXT NOT NULL,
  cohort TEXT NOT NULL DEFAULT 'public'
);
CREATE TABLE IF NOT EXISTS requests (
  code TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  slot_id TEXT,
  status TEXT NOT NULL,
  org_message TEXT,
  proposed_slot_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  confirmed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_requests_org ON requests(org_id, status);
CREATE INDEX IF NOT EXISTS idx_requests_session ON requests(session_id);
CREATE TABLE IF NOT EXISTS flags (
  opportunity_id TEXT PRIMARY KEY,
  outdated INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  opportunity_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  last_at TEXT NOT NULL,
  handled_at TEXT,
  PRIMARY KEY (opportunity_id, reason)
);
-- Обращения школьника к любой организации с карты и ответ организации по ссылке. Без имени, телефона, школы и села:
-- только название организации из открытых данных, область, направление, класс (необязательно) и сам ответ.
CREATE TABLE IF NOT EXISTS inquiries (
  code TEXT PRIMARY KEY,
  reply_hash TEXT NOT NULL UNIQUE,
  org_name TEXT NOT NULL,
  org_ref TEXT NOT NULL,
  region TEXT NOT NULL,
  direction TEXT NOT NULL,
  grade INTEGER,
  lang TEXT NOT NULL,
  cohort TEXT NOT NULL DEFAULT 'public',
  created_at TEXT NOT NULL,
  reply_kind TEXT,
  reply_date TEXT,
  reply_time TEXT,
  reply_text TEXT,
  replied_at TEXT,
  first_replied_at TEXT
);
CREATE TABLE IF NOT EXISTS gap_signals (
  week TEXT NOT NULL,
  interest TEXT NOT NULL,
  stage TEXT NOT NULL,
  scope TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week, interest, stage, scope)
);
`;

export function openDb(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  // Миграция: раньше отчёты хранили id сессии. Теперь только счётчик по паре «возможность, причина».
  const old = db.prepare(`SELECT 1 FROM pragma_table_info('reports') WHERE name = 'session_id'`).get();
  if (old) db.exec('DROP TABLE reports');
  db.exec(SCHEMA);
  return db;
}
