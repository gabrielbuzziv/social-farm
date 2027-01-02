import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { PhoneBatch } from '@/lib/iphone'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-retry-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + path.delimiter + process.env.PATH)
const { startBatch, latestBatch, resumeBatch, controlBatch } = await import('@/server/iphone-runner')
const { getDb } = await import('@/server/db')
const store = await import('@/server/store')
const account = (handle: string): number => store.insertAccount(store.insertPersona(handle, ''), handle)
const file = (batch: PhoneBatch, name: string): string => path.join(dir, 'iphone', batch.jobs[0]!.id, name)
const calls = (batch: PhoneBatch): string[] => readFileSync(file(batch, 'calls'), 'utf8').trim().split('\n')
const finished = async (): Promise<void> => vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 30_000 })
const waiting = async (): Promise<void> => vi.waitFor(() => expect(latestBatch()?.jobs[0]?.status).toBe('retrying'), { timeout: 30_000 })

beforeAll(() => {
  // A fila e a ponte são as reais. Só o Codex e as respostas do aparelho são locais.
  writeFileSync(path.join(dir, 'iph'), '#!/bin/sh\nif [ -f screen ]; then cat screen; else echo \'{"apps":[]}\'; fi\n', { mode: 0o700 })
  writeFileSync(path.join(dir, 'codex'), String.raw`#!/usr/bin/env node
const fs = require('node:fs')
const {spawnSync} = require('node:child_process')
if (process.argv[2] === 'login') process.exit(0)
const prompt = fs.readFileSync(0, 'utf8')
const config = process.argv[process.argv.indexOf('-c') + 1]
const args = JSON.parse(config.match(/args=(\[.*\]),required/)[1])
const [,,handle,minutes] = args
const resume = process.argv[3] === 'resume'
const read = () => JSON.parse(fs.readFileSync('progress.json'))
const save = (p) => fs.writeFileSync('progress.json', JSON.stringify(p))
fs.appendFileSync('calls', (resume ? process.argv.at(-2) : 'nova') + '\n')
if (resume) fs.copyFileSync('progress.json', 'recebido.json')
if (handle !== 'sem.conversa') console.log(JSON.stringify({type:'thread.started', thread_id:'conversa-' + handle}))
if (handle === 'janela') {
  fs.writeFileSync(resume ? 'retomada' : 'inicial', prompt)
  if (!resume) {
    save({platform:'tiktok',handle,started:0,likes:[],comments:[],searches:[],events:[{at:Date.now(),message:'Abrindo TikTok'}],warning:''})
    fs.writeFileSync('result.json',JSON.stringify({handle,completed:false,warning:'',notes:'Janela de sugestões. Voltar não funcionou.',
      navigationBlocked:true,videosWatched:0,videosPartial:0,confirmedLikes:0}))
    return
  }
}
const labels = ['Editar','Menu','@' + (handle === 'divergente' ? 'outra' : handle)]
if (handle === 'alerta') labels.push('Verificação de segurança')
const failFirst = ['clara.dicas.de.c','cancelar','aviso','pausar'].includes(handle)
if (handle !== 'persistente' && (!failFirst || resume)) labels.push('Privado')
fs.writeFileSync('screen', JSON.stringify({ok:true,apps:[{name:'TikTok'}],elements:labels.map(label=>({role:'button',label}))}))
const input = JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'iniciar',arguments:{}}}) + '\n'
const response = spawnSync(process.execPath, args, {input, encoding:'utf8'})
if (response.status !== 0) throw Error(response.stderr)
const completed = !JSON.parse(response.stdout).result.isError
if (completed) {
  const p = read()
  p.events.push({at:Date.now(),message:'Assistindo a @bia'})
  if (['rede','sem.conversa'].includes(handle) && !resume) {
    save({...p,started:Date.now()-41000,likes:['@bia'],searches:['mala'],videos:[{author:'@bia',seconds:35}]})
    console.log(JSON.stringify({type:'turn.failed',error:{message:'stream disconnected before completion'}}))
    process.exitCode = 1
    return
  }
  save({...p,started:Date.now()-Number(minutes)*60000})
}
fs.writeFileSync('result.json',JSON.stringify({
  handle,completed,navigationBlocked:!completed,warning:handle === 'aviso' ? 'Conta restrita' : '',notes:'Relatório do agente',
  videosWatched:completed ? 1 : 0, videosPartial:0, confirmedLikes:read().likes.length
}))
`, { mode: 0o700 })
})
afterAll(() => {
  getDb().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 })
})

it('retoma automaticamente a conversa da Clara, guarda a falha e segue a fila uma única vez', async () => {
  const ids = [account('clara.dicas.de.c'), account('seguinte')]
  const batch = await startBatch(ids, 11, 'teste')
  await waiting()
  expect(latestBatch()?.jobs[0]).toMatchObject({
    attempt: 1, retryAt: expect.any(Number), detail: expect.stringContaining('não confirmou'),
  })
  await finished()
  expect(calls(batch)).toEqual(['nova', 'conversa-clara.dicas.de.c'])
  expect(latestBatch()?.jobs).toMatchObject([
    { status: 'done', attempt: 2, minutes: 11, failures: [{ message: expect.stringContaining('não confirmou') }] },
    { status: 'done', attempt: 1 },
  ])
  expect(store.listWarmupSessions().map((s) => s.accountId).sort()).toEqual(ids)
}, 60_000)

it('desconta a pausa depois de uma queda de conexão e mantém as interações', async () => {
  const id = account('rede')
  const batch = await startBatch([id], 3, 'teste')
  await finished()
  expect(calls(batch)).toEqual(['nova', 'conversa-rede'])
  const received = JSON.parse(readFileSync(file(batch, 'recebido.json'), 'utf8'))
  expect(received).toMatchObject({ started: 0, likes: ['@bia'], searches: ['mala'], videos: [{ author: '@bia', seconds: 35 }] })
  // A sessão falsa tem 41 s, e a fila grava o relógio a cada segundo ou mais, se o computador estiver ocupado.
  expect(received.elapsed).toBeGreaterThanOrEqual(35)
  expect(received.elapsed).toBeLessThan(43)
  expect(store.listWarmupSessions().filter((s) => s.accountId === id)).toMatchObject([{ minutes: 3, likes: 1 }])
}, 60_000)

it('leva o obstáculo para a próxima tentativa mesmo sem falha de ferramenta', async () => {
  const id = account('janela')
  const batch = await startBatch([id], 3, 'teste')
  await finished()
  expect(calls(batch)).toEqual(['nova', 'conversa-janela'])
  expect(JSON.parse(readFileSync(file(batch, 'schema.json'), 'utf8')).required).toContain('navigationBlocked')
  for (const name of ['inicial', 'retomada']) {
    const prompt = readFileSync(file(batch, name), 'utf8')
    expect(prompt).toContain('saidas')
    expect(prompt).toContain('navigationBlocked')
    expect(prompt).not.toContain('tela desconhecida após duas tentativas')
  }
  expect(readFileSync(file(batch, 'retomada'), 'utf8')).toContain('Voltar não funcionou')
  expect(latestBatch()?.jobs[0]).toMatchObject({ status: 'done', attempt: 2 })
  expect(store.listWarmupSessions().filter((s) => s.accountId === id)).toHaveLength(1)
}, 60_000)

it('não recomeça a navegação do zero quando a conversa do Codex não foi salva', async () => {
  const id = account('sem.conversa')
  const batch = await startBatch([id], 3, 'teste')
  await finished()
  expect(calls(batch)).toEqual(['nova'])
  expect(latestBatch()?.jobs[0]).toMatchObject({ status: 'failed', progress: { likes: ['@bia'] } })
  expect(store.listWarmupSessions().some((s) => s.accountId === id)).toBe(false)
})

it.each(['alerta', 'aviso', 'divergente'])('não insiste nem passa para outra conta com %s', async (handle) => {
  const batch = await startBatch([account(handle), account('fim.' + handle)], 3, 'teste')
  await finished()
  expect(calls(batch)).toEqual(['nova'])
  expect(latestBatch()?.jobs.map((j) => j.status)).toEqual(['failed', 'stopped'])
  expect(latestBatch()?.jobs[0]!.detail).toContain({ alerta: 'Verificação de segurança', aviso: 'Conta restrita', divergente: 'Encontrei @outra' }[handle]!)
})

it('respeita Parar fila durante a espera, mesmo sem um Codex aberto', async () => {
  const batch = await startBatch([account('cancelar'), account('fim.cancelar')], 3, 'teste')
  await waiting()
  controlBatch(batch.id, 'stop')
  await finished()
  expect(calls(batch)).toEqual(['nova'])
  expect(latestBatch()?.jobs.map((j) => j.status)).toEqual(['stopped', 'stopped'])
  expect(latestBatch()?.jobs[0]?.retryAt).toBeUndefined()
}, 60_000)

it('confere novamente as regras da conta antes de repetir', async () => {
  const persona = store.insertPersona('Pausar', '')
  const batch = await startBatch([store.insertAccount(persona, 'pausar')], 3, 'teste')
  await waiting()
  store.updatePersona(persona, 'Pausar', '', 'paused')
  await finished()
  expect(calls(batch)).toEqual(['nova'])
  expect(latestBatch()?.jobs[0]?.status).toBe('stopped')
}, 60_000)

it('limita as tentativas de leitura do perfil, libera a próxima conta e permite retomar só a pendente', async () => {
  const ids = [account('persistente'), account('fim.persistente')]
  const batch = await startBatch(ids, 3, 'teste')
  await finished()
  expect(calls(batch)).toEqual(['nova', 'conversa-persistente', 'conversa-persistente'])
  expect(latestBatch()).toMatchObject({ resumable: true, jobs: [
    { status: 'failed', attempt: 3, detail: expect.stringContaining('não confirmou') }, { status: 'done' },
  ] })
  expect(latestBatch()?.jobs[0]?.failures).toHaveLength(3)
  expect(store.listWarmupSessions().some((s) => s.accountId === ids[0])).toBe(false)
  await resumeBatch(batch.id)
  await waiting()
  controlBatch(batch.id, 'stop')
  await finished()
  expect(latestBatch()?.jobs[0]?.failures).toHaveLength(4)
  expect(store.listWarmupSessions().filter((s) => s.accountId === ids[1])).toHaveLength(1)
}, 60_000)
