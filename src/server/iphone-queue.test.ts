import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { PhoneBatch } from '@/lib/iphone'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-queue-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + ':' + process.env.PATH)
const { startBatch, latestBatch } = await import('@/server/iphone-runner')
const { getDb } = await import('@/server/db')
const store = await import('@/server/store')
let count = 0
const accounts = (): number[] => ['primeira', 'segunda'].map((name) => {
  const handle = `${name}.${++count}`
  return store.insertAccount(store.insertPersona(handle, ''), handle, 'instagram')
})
const calls = (batch: PhoneBatch, index = 0): number => {
  const file = path.join(dir, 'iphone', batch.jobs[index]!.id, 'calls')
  return existsSync(file) ? readFileSync(file, 'utf8').length : 0
}
const run = async (prompt: string): Promise<PhoneBatch> => {
  await startBatch(accounts(), 3, prompt)
  await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 18_000 })
  return latestBatch()!
}
const phone = (reply: string): void => writeFileSync(path.join(dir, 'tela.json'), reply)

beforeAll(() => {
  writeFileSync(path.join(dir, 'iph'), `#!/bin/sh\n[ "$1" = --version ] && exit 0\n[ "$1" = launch ] && [ -f '${dir}/depois.json' ] && mv '${dir}/depois.json' '${dir}/tela.json'\ncat '${dir}/tela.json'\ngrep -q '"ok":false' '${dir}/tela.json' && exit 1\nexit 0\n`, { mode: 0o700 })
  // Só a primeira conta tem o problema pedido no prompt.
  writeFileSync(path.join(dir, 'codex'), String.raw`#!/usr/bin/env node
const fs = require('node:fs')
if (process.argv[2] === 'login') process.exit(0)
const prompt = fs.readFileSync(0, 'utf8')
const config = process.argv[process.argv.indexOf('-c') + 1]
const [,,handle,minutes,platform] = JSON.parse(config.match(/args=(\[.*\]),required/)[1])
const resume = process.argv[3] === 'resume'
fs.appendFileSync('calls', 'x')
if (!resume) fs.writeFileSync('caso', handle.startsWith('primeira') ? prompt.match(/"preferencias":"([^"]*)"/)[1] : '')
const problem = fs.readFileSync('caso', 'utf8')
console.log(JSON.stringify({type:'thread.started',thread_id:'conversa'}))
const at = Date.now()
const facebook = 'Este Reel também aparece no Facebook. Saiba mais.'
const base = {platform,handle,likes:[],comments:[],searches:[],events:[{at,message:'Assistindo a @bia'}],warning:''}
const report = (data) => fs.writeFileSync('result.json', JSON.stringify({handle,completed:true,navigationBlocked:false,accountBlocked:false,
  videosWatched:1,videosPartial:0,confirmedLikes:0,notes:'ok',warning:'',...data}))
const stopEarly = () => fs.writeFileSync('progress.json', JSON.stringify({...base,started:at-40000}))
const always = {incompleta:{completed:false,notes:'Parei no meio.'}, bloqueio:{completed:false,warning:'Entre para continuar',accountBlocked:true},
  contradicao:{completed:false,warning:'Ação bloqueada pelo Instagram'}, 'sem texto':{completed:false,accountBlocked:true,notes:'Captcha na tela.'}}
if (problem in always) { stopEarly(); report(always[problem]); process.exit(0) }
if (!resume && problem === 'informativo') { stopEarly(); report({completed:false,warning:facebook}); process.exit(0) }
if (!resume && problem === 'ponte presa') {
  stopEarly()
  const bridge = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},500)', process.cwd()], {detached:true,stdio:'ignore'})
  bridge.unref()
  fs.writeFileSync('ponte.pid', String(bridge.pid)); fs.writeFileSync('ponte-antiga', String(bridge.pid))
  fs.writeFileSync('result.json','')
  process.exit(0)
}
if (!resume && problem === 'relatorio') { stopEarly(); fs.writeFileSync('result.json',''); process.exit(0) }
fs.writeFileSync('progress.json', JSON.stringify({...base,started:at-Number(minutes)*60000,...(!resume && problem === 'sem perfil final' ? {} : {verifiedAt:at})}))
report({})
`, { mode: 0o700 })
})
beforeEach(() => phone('{"ok":true,"apps":[]}'))
afterAll(() => {
  getDb().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true })
})

it.each(['informativo', 'relatorio', 'sem perfil final'])('se recupera sozinha de %s e termina as duas contas', async (problem) => {
  const batch = await run(problem)
  expect(batch.jobs).toMatchObject([{ status: 'done', attempt: 2 }, { status: 'done', attempt: 1 }])
  expect(batch.jobs[0]!.progress?.warning).toBe('')
}, 20_000)

it('segue para a próxima conta depois de três tentativas e deixa a primeira para retomar', async () => {
  const batch = await run('incompleta')
  expect(batch).toMatchObject({ resumable: true, jobs: [{ status: 'failed', detail: 'Parei no meio.' }, { status: 'done' }] })
  expect(calls(batch)).toBe(3)
}, 20_000)

it.each([
  ['bloqueio', 'Entre para continuar'], ['contradicao', 'Ação bloqueada'], ['sem texto', 'Captcha na tela.'],
])('para a fila inteira, sem repetir, em uma restrição real: %s', async (problem, warning) => {
  const batch = await run(problem)
  expect(batch.jobs.map((job) => job.status)).toEqual(['failed', 'stopped'])
  expect(batch.jobs[0]!.progress?.warning).toContain(warning)
  expect(batch.resumable).toBe(true)
  expect(calls(batch)).toBe(1)
}, 20_000)

it('espera o iPhone voltar antes de abrir o Codex', async () => {
  phone('{"ok":false,"error":{"code":"not_connected","message":"No device"}}')
  await startBatch(accounts(), 3, 'normal')
  await vi.waitFor(() => expect(latestBatch()?.jobs[0]).toMatchObject({
    status: 'retrying', maxAttempts: 4, detail: expect.stringContaining('Confira o cabo'),
  }), { timeout: 4000 })
  expect(calls(latestBatch()!)).toBe(0)
  phone('{"ok":true,"apps":[]}')
  await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 10_000 })
  expect(latestBatch()?.jobs.map((job) => job.status)).toEqual(['done', 'done'])
}, 20_000)

it('encerra a ponte que sobrou antes de tentar de novo', async () => {
  const batch = await run('ponte presa')
  expect(batch.jobs[0]).toMatchObject({ status: 'done', attempt: 2 })
  const pid = Number(readFileSync(path.join(dir, 'iphone', batch.jobs[0]!.id, 'ponte-antiga'), 'utf8'))
  expect(() => process.kill(pid, 0)).toThrow()
}, 20_000)

it('não confunde a leitura lenta do app na tela com um iPhone desconectado', async () => {
  phone('{"ok":false,"error":{"code":"ax_timeout"}}')
  // A leitura volta quando a fila abre o app da sessão.
  writeFileSync(path.join(dir, 'depois.json'), '{"ok":true,"apps":[]}')
  expect((await run('normal')).jobs).toMatchObject([{ status: 'done', attempt: 1 }, { status: 'done', attempt: 1 }])
}, 20_000)

it('não abre o Codex enquanto o iPhone não lê a tela', async () => {
  phone('{"ok":true,"outcome":"pending","request_id":"1"}')
  await startBatch(accounts(), 3, 'normal')
  await vi.waitFor(() => expect(latestBatch()?.jobs[0]).toMatchObject({
    status: 'retrying', maxAttempts: 4, detail: expect.stringContaining('não leu a tela'),
  }), { timeout: 4000 })
  expect(calls(latestBatch()!)).toBe(0)
  phone('{"ok":true,"apps":[]}')
  await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 10_000 })
  expect(latestBatch()?.jobs.map((job) => job.status)).toEqual(['done', 'done'])
}, 20_000)
