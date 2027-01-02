import { nowInSeconds } from '@/lib/dates'
import type { Platform } from '@/lib/platform'
import { inTransaction } from '@/server/db'
import { pinDefaultIphone } from '@/server/devices'
import { removeMedia, savePhoto } from '@/server/media'
import { nextOccurrences, pruneTimeAccounts } from '@/lib/schedule'
import { runScheduleNow } from '@/server/scheduler'
import { type Result, failure, success } from '@/lib/result'
import {
  deleteAccount, deleteDevice, deletePersona, deletePhoto, deleteSchedule, deleteWarmup, dismissScheduleAlerts, findAccountOwner,
  getAccount, getDevice, getPersona, getSchedule, insertAccount, insertDevice, insertPersona, insertPhoto, insertSchedule,
  insertWarmup, listDevices, listPhotos, renameDevice, setAccountDevice, setDeviceAccounts, setMainPhoto, setMarkedWarm,
  setScheduleEnabled, setScheduleSkip, updatePersona, updateSchedule, updateWarmup, updateWarmupRule,
} from '@/server/store'
import { type UpdateStatus, checkUpdate, startUpdate } from '@/server/update'
import { validate } from '@/server/validate'
import { type NewAccountInput, newAccountSchema } from '@/schemas/account'
import { type EditDeviceInput, type NewDeviceInput, editDeviceSchema, newDeviceSchema } from '@/schemas/device'
import { idSchema } from '@/schemas/id'
import {
  type EditPersonaInput, type NewPersonaInput, type NewPhotosInput, editPersonaSchema, newPersonaSchema, newPhotosSchema,
} from '@/schemas/persona'
import { type ScheduleInput, scheduleSchema } from '@/schemas/schedule'
import { type SaveWarmupInput, type WarmupRuleInput, saveWarmupSchema, warmupRuleSchema } from '@/schemas/warmup'

const PERSONA_GONE = 'Essa persona não existe mais.'
const PHOTO_GONE = 'Essa foto não existe mais.'
const DEVICE_GONE = 'Esse aparelho não existe mais.'
const SCHEDULE_GONE = 'Esse agendamento não existe mais.'

/** Salva todas as fotos ou nenhuma. */
const savePhotos = async (photos: File[]): Promise<Result<string[]>> => {
  const results = await Promise.all(photos.map(savePhoto))
  const files = results.flatMap((result) => (result.ok ? [result.value] : []))
  const failed = results.find((result) => !result.ok)
  if (!failed) return success(files)
  await removeMedia(files)
  return failure(failed.error, 'photos')
}

/** Cada combinação de rede e @ pertence a uma persona só. */
const checkHandleIsFree = (handle: string, platform: Platform, field = 'handle'): Result<string> => {
  const owner = findAccountOwner(handle, platform)
  return owner ? failure(`@${handle} já está ligada a ${owner}.`, field) : success(handle)
}

export const createPersonaAction = async (input: NewPersonaInput): Promise<Result<number>> => {
  const fields = validate(newPersonaSchema, input)
  if (!fields.ok) return fields
  const { name, about, handle, instagramHandle } = fields.value
  if (handle) {
    const free = checkHandleIsFree(handle, 'tiktok')
    if (!free.ok) return free
  }
  if (instagramHandle) {
    const free = checkHandleIsFree(instagramHandle, 'instagram', 'instagramHandle')
    if (!free.ok) return free
  }

  const photos = await savePhotos(fields.value.photos)
  if (!photos.ok) return photos

  try {
    const personaId = inTransaction(() => {
      const id = insertPersona(name, about)
      for (const file of photos.value) insertPhoto(id, file)
      if (handle) insertAccount(id, handle, 'tiktok')
      if (instagramHandle) insertAccount(id, instagramHandle, 'instagram')
      return id
    })
    return success(personaId)
  } catch (error) {
    await removeMedia(photos.value)
    throw error
  }
}

export const updatePersonaAction = async (input: EditPersonaInput): Promise<Result<null>> => {
  const fields = validate(editPersonaSchema, input)
  if (!fields.ok) return fields
  const { id, name, about, status } = fields.value
  if (!getPersona(id)) return failure(PERSONA_GONE)
  updatePersona(id, name, about, status)
  return success(null)
}

export const deletePersonaAction = async (id: number): Promise<Result<null>> => {
  await removeMedia(deletePersona(idSchema.parse(id)))
  return success(null)
}

export const addAccountAction = async (input: NewAccountInput): Promise<Result<null>> => {
  const fields = validate(newAccountSchema, input)
  if (!fields.ok) return fields
  const { personaId, handle, platform, deviceId } = fields.value
  if (!getPersona(personaId)) return failure(PERSONA_GONE)
  const free = checkHandleIsFree(handle, platform)
  if (!free.ok) return free
  if (deviceId && !getDevice(deviceId)) return failure(DEVICE_GONE, 'deviceId')
  insertAccount(personaId, handle, platform, deviceId)
  return success(null)
}

export const setAccountDeviceAction = async (accountId: number, deviceId: number): Promise<Result<null>> => {
  if (!getAccount(idSchema.parse(accountId))) return failure('Essa conta não existe mais.')
  if (!getDevice(idSchema.parse(deviceId))) return failure(DEVICE_GONE)
  setAccountDevice(accountId, deviceId)
  return success(null)
}

export const addDeviceAction = async (input: NewDeviceInput): Promise<Result<null>> => {
  const fields = validate(newDeviceSchema, input)
  if (!fields.ok) return fields
  const { accountIds, ...device } = fields.value
  if (listDevices().some(({ serial }) => serial === device.serial)) return failure('Esse aparelho já está cadastrado.')
  if (device.system === 'ios') await pinDefaultIphone(device.serial)
  inTransaction(() => setDeviceAccounts(insertDevice(device), accountIds))
  return success(null)
}

export const updateDeviceAction = async (input: EditDeviceInput): Promise<Result<null>> => {
  const fields = validate(editDeviceSchema, input)
  if (!fields.ok) return fields
  const { id, name, accountIds } = fields.value
  if (!getDevice(id)) return failure(DEVICE_GONE)
  inTransaction(() => {
    renameDevice(id, name)
    setDeviceAccounts(id, accountIds)
  })
  return success(null)
}

export const deleteDeviceAction = async (id: number): Promise<Result<null>> => {
  deleteDevice(idSchema.parse(id))
  return success(null)
}

export const deleteAccountAction = async (id: number): Promise<Result<null>> => {
  await removeMedia(deleteAccount(idSchema.parse(id)))
  return success(null)
}

export const addPhotosAction = async (input: NewPhotosInput): Promise<Result<null>> => {
  const fields = validate(newPhotosSchema, input)
  if (!fields.ok) return fields
  const { personaId } = fields.value
  if (!getPersona(personaId)) return failure(PERSONA_GONE)
  const photos = await savePhotos(fields.value.photos)
  if (!photos.ok) return photos
  for (const file of photos.value) insertPhoto(personaId, file)
  return success(null)
}

export const setMainPhotoAction = async (id: number): Promise<Result<null>> => {
  const photo = listPhotos().find((candidate) => candidate.id === id)
  if (!photo) return failure(PHOTO_GONE)
  setMainPhoto(photo)
  return success(null)
}

export const deletePhotoAction = async (id: number): Promise<Result<null>> => {
  const photo = listPhotos().find((candidate) => candidate.id === id)
  if (!photo) return failure(PHOTO_GONE)
  deletePhoto(photo)
  await removeMedia([photo.file])
  return success(null)
}

export const saveWarmupAction = async (input: SaveWarmupInput): Promise<Result<null>> => {
  const fields = validate(saveWarmupSchema, input)
  if (!fields.ok) return fields
  const { accountId, sessionId, ...entry } = fields.value
  if (!getAccount(accountId)) return failure('Essa conta não existe mais.')
  const saved = sessionId === null ? insertWarmup(accountId, entry) : updateWarmup(sessionId, entry)
  if (!saved) return failure('Esta conta já tem um aquecimento nesse horário.', 'startedAt')
  return success(null)
}

export const deleteWarmupAction = async (id: number): Promise<Result<null>> => {
  deleteWarmup(idSchema.parse(id))
  return success(null)
}

export const markWarmAction = async (accountId: number, warm: boolean): Promise<Result<null>> => {
  setMarkedWarm(idSchema.parse(accountId), warm ? nowInSeconds() : null)
  return success(null)
}

export const updateWarmupRuleAction = async (input: WarmupRuleInput): Promise<Result<null>> => {
  const rule = validate(warmupRuleSchema, input)
  if (!rule.ok) return rule
  updateWarmupRule(rule.value)
  return success(null)
}

export const saveScheduleAction = async (input: ScheduleInput): Promise<Result<null>> => {
  const fields = validate(scheduleSchema, input)
  if (!fields.ok) return fields
  const { id, maxMinutes = null, ...settings } = fields.value
  if (settings.deviceIds.some((deviceId) => !getDevice(deviceId))) return failure(DEVICE_GONE, 'deviceIds')
  const used = settings.accountIds.map((accountId) => getAccount(accountId)?.deviceId)
  if (used.some((deviceId) => !deviceId || !settings.deviceIds.includes(deviceId)))
    return failure(`Um dos perfis não está mais ${settings.deviceIds.length === 1 ? 'neste celular' : 'nesses celulares'}. Abra o agendamento de novo.`, 'accountIds')
  const schedule = {
    ...settings, maxMinutes,
    // O celular marcado sem nenhum perfil não entra.
    deviceIds: settings.deviceIds.filter((deviceId) => used.includes(deviceId)),
    timeAccounts: pruneTimeAccounts(settings, settings.times),
  }
  if (id === null) insertSchedule(schedule)
  else if (getSchedule(id)) updateSchedule(id, schedule)
  else return failure(SCHEDULE_GONE)
  return success(null)
}

export const deleteScheduleAction = async (id: number): Promise<Result<null>> => {
  deleteSchedule(idSchema.parse(id))
  return success(null)
}

export const setScheduleEnabledAction = async (id: number, enabled: boolean): Promise<Result<null>> => {
  if (!getSchedule(idSchema.parse(id))) return failure(SCHEDULE_GONE)
  setScheduleEnabled(id, enabled === true)
  return success(null)
}

/** Pula só a próxima execução, ou desfaz o pedido. Depois dela, o agendamento segue normal. */
export const skipNextRunAction = async (id: number, skip: boolean): Promise<Result<null>> => {
  const schedule = getSchedule(idSchema.parse(id))
  if (!schedule) return failure(SCHEDULE_GONE)
  const [next] = nextOccurrences(schedule, new Date(), 1)
  setScheduleSkip(id, skip === true && next ? next.getTime() / 1000 : null)
  return success(null)
}

export const runScheduleNowAction = async (id: number): Promise<Result<null>> => runScheduleNow(idSchema.parse(id))

export const dismissScheduleAlertsAction = async (): Promise<Result<null>> => {
  dismissScheduleAlerts()
  return success(null)
}

export const checkUpdateAction = async (force: boolean): Promise<Result<UpdateStatus>> => checkUpdate(force === true)

export const updatePanelAction = async (): Promise<Result<number>> => startUpdate()
