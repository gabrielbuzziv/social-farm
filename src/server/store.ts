import { getDb, inTransaction } from '@/server/db'
import { nowInSeconds } from '@/lib/dates'
import type { Device } from '@/lib/device'
import type { Platform } from '@/lib/platform'
import type { Schedule, ScheduleRun, ScheduleSettings } from '@/lib/schedule'
import type { TikTokProfile, TikTokVideo } from '@/server/tiktok'
import type {
  Account, FollowerSnapshot, Persona, PersonaStatus, Photo, Video, WarmupEntry, WarmupRule, WarmupSession,
} from '@/lib/types'

const ACCOUNT_COLUMNS = `
  id, persona_id AS personaId, platform, handle, nickname, bio, avatar_file AS avatarFile, followers, likes,
  video_count AS videoCount, last_attempt_at AS lastAttemptAt, last_synced_at AS lastSyncedAt, last_error AS lastError,
  marked_warm_at AS markedWarmAt, device_id AS deviceId
`

const VIDEO_QUERY = `
  SELECT v.id, v.account_id AS accountId, a.handle, v.description, v.posted_at AS postedAt, v.duration,
    v.cover_file AS coverFile, v.views, v.likes, v.comments, v.shares, v.saves
  FROM videos v JOIN accounts a ON a.id = v.account_id
`

const all = <Row>(sql: string, ...params: (string | number)[]): Row[] =>
  getDb().prepare(sql).all(...params) as Row[]

const one = <Row>(sql: string, ...params: (string | number)[]): Row | null => all<Row>(sql, ...params)[0] ?? null

interface PhotoRow extends Omit<Photo, 'isMain'> {
  isMain: number
}

const toPhoto = (row: PhotoRow): Photo => ({ ...row, isMain: row.isMain === 1 })

export const listPersonas = (): Persona[] =>
  all<Persona>('SELECT id, name, about, status FROM personas ORDER BY status, name COLLATE NOCASE')

export const getPersona = (id: number): Persona | null =>
  one<Persona>('SELECT id, name, about, status FROM personas WHERE id = ?', id)

export const listPhotos = (): Photo[] =>
  all<PhotoRow>('SELECT id, persona_id AS personaId, file, is_main AS isMain FROM photos ORDER BY is_main DESC, id').map(toPhoto)

export const listAccounts = (): Account[] => all<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts ORDER BY id`)

export const getAccount = (id: number): Account | null =>
  one<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id = ?`, id)

export const findAccountOwner = (handle: string, platform: Platform = 'tiktok'): string | null =>
  one<{ name: string }>(
    'SELECT p.name FROM accounts a JOIN personas p ON p.id = a.persona_id WHERE a.handle = ? AND a.platform = ?',
    handle, platform,
  )?.name ?? null

export const listDevices = (): Device[] => all<Device>('SELECT id, name, system, serial FROM devices ORDER BY id')

export const getDevice = (id: number): Device | null =>
  one<Device>('SELECT id, name, system, serial FROM devices WHERE id = ?', id)

const onlyDeviceId = (): number | null => {
  const [device, ...others] = listDevices()
  return device && others.length === 0 ? device.id : null
}

export const insertDevice = ({ name, system, serial }: Omit<Device, 'id'>): number =>
  Number(getDb().prepare('INSERT INTO devices (name, system, serial) VALUES (?, ?, ?)').run(name, system, serial).lastInsertRowid)

export const renameDevice = (id: number, name: string): void => {
  getDb().prepare('UPDATE devices SET name = ? WHERE id = ?').run(name, id)
}

export const setDeviceSerial = (id: number, serial: string): void => {
  getDb().prepare('UPDATE devices SET serial = ? WHERE id = ?').run(serial, id)
}

/** As contas ficam sem aparelho. O histórico delas não muda. */
export const deleteDevice = (id: number): void => {
  getDb().prepare('DELETE FROM devices WHERE id = ?').run(id)
}

export const setAccountDevice = (accountId: number, deviceId: number | null): void => {
  getDb().prepare('UPDATE accounts SET device_id = ? WHERE id = ?').run(deviceId, accountId)
}

/** Deixa no aparelho só as contas da lista. Uma conta que estava em outro aparelho muda para este. */
export const setDeviceAccounts = (deviceId: number, accountIds: number[]): void => {
  getDb().prepare('UPDATE accounts SET device_id = NULL WHERE device_id = ?').run(deviceId)
  for (const accountId of accountIds) setAccountDevice(accountId, deviceId)
}

export const listVideos = (): Video[] => all<Video>(`${VIDEO_QUERY} ORDER BY v.posted_at DESC`)

export const countVideos = (accountId: number): number =>
  one<{ total: number }>('SELECT COUNT(*) AS total FROM videos WHERE account_id = ?', accountId)?.total ?? 0

export const listFollowerSnapshots = (): FollowerSnapshot[] =>
  all<FollowerSnapshot>('SELECT account_id AS accountId, day, followers FROM account_snapshots ORDER BY day')

export const insertPersona = (name: string, about: string): number =>
  Number(
    getDb()
      .prepare('INSERT INTO personas (name, about, created_at) VALUES (?, ?, ?)')
      .run(name, about, nowInSeconds()).lastInsertRowid,
  )

export const updatePersona = (id: number, name: string, about: string, status: PersonaStatus): void => {
  getDb().prepare('UPDATE personas SET name = ?, about = ?, status = ? WHERE id = ?').run(name, about, status, id)
}

const listAccountMedia = (accountId: number): string[] =>
  all<{ file: string }>(
    `SELECT cover_file AS file FROM videos WHERE account_id = ? AND cover_file IS NOT NULL
     UNION SELECT avatar_file FROM accounts WHERE id = ? AND avatar_file IS NOT NULL`,
    accountId,
    accountId,
  ).map(({ file }) => file)

/** Devolve os arquivos que ficaram sem dono, para quem chamou apagar do disco. */
export const deletePersona = (id: number): string[] => {
  const accounts = listAccounts().filter(({ personaId }) => personaId === id)
  const photos = listPhotos().filter(({ personaId }) => personaId === id)
  const files = [...photos.map(({ file }) => file), ...accounts.flatMap((account) => listAccountMedia(account.id))]
  getDb().prepare('DELETE FROM personas WHERE id = ?').run(id)
  return files
}

/** Sem aparelho informado, a conta fica no único cadastrado. Com mais de um, espera a escolha. */
export const insertAccount = (
  personaId: number, handle: string, platform: Platform = 'tiktok', deviceId: number | null = onlyDeviceId(),
): number =>
  Number(
    getDb().prepare('INSERT INTO accounts (persona_id, handle, platform, device_id) VALUES (?, ?, ?, ?)')
      .run(personaId, handle, platform, deviceId).lastInsertRowid,
  )

export const deleteAccount = (id: number): string[] => {
  const files = listAccountMedia(id)
  getDb().prepare('DELETE FROM accounts WHERE id = ?').run(id)
  return files
}

export const insertPhoto = (personaId: number, file: string): void => {
  getDb()
    .prepare(
      `INSERT INTO photos (persona_id, file, is_main)
       VALUES (?, ?, NOT EXISTS (SELECT 1 FROM photos WHERE persona_id = ? AND is_main = 1))`,
    )
    .run(personaId, file, personaId)
}

export const setMainPhoto = (photo: Photo): void => {
  getDb().prepare('UPDATE photos SET is_main = (id = ?) WHERE persona_id = ?').run(photo.id, photo.personaId)
}

export const deletePhoto = (photo: Photo): void => {
  inTransaction(() => {
    const db = getDb()
    db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id)
    if (photo.isMain) {
      db.prepare(
        'UPDATE photos SET is_main = 1 WHERE id = (SELECT MIN(id) FROM photos WHERE persona_id = ?)',
      ).run(photo.personaId)
    }
  })
}

export const findAccountByHandle = (handle: string, platform: Platform = 'tiktok'): Account | null =>
  one<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE handle = ? AND platform = ?`, handle, platform)

export const setMarkedWarm = (accountId: number, markedAt: number | null): void => {
  getDb().prepare('UPDATE accounts SET marked_warm_at = ? WHERE id = ?').run(markedAt, accountId)
}

export const listWarmupSessions = (): WarmupSession[] =>
  all<WarmupSession>(
    `SELECT id, account_id AS accountId, started_at AS startedAt, minutes, videos_watched AS videosWatched,
       videos_partial AS videosPartial, likes,
       comments, follows, saves, searches, notes, warning
     FROM warmup_sessions ORDER BY started_at DESC`,
  )

const warmupValues = (entry: WarmupEntry): (string | number)[] => [
  entry.startedAt, entry.minutes, entry.videosWatched, entry.videosPartial, entry.likes, entry.comments, entry.follows, entry.saves,
  entry.searches, entry.notes, entry.warning,
]

/** Devolve false quando a conta já tem um aquecimento nesse mesmo horário. */
export const insertWarmup = (accountId: number, entry: WarmupEntry): boolean =>
  getDb()
    .prepare(
      `INSERT INTO warmup_sessions (started_at, minutes, videos_watched, videos_partial, likes, comments, follows, saves, searches, notes,
         warning, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, started_at) DO NOTHING`,
    )
    .run(...warmupValues(entry), accountId).changes > 0

/** Devolve false quando o horário novo já pertence a outro aquecimento da conta. */
export const updateWarmup = (id: number, entry: WarmupEntry): boolean =>
  getDb()
    .prepare(
      `UPDATE OR IGNORE warmup_sessions SET started_at = ?, minutes = ?, videos_watched = ?, videos_partial = ?, likes = ?, comments = ?,
         follows = ?, saves = ?, searches = ?, notes = ?, warning = ? WHERE id = ?`,
    )
    .run(...warmupValues(entry), id).changes > 0

export const deleteWarmup = (id: number): void => {
  getDb().prepare('DELETE FROM warmup_sessions WHERE id = ?').run(id)
}

export const getWarmupRule = (): WarmupRule => {
  const rule = one<WarmupRule>('SELECT days, minutes, pause_days AS pauseDays FROM warmup_rule WHERE id = 1')
  if (!rule) throw new Error('A regra de aquecimento não está no banco')
  return rule
}

export const updateWarmupRule = (rule: WarmupRule): void => {
  getDb().prepare('UPDATE warmup_rule SET days = ?, minutes = ?, pause_days = ? WHERE id = 1')
    .run(rule.days, rule.minutes, rule.pauseDays)
}

export const saveSyncFailure = (accountId: number, error: string): void => {
  getDb()
    .prepare('UPDATE accounts SET last_attempt_at = ?, last_error = ? WHERE id = ?')
    .run(nowInSeconds(), error, accountId)
}

export const saveProfile = (accountId: number, profile: TikTokProfile, avatarFile: string | null, day: string): void => {
  inTransaction(() => {
    const db = getDb()
    db.prepare(
      `UPDATE accounts SET nickname = ?, bio = ?, avatar_file = COALESCE(?, avatar_file), followers = ?, likes = ?,
         video_count = ? WHERE id = ?`,
    ).run(profile.nickname, profile.bio, avatarFile, profile.followers, profile.likes, profile.videoCount, accountId)
    db.prepare(
      `INSERT INTO account_snapshots (account_id, day, followers, likes, video_count) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (account_id, day) DO UPDATE SET followers = excluded.followers, likes = excluded.likes,
         video_count = excluded.video_count`,
    ).run(accountId, day, profile.followers, profile.likes, profile.videoCount)
  })
}

export const saveVideos = (
  accountId: number,
  videos: TikTokVideo[],
  covers: Map<string, string>,
  day: string,
): void => {
  inTransaction(() => {
    const db = getDb()
    const upsertVideo = db.prepare(
      `INSERT INTO videos (id, account_id, description, posted_at, duration, cover_file, views, likes, comments, shares, saves)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET account_id = excluded.account_id, description = excluded.description,
         cover_file = COALESCE(excluded.cover_file, cover_file), views = excluded.views, likes = excluded.likes,
         comments = excluded.comments, shares = excluded.shares, saves = excluded.saves`,
    )
    const upsertSnapshot = db.prepare(
      `INSERT INTO video_snapshots (video_id, day, views, likes, comments, shares, saves) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (video_id, day) DO UPDATE SET views = excluded.views, likes = excluded.likes,
         comments = excluded.comments, shares = excluded.shares, saves = excluded.saves`,
    )
    for (const video of videos) {
      const stats = [video.views, video.likes, video.comments, video.shares, video.saves] as const
      upsertVideo.run(
        video.id, accountId, video.description, video.postedAt, video.duration, covers.get(video.id) ?? null, ...stats,
      )
      upsertSnapshot.run(video.id, day, ...stats)
    }
    const now = nowInSeconds()
    db.prepare('UPDATE accounts SET last_attempt_at = ?, last_synced_at = ?, last_error = NULL WHERE id = ?')
      .run(now, now, accountId)
  })
}

export const listVideosWithCover = (accountId: number): Set<string> =>
  new Set(
    all<{ id: string }>('SELECT id FROM videos WHERE account_id = ? AND cover_file IS NOT NULL', accountId)
      .map(({ id }) => id),
  )

const SCHEDULE_QUERY = `
  SELECT id, days, times, agent, minutes, max_minutes AS maxMinutes, prompt, enabled, checked_at AS checkedAt,
    (SELECT json_group_array(account_id) FROM schedule_accounts WHERE schedule_id = schedules.id) AS ids
  FROM schedules
`

interface ScheduleRow extends Omit<Schedule, 'days' | 'times' | 'ids' | 'enabled'> {
  days: string
  times: string
  ids: string
  enabled: number
}

const toSchedule = ({ days, times, ids, enabled, ...row }: ScheduleRow): Schedule => ({
  ...row, days: JSON.parse(days), times: JSON.parse(times), ids: JSON.parse(ids), enabled: enabled === 1,
})

export const listSchedules = (): Schedule[] => all<ScheduleRow>(`${SCHEDULE_QUERY} ORDER BY id`).map(toSchedule)

export const getSchedule = (id: number): Schedule | null => {
  const row = one<ScheduleRow>(`${SCHEDULE_QUERY} WHERE id = ?`, id)
  return row && toSchedule(row)
}

/** O agendamento novo ou mudado vale daqui para a frente: nem os horários que passaram nem o que esperava começam depois. */
export const saveSchedule = (id: number | null, { ids, days, times, agent, minutes, maxMinutes, prompt }: ScheduleSettings): number =>
  inTransaction(() => {
    const db = getDb()
    const values = [JSON.stringify(days), JSON.stringify(times), agent, minutes, maxMinutes, prompt, nowInSeconds()]
    const scheduleId = id ?? Number(
      db.prepare('INSERT INTO schedules (days, times, agent, minutes, max_minutes, prompt, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(...values).lastInsertRowid,
    )
    if (id !== null) {
      db.prepare('UPDATE schedules SET days = ?, times = ?, agent = ?, minutes = ?, max_minutes = ?, prompt = ?, checked_at = ? WHERE id = ?')
        .run(...values, id)
      db.prepare("DELETE FROM schedule_runs WHERE schedule_id = ? AND status = 'waiting'").run(id)
      db.prepare('DELETE FROM schedule_accounts WHERE schedule_id = ?').run(id)
    }
    for (const accountId of ids) db.prepare('INSERT INTO schedule_accounts (schedule_id, account_id) VALUES (?, ?)').run(scheduleId, accountId)
    return scheduleId
  })

/** Ao religar, os horários que passaram com o agendamento pausado não contam. */
export const setScheduleEnabled = (id: number, enabled: boolean): void => {
  inTransaction(() => {
    getDb().prepare('UPDATE schedules SET enabled = ?, checked_at = ? WHERE id = ?').run(Number(enabled), nowInSeconds(), id)
    getDb().prepare("DELETE FROM schedule_runs WHERE schedule_id = ? AND status = 'waiting'").run(id)
  })
}

export const deleteSchedule = (id: number): void => {
  getDb().prepare('DELETE FROM schedules WHERE id = ?').run(id)
}

const RUN_QUERY = `
  SELECT id, schedule_id AS scheduleId, due_at AS dueAt, status, batch_id AS batchId, done, total, detail FROM schedule_runs
`

export const getScheduleRun = (id: number): ScheduleRun | null => one<ScheduleRun>(`${RUN_QUERY} WHERE id = ?`, id)

export const listWaitingRuns = (): ScheduleRun[] => all<ScheduleRun>(`${RUN_QUERY} WHERE status = 'waiting' ORDER BY due_at, id`)

/** As que ainda rodam e a da fila mais recente, que pode ter sido retomada. */
export const listRunsOfBatches = (latestBatchId: string): ScheduleRun[] =>
  all<ScheduleRun>(`${RUN_QUERY} WHERE batch_id IS NOT NULL AND (status = 'running' OR batch_id = ?) ORDER BY id`, latestBatchId)

/** O horário mais recente de cada agendamento. */
export const listLatestRuns = (): ScheduleRun[] =>
  all<ScheduleRun>(`${RUN_QUERY} WHERE id IN (SELECT MAX(id) FROM schedule_runs GROUP BY schedule_id) ORDER BY due_at DESC, id DESC`)

/** Registra que um horário chegou. Se o anterior do mesmo agendamento ainda esperava, só o novo faz sentido. */
export const reachSchedule = (scheduleId: number, dueAt: number | null, checkedAt: number): void => {
  inTransaction(() => {
    const db = getDb()
    db.prepare('UPDATE schedules SET checked_at = ? WHERE id = ?').run(checkedAt, scheduleId)
    if (dueAt === null) return
    db.prepare("UPDATE schedule_runs SET status = 'missed', detail = 'O horário seguinte chegou antes.' WHERE schedule_id = ? AND status = 'waiting'")
      .run(scheduleId)
    db.prepare('INSERT INTO schedule_runs (schedule_id, due_at) VALUES (?, ?) ON CONFLICT DO NOTHING').run(scheduleId, dueAt)
  })
}

export type RunUpdate = Pick<ScheduleRun, 'status' | 'detail'> & Partial<Pick<ScheduleRun, 'batchId' | 'done' | 'total'>>

export const updateScheduleRun = (id: number, { status, detail, batchId = null, done = 0, total = 0 }: RunUpdate): void => {
  getDb().prepare('UPDATE schedule_runs SET status = ?, detail = ?, batch_id = ?, done = ?, total = ? WHERE id = ?')
    .run(status, detail, batchId, done, total, id)
}

export const dismissScheduleRun = (id: number): void => {
  getDb().prepare('UPDATE schedule_runs SET dismissed = 1 WHERE id = ?').run(id)
}

/** O último horário perdido ou com falha desde `since`, se o agendamento não rodou bem depois e ninguém dispensou o aviso. */
export const latestScheduleAlert = (since: number): ScheduleRun | null =>
  one<ScheduleRun>(
    `${RUN_QUERY} WHERE id IN (SELECT MAX(id) FROM schedule_runs WHERE status <> 'waiting' GROUP BY schedule_id)
       AND status IN ('missed', 'failed') AND dismissed = 0 AND due_at >= ? ORDER BY due_at DESC, id DESC LIMIT 1`,
    since,
  )
