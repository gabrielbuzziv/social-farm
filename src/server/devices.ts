import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { ConnectedDevice, Device, DeviceSystem } from '@/lib/device'
import { deviceCommand } from '@/server/device-command'
import { env } from '@/server/host'
import { listDevices, setDeviceSerial } from '@/server/store'

const run = promisify(execFile)
const LIST_TIMEOUT_MS = 8000

const listing = z.object({
  devices: z.array(z.object({
    udid: z.string().optional(), serial: z.string().optional(), model: z.string().nullish(),
    ready: z.boolean().optional(), state: z.string().nullish(),
  })).default([]),
})

const problems: Record<DeviceSystem, (state: string) => string> = {
  ios: () => 'Desbloqueie, toque em Confiar e rode pnpm configurar.',
  android: (state) => state === 'unauthorized'
    ? 'Toque em Permitir na tela do Android para liberar a depuração USB.'
    : 'Desconecte e conecte o cabo de novo.',
}

const listConnected = async (system: DeviceSystem): Promise<ConnectedDevice[]> => {
  const { file, args } = deviceCommand({ system, serial: null })
  let output = ''
  try {
    output = (await run(file, [...args, 'devices'], { env: env(), timeout: LIST_TIMEOUT_MS, windowsHide: true })).stdout
  } catch (error) {
    // Sem a ferramenta, não há aparelhos desse sistema. Quem só usa o outro não precisa instalar as duas.
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
    const reply = error instanceof Error && 'stdout' in error ? String(error.stdout) : ''
    if (!reply.includes('"adb_missing"')) console.warn(`Não foi possível listar os aparelhos ${system}`, error)
    return []
  }
  if (!output.trim().startsWith('{')) return []
  const parsed = listing.safeParse(JSON.parse(output))
  if (!parsed.success) {
    console.warn(`Lista de aparelhos ${system} em formato desconhecido`, parsed.error.message)
    return []
  }
  return parsed.data.devices.flatMap(({ udid, serial = udid, model, ready = false, state }) => serial ? [{
    system, serial,
    // O iPhone informa só o código do modelo, como iPhone12,1.
    model: system === 'ios' ? 'iPhone' : model || 'Android',
    problem: ready ? null : problems[system](state ?? ''),
  }] : [])
}

export const connectedDevices = async (): Promise<ConnectedDevice[]> =>
  (await Promise.all([listConnected('ios'), listConnected('android')])).flat()

export interface DeviceMatch {
  saved: Map<number, ConnectedDevice>
  available: ConnectedDevice[]
}

/** Liga cada cadastro ao que está no cabo. O iPhone sem número fica com o primeiro que ninguém mais usa. */
export const matchDevices = (devices: Device[], connected: ConnectedDevice[]): DeviceMatch => {
  const saved = new Map<number, ConnectedDevice>()
  const free = new Set(connected)
  for (const device of devices.toSorted((a, b) => Number(a.serial === null) - Number(b.serial === null))) {
    const match = [...free].find(({ system, serial }) => system === device.system && (device.serial === null || serial === device.serial))
    if (!match) continue
    saved.set(device.id, match)
    free.delete(match)
  }
  return { saved, available: [...free] }
}

/** Com um segundo iPhone, o padrão do `iph` fica ambíguo. Guarde o número do primeiro antes de cadastrar o outro. */
export const pinDefaultIphone = async (added: string): Promise<void> => {
  const device = listDevices().find(({ system, serial }) => system === 'ios' && serial === null)
  if (!device) return
  const others = (await listConnected('ios')).filter(({ serial }) => serial !== added)
  const match = matchDevices(listDevices(), others).saved.get(device.id)
  if (match) setDeviceSerial(device.id, match.serial)
}
