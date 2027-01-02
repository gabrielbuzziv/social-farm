import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFailed, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-atualizar-'))
process.env.UGC_DATA_DIR = path.join(dir, 'dados')
const { getDb } = await import('@/server/db')
const { checkUpdate, describeChange, startUpdate } = await import('@/server/update')

const github = path.join(dir, 'github')
const local = path.join(dir, 'local')
const bin = path.join(dir, 'bin')
const pnpmLog = path.join(dir, 'pnpm.log')

const git = (root: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim()

const commit = (root: string, subject: string, files: Record<string, string>): void => {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content)
  }
  git(root, 'add', '.')
  git(root, 'commit', '--quiet', '-m', subject)
}

const readLocal = (file: string): string => readFileSync(path.join(local, file), 'utf8')

/** O pnpm de mentira só anota os pedidos; `failures` diz quantas instalações falham antes de dar certo. */
const fakePnpm = (failures = 0): void => {
  mkdirSync(bin, { recursive: true })
  writeFileSync(pnpmLog, '')
  const code = `#!/usr/bin/env node
const fs = require('node:fs')
const log = ${JSON.stringify(pnpmLog)}
fs.appendFileSync(log, process.argv.slice(2).join(' ') + '\\n')
process.exitCode = fs.readFileSync(log, 'utf8').trim().split('\\n').length > ${failures} ? 0 : 1
`
  // O Windows chama o arquivo informado em `npm_execpath` ou o atalho `.cmd`; os outros sistemas procuram `pnpm` no PATH.
  for (const name of ['pnpm', 'pnpm.cjs']) writeFileSync(path.join(bin, name), code, { mode: 0o755 })
  writeFileSync(path.join(bin, 'pnpm.cmd'), `@"${process.execPath}" "%~dp0pnpm.cjs" %*\r\n`)
}

const runUpdate = (mode = 'dev'): number | null => {
  // O Windows não diferencia maiúsculas nos nomes: outra grafia no ambiente levaria ao pnpm de verdade.
  const inherited = Object.entries(process.env).filter(([name]) => !['PATH', 'NPM_EXECPATH'].includes(name.toUpperCase()))
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.resolve('scripts/atualizar.mjs'), mode], {
    cwd: local, encoding: 'utf8',
    env: { ...Object.fromEntries(inherited), PATH: bin + path.delimiter + process.env.PATH, npm_execpath: path.join(bin, 'pnpm.cjs') },
  })
  onTestFailed(() => console.error(stdout, stderr))
  return status
}

beforeEach(() => {
  for (const folder of [github, local]) rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  mkdirSync(github)
  git(github, 'init', '--quiet', '--initial-branch=main')
  commit(github, 'feat: primeira versão', { 'tela.txt': 'v1', 'outro.txt': 'v1', 'package.json': '{}' })
  git(dir, 'clone', '--quiet', github, local)
  vi.stubEnv('UGC_PAINEL', '1')
  Object.assign(process, { send: vi.fn() })
})
const originalSend = process.send
afterEach(() => {
  vi.unstubAllEnvs()
  Object.assign(process, { send: originalSend })
})
afterAll(() => {
  getDb().close()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 })
})

describe('describeChange', () => {
  it.each([
    ['feat(ui): refina o visual (#2)', '', 'Refina o visual', 'https://github.com/dona/farm/pull/2'],
    ['Merge pull request #7 from dona/ajuste', 'fix!: corrige a fila\n\nDetalhes', 'Corrige a fila', 'https://github.com/dona/farm/pull/7'],
    ['Merge pull request #7 from dona/ajuste', '', 'Merge pull request #7 from dona/ajuste', 'https://github.com/dona/farm/pull/7'],
    ['docs: explica a instalação', '', 'Explica a instalação', null],
    ['Ajuste rápido', '', 'Ajuste rápido', null],
  ])('%s', (subject, body, title, url) => {
    expect(describeChange(subject, body, 'dona/farm')).toEqual({ title, url })
  })

  it('não inventa link quando a origem não é o GitHub', () => {
    expect(describeChange('fix: algo (#2)', '', null).url).toBeNull()
  })
})

describe('consulta', () => {
  it('lista o que falta, do mais novo para o mais antigo', async () => {
    expect(await checkUpdate(true, local)).toEqual({ ok: true, value: { changes: [], blocked: null, error: null } })
    commit(github, 'feat: tela nova (#3)', { 'tela.txt': 'v2' })
    commit(github, 'fix: corrige a tela (#4)', { 'tela.txt': 'v3' })
    expect(await checkUpdate(true, local)).toMatchObject({
      ok: true, value: { changes: [{ title: 'Corrige a tela' }, { title: 'Tela nova' }], blocked: null },
    })
  })

  it('só volta ao GitHub antes do prazo quando a pessoa pede', async () => {
    await checkUpdate(true, local)
    commit(github, 'feat: tela nova', { 'tela.txt': 'v2' })
    expect(await checkUpdate(false, local)).toMatchObject({ value: { changes: [] } })
    expect(await checkUpdate(true, local)).toMatchObject({ value: { changes: [{}] } })
  })

  it('aguenta duas abas consultando ao mesmo tempo', async () => {
    commit(github, 'feat: tela nova', { 'tela.txt': 'v2' })
    const results = await Promise.all([checkUpdate(true, local), checkUpdate(true, local)])
    expect(results).toMatchObject([{ value: { changes: [{}] } }, { value: { changes: [{}] } }])
  })

  it('explica quando o GitHub não responde ou a pasta não veio do Git', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    rmSync(github, { recursive: true })
    expect(await checkUpdate(true, local)).toMatchObject({ ok: false, error: expect.stringContaining('Confira a internet') })
    expect(await checkUpdate(true, bin)).toMatchObject({ ok: false, error: expect.stringContaining('README') })
  })
})

describe('impedimentos', () => {
  const blocked = async (): Promise<string | null> => {
    const status = await checkUpdate(true, local)
    if (!status.ok) throw new Error(status.error)
    return status.value.blocked
  }
  beforeEach(() => commit(github, 'feat: tela nova', { 'tela.txt': 'v2' }))

  it('aceita alteração local em arquivo que a versão nova não toca', async () => {
    writeFileSync(path.join(local, 'outro.txt'), 'meu')
    expect(await blocked()).toBeNull()
    writeFileSync(path.join(local, 'tela.txt'), 'meu')
    expect(await blocked()).toContain('tela.txt')
  })

  it('recusa outra branch e commits próprios', async () => {
    git(local, 'switch', '--quiet', '-c', 'teste')
    expect(await blocked()).toContain('branch teste')
    git(local, 'switch', '--quiet', 'main')
    commit(local, 'feat: só aqui', { 'meu.txt': 'meu' })
    expect(await blocked()).toContain('commits')
  })

  it('recusa com o painel aberto por fora do script ou com a fila do iPhone ativa', async () => {
    vi.stubEnv('UGC_PAINEL', '')
    expect(await blocked()).toContain('pnpm dev')
    vi.stubEnv('UGC_PAINEL', '1')
    const { latestBatch } = await import('@/server/iphone-runner')
    latestBatch()
    const batch = { id: 'fila', active: true, pid: process.pid, minutes: 10, prompt: '', jobs: [{ id: 'conta', status: 'queued' }] }
    getDb().prepare('INSERT INTO phone_batches VALUES (?, 1, ?, ?)').run('fila', Date.now(), JSON.stringify(batch))
    try {
      expect(await blocked()).toContain('celular')
      expect(await startUpdate(local)).toMatchObject({ ok: false, error: expect.stringContaining('celular') })
      expect(process.send).not.toHaveBeenCalled()
    } finally {
      getDb().exec('DELETE FROM phone_batches')
    }
  })

  it('avisa o script só quando há o que atualizar', async () => {
    await checkUpdate(true, local)
    expect(await startUpdate(local)).toEqual({ ok: true, value: process.pid })
    await vi.waitFor(() => expect(process.send).toHaveBeenCalledWith('atualizar'))
    git(local, 'merge', '--quiet', '--ff-only', 'origin/main')
    expect(await startUpdate(local)).toMatchObject({ ok: false, error: expect.stringContaining('mais recente') })
  })
})

describe('scripts/atualizar.mjs', () => {
  it('traz os arquivos e preserva o que a pessoa alterou, sem reinstalar à toa', () => {
    fakePnpm()
    commit(github, 'feat: tela nova', { 'tela.txt': 'v2' })
    git(local, 'fetch', '--quiet')
    writeFileSync(path.join(local, 'outro.txt'), 'meu')
    expect(runUpdate()).toBe(0)
    expect([readLocal('tela.txt'), readLocal('outro.txt')]).toEqual(['v2', 'meu'])
    expect(readFileSync(pnpmLog, 'utf8')).toBe('')
  })

  it('instala as dependências e compila quando precisa', () => {
    fakePnpm()
    commit(github, 'feat: dependência', { 'package.json': '{"a":1}' })
    git(local, 'fetch', '--quiet')
    expect(runUpdate('start')).toBe(0)
    expect(readFileSync(pnpmLog, 'utf8')).toBe('install --frozen-lockfile\nbuild\n')
  })

  it('volta para a versão anterior se a instalação falhar', () => {
    fakePnpm(1)
    commit(github, 'feat: dependência', { 'package.json': '{"a":1}', 'tela.txt': 'v2' })
    git(local, 'fetch', '--quiet')
    const before = git(local, 'rev-parse', 'HEAD')
    writeFileSync(path.join(local, 'outro.txt'), 'meu')
    expect(runUpdate()).toBe(1)
    expect(git(local, 'rev-parse', 'HEAD')).toBe(before)
    expect([readLocal('tela.txt'), readLocal('outro.txt')]).toEqual(['v1', 'meu'])
    expect(readFileSync(pnpmLog, 'utf8')).toBe('install --frozen-lockfile\ninstall --frozen-lockfile\n')
  })

  it('copia o banco antes de uma versão que mexe nas tabelas', () => {
    fakePnpm()
    const copy = path.join(dir, 'dados', 'ugc-antes-da-atualizacao.db')
    getDb().exec("INSERT INTO personas (name, created_at) VALUES ('Bia', 1)")
    commit(github, 'feat: tela nova', { 'tela.txt': 'v2' })
    git(local, 'fetch', '--quiet')
    expect(runUpdate()).toBe(0)
    expect(existsSync(copy)).toBe(false)
    commit(github, 'feat: tabela nova', { 'src/server/db.ts': 'novo' })
    git(local, 'fetch', '--quiet')
    expect(runUpdate()).toBe(0)
    const database = new DatabaseSync(copy, { readOnly: true })
    expect(database.prepare('SELECT name FROM personas').all()).toEqual([{ name: 'Bia' }])
    database.close()
  })
})
