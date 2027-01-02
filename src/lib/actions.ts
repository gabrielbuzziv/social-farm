import { encodeArguments } from '@/lib/action-body'
import type * as serverActions from '@/server/actions'

type ServerActions = typeof serverActions

/** Chama, com a mesma assinatura, a função de mesmo nome em `src/server/actions.ts`. */
const remote = <Name extends keyof ServerActions>(name: Name): ServerActions[Name] => {
  const send = async (...args: unknown[]): Promise<unknown> => {
    const response = await fetch(`/api/acoes/${name}`, { method: 'POST', body: encodeArguments(args) })
    if (!response.ok) throw new Error(`A ação ${name} falhou com HTTP ${response.status}`)
    return response.json()
  }
  return send as ServerActions[Name]
}

export const createPersonaAction = remote('createPersonaAction')
export const updatePersonaAction = remote('updatePersonaAction')
export const deletePersonaAction = remote('deletePersonaAction')
export const addAccountAction = remote('addAccountAction')
export const deleteAccountAction = remote('deleteAccountAction')
export const setAccountDeviceAction = remote('setAccountDeviceAction')
export const addDeviceAction = remote('addDeviceAction')
export const updateDeviceAction = remote('updateDeviceAction')
export const deleteDeviceAction = remote('deleteDeviceAction')
export const addPhotosAction = remote('addPhotosAction')
export const setMainPhotoAction = remote('setMainPhotoAction')
export const deletePhotoAction = remote('deletePhotoAction')
export const saveWarmupAction = remote('saveWarmupAction')
export const deleteWarmupAction = remote('deleteWarmupAction')
export const markWarmAction = remote('markWarmAction')
export const updateWarmupRuleAction = remote('updateWarmupRuleAction')
export const saveScheduleAction = remote('saveScheduleAction')
export const deleteScheduleAction = remote('deleteScheduleAction')
export const setScheduleEnabledAction = remote('setScheduleEnabledAction')
export const skipNextRunAction = remote('skipNextRunAction')
export const runScheduleNowAction = remote('runScheduleNowAction')
export const dismissScheduleAlertsAction = remote('dismissScheduleAlertsAction')
export const checkUpdateAction = remote('checkUpdateAction')
export const updatePanelAction = remote('updatePanelAction')
