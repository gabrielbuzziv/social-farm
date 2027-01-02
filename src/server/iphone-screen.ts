import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { PhoneJob } from '@/lib/iphone'
import { deviceCommand } from '@/server/device-command'
import { env } from '@/server/host'
import { latestBatch } from '@/server/iphone-runner'

const run = promisify(execFile)
const CAPTURE_TIMEOUT_MS = 8000

const capture = async (device: PhoneJob['device']): Promise<Buffer<ArrayBuffer>> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ugc-tela-'))
  try {
    const file = path.join(directory, 'tela.png')
    const { file: program, args } = deviceCommand(device)
    await run(program, [...args, 'screenshot', '-o', file], { env: env(), timeout: CAPTURE_TIMEOUT_MS, windowsHide: true })
    return await readFile(file)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

let pending: { deviceId: PhoneJob['device']['id']; image: Promise<Buffer<ArrayBuffer>> } | null = null

/** A tela só pode ser vista enquanto uma conta está rodando nela. */
export const visibleDevice = (): PhoneJob['device'] | null => {
  const batch = latestBatch()
  return (batch?.active && batch.jobs.find(({ status }) => status === 'running')?.device) || null
}

/** Abas abertas ao mesmo tempo dividem a mesma captura, para não disputar o aparelho com o agente. */
export const captureScreen = (device: PhoneJob['device']): Promise<Buffer<ArrayBuffer>> => {
  if (pending?.deviceId === device.id) return pending.image
  const image = capture(device).finally(() => { if (pending?.image === image) pending = null })
  pending = { deviceId: device.id, image }
  return image
}
