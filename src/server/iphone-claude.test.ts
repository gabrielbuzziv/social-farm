import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { PhoneBatch } from '@/lib/iphone'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-claude-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + ':' + process.env.PATH)
const { startBatch, latestBatch, resumeBatch } = await import('@/server/iphone-runner')
const { getDb } = await import('@/server/db')
const { app } = await import('@/server/app')
const store = await import('@/server/store')

const SESSION = '00000000-0000-7000-8000-00000000000c'
const file = (batch: PhoneBatch, name: string, index = 0): string => path.join(dir, 'iphone', batch.jobs[index]!.id, name)
const account = (handle: string): number => store.insertAccount(store.insertPersona(handle, ''), handle)
const start = (prompt: string, ...handles: string[]): Promise<PhoneBatch> => startBatch(handles.map(account), 3, prompt, undefined, 'claude')
const finished = (): Promise<void> => vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 10_000 })
const call = (batch: PhoneBatch, name: string): { args: string[]; prompt: string } => JSON.parse(readFileSync(file(batch, name), 'utf8'))
const after = (args: string[], flag: string): string | undefined => args[args.indexOf(flag) + 1]

beforeAll(() => {
  writeFileSync(path.join(dir, 'iph'), '#!/bin/sh\necho \'{"apps":[]}\'\n', { mode: 0o700 })
  // Só o Claude está conectado neste Mac de teste.
  writeFileSync(path.join(dir, 'codex'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  writeFileSync(path.join(dir, 'grok'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  writeFileSync(path.join(dir, 'claude'), String.raw`#!/usr/bin/env node
const fs = require('node:fs')
if (process.argv[2] === 'auth') process.exit(0)
const args = process.argv.slice(2)
const prompt = fs.readFileSync(0, 'utf8')
const resumed = args.includes('--resume')
fs.writeFileSync(resumed ? 'retomada' : 'inicial', JSON.stringify({args, prompt}))
const send = (event) => console.log(JSON.stringify(event))
const [,,handle,minutes,platform] = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.ugc.args
send({type:'system', subtype:'init', session_id:'${SESSION}'})
send({type:'assistant', message:{content:[{type:'tool_use', id:'a', name:'mcp__ugc__assistir', input:{segundos:9}}]}})
send({type:'user', message:{content:[{type:'tool_result', tool_use_id:'a', content:[{type:'text', text:'{"autor":"@bia","segundosRestantes":0}'}]}]}})
const base = {platform, handle, likes:[], comments:[], searches:[], events:[{at:Date.now(), message:'Assistindo a @bia'}], warning:''}
const save = (seconds) => fs.writeFileSync('progress.json', JSON.stringify({...base, started:Date.now() - seconds * 1000}))
const stop = (result, status) => { save(40); send({type:'result', is_error:true, api_error_status:status, result}); process.exitCode = 1 }
if (!resumed && prompt.includes('"preferencias":"limite"')) stop("You've hit your limit", 429)
else if (!resumed && prompt.includes('"preferencias":"queda"')) stop('API Error: serviço indisponível', 529)
else {
  save(minutes * 60)
  send({type:'result', is_error:false, structured_output:{handle, completed:true, navigationBlocked:false, accountBlocked:false,
    videosWatched:1, videosPartial:0, confirmedLikes:0, notes:'ok', warning:''}})
}
`, { mode: 0o700 })
})
afterAll(() => {
  getDb().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true })
})

it('informa ao painel quais IAs estão prontas e recusa a que falta', async () => {
  const response = await app.request('http://127.0.0.1:4477/api/iphone?check=1', { headers: { host: '127.0.0.1:4477' } })
  expect(await response.json()).toEqual({
    batch: null,
    agents: { codex: 'O GPT não está pronto neste Mac. Rode pnpm configurar gpt na pasta do projeto.', claude: '', grok: 'O Grok não está pronto neste Mac. Rode pnpm configurar grok na pasta do projeto.' },
  })
  await expect(startBatch([account('sem.gpt')], 3, 'teste')).rejects.toThrow('O GPT não está pronto')
})

it('conclui e registra a sessão, com a ponte como única ferramenta', async () => {
  const batch = await start('livros', 'nina')
  await finished()
  expect(latestBatch()).toMatchObject({ agent: 'claude', jobs: [{ status: 'done' }] })
  expect(store.listWarmupSessions()).toMatchObject([{ minutes: 3, videosWatched: 1 }])
  const { args } = call(batch, 'inicial')
  expect(after(args, '--tools')).toBe('')
  expect(after(args, '--setting-sources')).toBe('')
  expect(after(args, '--allowedTools')).toBe('mcp__ugc')
  expect(args).toContain('--strict-mcp-config')
  expect(args.join(' ')).not.toContain('skip-permissions')
  // A ponte precisa saber qual aparelho controlar.
  expect(JSON.parse(after(args, '--mcp-config')!).mcpServers.ugc.args.slice(-3)).toEqual(['tiktok', 'ios', ''])
  expect(JSON.parse(readFileSync(file(batch, 'codex.jsonl'), 'utf8').trim()).text).toBe('assistir(9) → @bia · faltam 0 s')
  expect(existsSync(file(batch, 'claude.pid'))).toBe(false)
})

it('para a fila no limite de uso e retoma a mesma conversa do Claude', async () => {
  const batch = await start('limite', 'julia', 'sofia')
  await finished()
  expect(latestBatch()).toMatchObject({ resumable: true, jobs: [
    { status: 'failed', detail: "O Claude parou: You've hit your limit" }, { status: 'stopped' },
  ] })
  await resumeBatch(batch.id)
  await finished()
  // A segunda conta nunca tinha começado: esbarra no mesmo limite, e a primeira não se repete.
  expect(latestBatch()?.jobs.map(({ status }) => status)).toEqual(['done', 'failed'])
  const { args, prompt } = call(batch, 'retomada')
  expect(after(args, '--resume')).toBe(SESSION)
  expect(prompt).toContain('continua agora')
}, 20_000)

it('espera e tenta de novo quando o serviço do Claude cai', async () => {
  await start('queda', 'clara')
  await vi.waitFor(() => expect(latestBatch()?.jobs[0]).toMatchObject({ status: 'retrying', maxAttempts: 4 }), { timeout: 5000 })
  await vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 10_000 })
  expect(latestBatch()?.jobs[0]).toMatchObject({ status: 'done', attempt: 2 })
}, 20_000)
