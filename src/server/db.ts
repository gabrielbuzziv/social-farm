import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dataDir, ensureDataDirs } from '@/server/paths'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS personas (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    about TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY,
    persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    file TEXT NOT NULL,
    is_main INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY,
    persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    handle TEXT NOT NULL UNIQUE,
    nickname TEXT,
    bio TEXT,
    avatar_file TEXT,
    followers INTEGER,
    likes INTEGER,
    video_count INTEGER,
    last_attempt_at INTEGER,
    last_synced_at INTEGER,
    last_error TEXT
  );
  CREATE TABLE IF NOT EXISTS account_snapshots (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    followers INTEGER NOT NULL,
    likes INTEGER NOT NULL,
    video_count INTEGER NOT NULL,
    PRIMARY KEY (account_id, day)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    posted_at INTEGER NOT NULL,
    duration INTEGER,
    cover_file TEXT,
    views INTEGER NOT NULL,
    likes INTEGER NOT NULL,
    comments INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    saves INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS videos_by_account ON videos (account_id, posted_at DESC);
  CREATE TABLE IF NOT EXISTS video_snapshots (
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    views INTEGER NOT NULL,
    likes INTEGER NOT NULL,
    comments INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    saves INTEGER NOT NULL,
    PRIMARY KEY (video_id, day)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS warmup_sessions (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    minutes INTEGER NOT NULL,
    videos_watched INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    follows INTEGER NOT NULL DEFAULT 0,
    saves INTEGER NOT NULL DEFAULT 0,
    searches TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    warning TEXT NOT NULL DEFAULT '',
    UNIQUE (account_id, started_at)
  );
  CREATE TABLE IF NOT EXISTS warmup_rule (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    days INTEGER NOT NULL,
    minutes INTEGER NOT NULL,
    pause_days INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO warmup_rule (id, days, minutes, pause_days) VALUES (1, 7, 100, 7);
`

// Alterações em tabelas que já existem. A posição na lista é a versão do banco: só acrescente no fim.
const MIGRATIONS = [
  'ALTER TABLE accounts ADD COLUMN marked_warm_at INTEGER',
  'ALTER TABLE warmup_sessions ADD COLUMN videos_partial INTEGER NOT NULL DEFAULT 0',
  // A restrição UNIQUE antiga valia para o @ sozinho. Mantenha os IDs de vídeos, medições e sessões.
  `CREATE TABLE accounts_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'tiktok' CHECK (platform IN ('tiktok', 'instagram')),
    handle TEXT NOT NULL,
    nickname TEXT,
    bio TEXT,
    avatar_file TEXT,
    followers INTEGER,
    likes INTEGER,
    video_count INTEGER,
    last_attempt_at INTEGER,
    last_synced_at INTEGER,
    last_error TEXT,
    marked_warm_at INTEGER,
    UNIQUE (platform, handle)
  );
  INSERT INTO accounts_new (id, persona_id, handle, nickname, bio, avatar_file, followers, likes,
    video_count, last_attempt_at, last_synced_at, last_error, marked_warm_at)
  SELECT id, persona_id, handle, nickname, bio, avatar_file, followers, likes,
    video_count, last_attempt_at, last_synced_at, last_error, marked_warm_at FROM accounts;
  DROP TABLE accounts;
  ALTER TABLE accounts_new RENAME TO accounts`,
  // Sem número de série, vale o iPhone padrão do `iph`: quem já usava o painel continua sem configurar nada.
  `CREATE TABLE devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    system TEXT NOT NULL CHECK (system IN ('ios', 'android')),
    serial TEXT UNIQUE
  );
  INSERT INTO devices (name, system) VALUES ('iPhone', 'ios');
  ALTER TABLE accounts ADD COLUMN device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL;
  UPDATE accounts SET device_id = (SELECT id FROM devices)`,
  // Os horários e as execuções ficam em segundos, e os dias da semana seguem Date.getDay.
  `CREATE TABLE schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    days TEXT NOT NULL,
    times TEXT NOT NULL,
    agent TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    max_minutes INTEGER,
    late TEXT NOT NULL CHECK (late IN ('wait', 'always', 'skip')),
    notify INTEGER NOT NULL,
    stop_when_warm INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    skip_at INTEGER,
    checked_at INTEGER NOT NULL
  );
  CREATE TABLE schedule_accounts (
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (schedule_id, account_id)
  ) WITHOUT ROWID;
  CREATE TABLE schedule_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    due_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('waiting', 'running', 'done', 'partial', 'failed', 'missed', 'skipped')),
    batch_id TEXT,
    total INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '',
    jobs TEXT NOT NULL DEFAULT '[]',
    dismissed INTEGER NOT NULL DEFAULT 0,
    UNIQUE (schedule_id, due_at)
  )`,
  // Perfis escolhidos por horário, em JSON: { "09:00": [1, 2] }. Horário ausente roda todos os perfis do agendamento.
  "ALTER TABLE schedules ADD COLUMN time_accounts TEXT NOT NULL DEFAULT '{}'",
  // O agendamento passa a ter um ou mais celulares, e o que perde o último é excluído em deleteDevice.
  `CREATE TABLE schedule_devices (
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (schedule_id, device_id)
  ) WITHOUT ROWID;
  INSERT INTO schedule_devices SELECT id, device_id, 0 FROM schedules;
  CREATE TABLE schedules_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    days TEXT NOT NULL,
    times TEXT NOT NULL,
    agent TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    max_minutes INTEGER,
    late TEXT NOT NULL CHECK (late IN ('wait', 'always', 'skip')),
    notify INTEGER NOT NULL,
    stop_when_warm INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    skip_at INTEGER,
    checked_at INTEGER NOT NULL,
    time_accounts TEXT NOT NULL DEFAULT '{}'
  );
  INSERT INTO schedules_new
    SELECT id, days, times, agent, minutes, max_minutes, late, notify, stop_when_warm, enabled, skip_at, checked_at, time_accounts FROM schedules;
  DROP TABLE schedules;
  ALTER TABLE schedules_new RENAME TO schedules`,
]

const migrate = (database: DatabaseSync): void => {
  const schemaVersion = (): number => Number(database.prepare('PRAGMA user_version').get()?.user_version)
  if (schemaVersion() >= MIGRATIONS.length) return
  // Evita que DROP TABLE apague os registros dependentes por ON DELETE CASCADE.
  database.exec('PRAGMA foreign_keys = OFF')
  try {
    database.exec('BEGIN IMMEDIATE')
    const version = schemaVersion()
    for (const [index, sql] of MIGRATIONS.entries()) {
      if (index >= version) database.exec(`${sql}; PRAGMA user_version = ${index + 1}`)
    }
    if (version < MIGRATIONS.length && database.prepare('PRAGMA foreign_key_check').get())
      throw new Error('A migração encontrou registros sem vínculo.')
    database.exec('COMMIT')
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK')
    throw error
  } finally {
    database.exec('PRAGMA foreign_keys = ON')
  }
}

const openDatabase = (): DatabaseSync => {
  ensureDataDirs()
  const database = new DatabaseSync(path.join(dataDir, 'ugc.db'))
  database.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  database.exec(SCHEMA)
  migrate(database)
  return database
}

// Editar o servidor em desenvolvimento faz o Vite reavaliar este módulo; o global evita abrir várias conexões.
const globalStore = globalThis as typeof globalThis & { ugcDatabase?: DatabaseSync }
if (globalStore.ugcDatabase) migrate(globalStore.ugcDatabase)

export const getDb = (): DatabaseSync => {
  globalStore.ugcDatabase ??= openDatabase()
  return globalStore.ugcDatabase
}

export const inTransaction = <T>(work: () => T): T => {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
