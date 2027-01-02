import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'

// O banco começa como o de quem já tinha agendamentos de um celular só, sem perfis por horário.
const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-migracao-'))
vi.stubEnv('UGC_DATA_DIR', dir)
const old = new DatabaseSync(path.join(dir, 'ugc.db'))
old.exec(`
  PRAGMA user_version = 5;
  CREATE TABLE personas (id INTEGER PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL);
  CREATE TABLE devices (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, system TEXT NOT NULL, serial TEXT UNIQUE);
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'tiktok', handle TEXT NOT NULL, nickname TEXT, bio TEXT, avatar_file TEXT, followers INTEGER,
    likes INTEGER, video_count INTEGER, last_attempt_at INTEGER, last_synced_at INTEGER, last_error TEXT, marked_warm_at INTEGER,
    device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL, UNIQUE (platform, handle)
  );
  CREATE TABLE schedules (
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
  );
  INSERT INTO personas VALUES (1, 'Clara', '', 'active', 1);
  INSERT INTO devices VALUES (1, 'iPhone 16', 'ios', NULL), (2, 'iPhone 11', 'ios', 'SERIE-FICTICIA');
  INSERT INTO accounts (id, persona_id, handle, device_id) VALUES (1, 1, 'clara.dicas', 1), (2, 1, 'nina.organiza', 1), (3, 1, 'ana.fit', 2);
  INSERT INTO schedules VALUES (4, 1, '1,2,3', '09:00,15:00', 'codex', 10, 15, 'wait', 1, 0, 1, 777, 500);
  INSERT INTO schedules VALUES (9, 2, '6,0', '11:00', 'claude', 20, NULL, 'skip', 0, 1, 0, NULL, 600);
  INSERT INTO schedule_accounts VALUES (4, 2, 0), (4, 1, 1), (9, 3, 0);
  INSERT INTO schedule_runs (schedule_id, due_at, status, total, done, detail) VALUES (4, 100, 'done', 2, 2, ''), (9, 200, 'missed', 0, 0, 'O Mac estava dormindo.');
`)
old.close()
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')

afterAll(() => {
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('agendamentos de antes dos vários celulares', () => {
  it('continuam como estavam, cada um com o celular que tinha e sem perfis por horário', () => {
    expect(getDb().prepare('PRAGMA user_version').get()).toEqual({ user_version: 7 })
    expect(store.listSchedules()).toEqual([
      {
        id: 4, deviceIds: [1], days: [1, 2, 3], times: ['09:00', '15:00'], accountIds: [2, 1], timeAccounts: {}, agent: 'codex', minutes: 10,
        maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: false, enabled: true, skipAt: 777, checkedAt: 500,
      },
      {
        id: 9, deviceIds: [2], days: [6, 0], times: ['11:00'], accountIds: [3], timeAccounts: {}, agent: 'claude', minutes: 20,
        maxMinutes: null, late: 'skip', notify: false, stopWhenWarm: true, enabled: false, skipAt: null, checkedAt: 600,
      },
    ])
    expect(getDb().prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('mantêm as execuções já registradas e seguem ligados a elas', () => {
    expect(store.listScheduleRuns(0)).toMatchObject([
      { scheduleId: 4, dueAt: 100, status: 'done', total: 2, done: 2 }, { scheduleId: 9, dueAt: 200, status: 'missed', detail: 'O Mac estava dormindo.' },
    ])
    store.deleteSchedule(4)
    expect(store.listScheduleRuns(0)).toMatchObject([{ scheduleId: 9 }])
  })

  it('o próximo agendamento não reaproveita o número de um antigo', () => {
    const id = store.insertSchedule({
      deviceIds: [1, 2], days: [1], times: ['09:00'], accountIds: [1, 3], timeAccounts: { '09:00': [3] }, agent: 'codex',
      minutes: 10, maxMinutes: null, late: 'wait', notify: true, stopWhenWarm: false,
    })
    expect(id).toBeGreaterThan(9)
    store.deleteDevice(2)
    expect(store.listSchedules().map((schedule) => [schedule.id, schedule.deviceIds])).toEqual([[id, [1]]])
  })
})
