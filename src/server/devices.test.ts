import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-aparelhos-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + path.delimiter + process.env.PATH)
vi.stubEnv('SOCIAL_FARM_AGENT_DEVICE', path.join(dir, 'agent.mjs'))
// A espera real por um aparelho desconectado passa de dois minutos.
vi.mock('@/lib/iphone', async (original) => ({ ...await original<object>(), phoneOfflineDelays: [10] }))
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const actions = await import('@/server/actions')
const { devicesScreen, todayScreen } = await import('@/server/screens')
const { latestBatch, runBatch, startBatch } = await import('@/server/iphone-runner')

const script = (name: string, body: string): void => writeFileSync(path.join(dir, name), body, { mode: 0o700 })
const iphones = (...udids: string[]): void => script('iph', `#!/bin/sh
[ "$1" = devices ] && echo '${JSON.stringify({ ok: true, devices: udids.map((udid) => ({ udid, model: 'iPhone12,1', ready: true })) })}' && exit 0
echo '{"ok":true,"apps":[]}'
`)
const androids = (lines: string): void => script('adb', `#!/bin/sh
echo "$*" >> '${dir}/adb-calls'
case "$*" in
  'devices -l') printf 'List of devices attached\\n${lines}\\n' ;;
  *getprop*) printf '\\n\\nsamsung\\nSM-A546E\\n' ;;
  --version) ;;
  *) echo "adb: device 'R5CT' not found" >&2; exit 1 ;;
esac
`)
let count = 0
const account = (deviceId?: number): number => {
  const handle = `conta.${++count}`
  return store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', deviceId)
}

beforeEach(() => {
  getDb().exec("DELETE FROM personas; DELETE FROM devices; INSERT INTO devices (id, name, system) VALUES (1, 'iPhone', 'ios')")
  iphones('AAA')
  androids('R5CT device usb:1 model:SM_A546E\\nR9ZZ unauthorized usb:2')
  script('agent.mjs', "console.log(JSON.stringify({ success: false, error: { message: 'sem aparelho' } }))")
})
afterAll(() => {
  getDb().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 })
})

it('mostra o que está no cabo, separa o que já tem cadastro e explica o que falta permitir', async () => {
  const id = account()
  const { devices, available } = await devicesScreen()
  expect(devices).toEqual([{ id: 1, name: 'iPhone', system: 'ios', serial: null, accountIds: [id], connected: true, problem: null }])
  expect(available).toEqual([
    { system: 'android', serial: 'R5CT', model: 'Samsung SM-A546E', problem: null },
    { system: 'android', serial: 'R9ZZ', model: 'Android', problem: expect.stringContaining('Permitir') },
  ])
})

it('funciona sem o iph instalado, para quem só usa Android', async () => {
  script('iph', '#!/nao/existe\n')
  expect((await devicesScreen()).available.map(({ serial }) => serial)).toEqual(['R5CT', 'R9ZZ'])
})

it('cadastra o Android com as contas dele e devolve as contas ao remover', async () => {
  const [stays, moves] = [account(), account()]
  expect(await actions.addDeviceAction({ name: ' Galaxy ', system: 'android', serial: 'R5CT', accountIds: [moves] })).toMatchObject({ ok: true })
  const galaxy = store.listDevices().find(({ name }) => name === 'Galaxy')!
  expect([store.getAccount(stays)?.deviceId, store.getAccount(moves)?.deviceId]).toEqual([1, galaxy.id])
  expect(await actions.addDeviceAction({ name: 'Outro', system: 'android', serial: 'R5CT', accountIds: [] })).toMatchObject({ ok: false })
  expect(await actions.addDeviceAction({ name: 'Outro', system: 'android', serial: '--help', accountIds: [] })).toMatchObject({ ok: false })
  // Com dois aparelhos, uma conta nova espera a escolha.
  expect(store.getAccount(account())?.deviceId).toBeNull()
  await actions.updateDeviceAction({ id: galaxy.id, name: 'Galaxy', accountIds: [stays] })
  expect([store.getAccount(stays)?.deviceId, store.getAccount(moves)?.deviceId]).toEqual([galaxy.id, null])
  await actions.deleteDeviceAction(galaxy.id)
  expect(store.getAccount(stays)?.deviceId).toBeNull()
  expect(todayScreen().sessionAccounts.map(({ reason }) => reason)).toEqual(['Sem aparelho', 'Sem aparelho', 'Sem aparelho'])
  await expect(startBatch([stays], 3, 'teste')).rejects.toThrow('Sem aparelho')
})

it('guarda o número do iPhone antigo ao cadastrar um segundo', async () => {
  iphones('AAA', 'BBB')
  await actions.addDeviceAction({ name: 'iPhone novo', system: 'ios', serial: 'BBB', accountIds: [] })
  expect(store.listDevices().map(({ serial }) => serial)).toEqual(['AAA', 'BBB'])
})

it('segue com as contas do iPhone quando o Android some', async () => {
  const galaxy = store.insertDevice({ name: 'Galaxy', system: 'android', serial: 'R5CT' })
  const ids = [account(galaxy), account(galaxy), account(1)]
  // Os argumentos da ponte mostram para qual aparelho cada conta foi.
  script('codex', `#!/bin/sh
[ "$1" = login ] && exit 0
echo "$*" >> '${dir}/codex-calls'
echo '{"handle":"x","completed":false,"notes":"fim","warning":"","videosWatched":0,"videosPartial":0,"confirmedLikes":0}' > result.json
`)
  const devices = ids.map((id) => ({ ...store.getDevice(store.getAccount(id)!.deviceId!)! }))
  const jobs = ids.map((accountId, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`, accountId, platform: 'tiktok', handle: store.getAccount(accountId)!.handle,
    device: devices[index], minutes: 3, status: 'queued', detail: '',
  }))
  const { mkdirSync } = await import('node:fs')
  for (const { id } of jobs) mkdirSync(path.join(dir, 'iphone', id), { recursive: true })
  latestBatch()
  getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)')
    .run('fila', Date.now(), JSON.stringify({ id: 'fila', created: 1, minutes: 3, prompt: 'x', jobs, active: true, stopping: false }))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  // O teste não espera as novas tentativas da conta do iPhone: basta ela ter começado.
  const running = runBatch('fila')
  await vi.waitFor(() => expect(readFileSync(path.join(dir, 'codex-calls'), 'utf8')).toContain('"tiktok","ios",""'), { timeout: 30_000 })
  expect(latestBatch()?.jobs.slice(0, 2)).toMatchObject([
    { status: 'failed', attempt: 2, detail: expect.stringContaining('Galaxy não respondeu') },
    { status: 'stopped', detail: 'Galaxy não respondeu.' },
  ])
  expect(readFileSync(path.join(dir, 'codex-calls'), 'utf8')).not.toContain('android')
  await running
}, 60_000)
