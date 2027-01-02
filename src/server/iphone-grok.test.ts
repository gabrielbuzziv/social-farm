import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { PhoneBatch } from '@/lib/iphone'

// O login e a configuração do Grok do painel ficam na pasta pessoal; aqui, em uma temporária.
const home = mkdtempSync(path.join(tmpdir(), 'ugc-grok-'))
vi.stubEnv('HOME', home)
vi.stubEnv('USERPROFILE', home)
const { agentDrivers } = await import('@/server/iphone-agents')
const { grok } = agentDrivers

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true })
})

const run = {
  folder: home, bridge: { command: 'C:\\node\\node.exe', args: ['C:\\ponte.mjs', 'nina "a"', ''] }, schema: { type: 'object' }, thread: null,
}
const after = (args: string[], flag: string): string | undefined => args[args.indexOf(flag) + 1]

it('dá ao Grok só a ponte, fora da configuração pessoal', () => {
  const args = grok.args(run)
  // Vazia, a lista liberaria o terminal e os arquivos.
  expect(after(args, '--tools')).toBe('search_tool,use_tool')
  expect(after(args, '--permission-mode')).toBe('dontAsk')
  expect(args.filter((_, index) => args[index - 1] === '--allow')).toEqual(['MCPTool'])
  expect(args.filter((_, index) => args[index - 1] === '--deny')).toEqual(['Read(**)', 'Edit', 'Bash'])
  expect(args).not.toContain('--resume')
  expect(after(args, '--reasoning-effort')).toBe('low')
  // Curtidas e comentários seguem o prompt comum: o Grok não pode ter regra própria.
  expect(after(args, '--rules')).toContain('não muda as regras de curtidas, comentários e segurança')
  expect(after(grok.args({ ...run, thread: 'abc' }), '--resume')).toBe('abc')
  expect(grok.env).toMatchObject({ GROK_HOME: path.join(home, '.social-farm', 'grok'), GROK_CLAUDE_MCPS_ENABLED: 'false', GROK_CURSOR_HOOKS_ENABLED: 'false', GROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED: 'false' })
})

it('grava o prompt e a ponte nos arquivos que o Grok lê', () => {
  grok.prepare?.(run, 'Aqueça a conta.')
  expect(readFileSync(after(grok.args(run), '--prompt-file')!, 'utf8')).toBe('Aqueça a conta.')
  const config = readFileSync(path.join(grok.env.GROK_HOME!, 'config.toml'), 'utf8')
  expect(config).toContain('[mcp_servers.ugc]\ncommand = "C:\\\\node\\\\node.exe"\nargs = ["C:\\\\ponte.mjs","nina \\"a\\"",""]')
})

it('percebe a falta de login, que o Grok não trata como erro', () => {
  expect(grok.connected?.('You are not authenticated.\n\nDefault model: grok-4.6')).toBe(false)
  expect(grok.connected?.('Default model: grok-4.6')).toBe(true)
})

it('lê a conversa, as chamadas da ponte e o relatório', () => {
  const read = grok.reader()
  const line = (event: object): ReturnType<typeof read> => read(JSON.stringify(event), 5)
  const call = (name: string, input: object, output: object, failed = false): string[] => {
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'use_tool', input: { tool_name: `ugc__${name}`, tool_input: input } }] } })
    const content = JSON.stringify({ type: 'MCP', tool_name: name, server_name: 'ugc', output })
    return line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content, is_error: failed }] } }).entries.map(({ kind, text }) => `${kind}: ${text}`)
  }
  expect(line({ type: 'system', subtype: 'init', session_id: 'abc' }).thread).toBe('abc')
  expect(call('assistir', { segundos: 9 }, { OkayOutput: '{"autor":"@bia","segundosRestantes":0}' })).toEqual(['tool: assistir(9) → @bia · faltam 0 s'])
  expect(call('ver', {}, { OkayOutput: 'data:image/png;base64,AAAA' })).toEqual(['tool: ver() → imagem'])
  expect(call('ver', {}, { OkayOutput: '[image content will be provided separately]' })).toEqual(['tool: ver() → imagem'])
  expect(line({ type: 'assistant', message: { content: [{ type: 'text', text: '{"handle":"","notes":""}' }] } }).entries).toEqual([])
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'b', name: 'search_tool', input: { query: 'ugc' } }] } })
  expect(line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b', content: '{"type":"SearchTool","content":"{}"}' }] } }).entries).toEqual([])
  expect(call('tocar', { alvo: 'Perfil' }, { Error: 'Toque indisponível.' }, true)).toEqual(['error: tocar(Perfil) → Toque indisponível.'])
  expect(line({ type: 'result', is_error: false, structured_output: { handle: 'nina' } }).report).toEqual({ handle: 'nina' })
})

it('separa a queda do serviço do limite de uso', () => {
  const fail = (error: string): ReturnType<ReturnType<typeof grok.reader>> => grok.reader()(JSON.stringify({ type: 'result', is_error: true, errors: [error] }), 5)
  expect(fail('limite atingido')).toMatchObject({ failure: 'limite atingido', outage: false })
  expect(fail('Internal error: {\n  "message": "Unavailable (503) from https://api\\n\\n  Model: x",\n  "http_status": 503\n}'))
    .toMatchObject({ failure: 'Unavailable (503) from https://api', outage: true })
})

describe('fila com o Grok', () => {
  const file = (batch: PhoneBatch, name: string): string => path.join(home, 'iphone', batch.jobs[0]!.id, name)

  it('para no limite de uso, retoma a mesma conversa e registra a sessão', async () => {
    vi.stubEnv('UGC_DATA_DIR', home)
    vi.stubEnv('PATH', `${home}:${process.env.PATH}`)
    writeFileSync(path.join(home, 'iph'), '#!/bin/sh\necho \'{"apps":[]}\'\n', { mode: 0o700 })
    writeFileSync(path.join(home, 'grok'), String.raw`#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'models') { console.log('Default model: grok-4.6'); process.exit(0) }
const resumed = args.includes('--resume')
const prompt = fs.readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8')
fs.writeFileSync(resumed ? 'retomada' : 'inicial', JSON.stringify({args, prompt}))
const config = fs.readFileSync(process.env.GROK_HOME + '/config.toml', 'utf8')
const [,,handle,minutes,platform] = JSON.parse(config.match(/^args = (.*)$/m)[1])
const send = (event) => console.log(JSON.stringify(event))
send({type:'system', subtype:'init', session_id:'conversa'})
const save = (seconds) => fs.writeFileSync('progress.json', JSON.stringify({platform, handle, likes:[], comments:[], searches:[],
  events:[{at:Date.now(), message:'Assistindo a @bia'}], warning:'', started:Date.now() - seconds * 1000}))
if (!resumed) { save(40); send({type:'result', is_error:true, errors:['limite atingido']}); process.exitCode = 1 }
else {
  save(minutes * 60)
  send({type:'result', is_error:false, structured_output:{handle, completed:true, navigationBlocked:false, accountBlocked:false,
    videosWatched:1, videosPartial:0, confirmedLikes:0, notes:'ok', warning:''}})
}
`, { mode: 0o700 })
    const { startBatch, latestBatch, resumeBatch } = await import('@/server/iphone-runner')
    const { getDb } = await import('@/server/db')
    const store = await import('@/server/store')
    onTestFinished(() => getDb().close())
    const finished = (): Promise<void> => vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 10_000 })

    const batch = await startBatch([store.insertAccount(store.insertPersona('nina', ''), 'nina')], 3, 'livros', undefined, 'grok')
    await finished()
    expect(latestBatch()?.jobs).toMatchObject([{ status: 'failed', detail: 'O Grok parou: limite atingido' }])
    await resumeBatch(batch.id)
    await finished()
    expect(latestBatch()).toMatchObject({ agent: 'grok', jobs: [{ status: 'done' }] })
    expect(store.listWarmupSessions()).toMatchObject([{ minutes: 3, videosWatched: 1 }])
    const { args, prompt } = JSON.parse(readFileSync(file(batch, 'retomada'), 'utf8'))
    expect(after(args, '--resume')).toBe('conversa')
    expect(prompt).toContain('continua agora')
    expect(existsSync(file(batch, 'grok.pid'))).toBe(false)
  }, 20_000)
})
