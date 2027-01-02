import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-tela-teste-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + path.delimiter + process.env.PATH)
const { getDb } = await import('@/server/db')
const { latestBatch } = await import('@/server/iphone-runner')
const { app } = await import('@/server/app')

const calls = path.join(dir, 'calls')
const broken = path.join(dir, 'broken')
const see = (headers: Record<string, string> = {}): Response | Promise<Response> =>
  app.request('http://127.0.0.1:4477/api/iphone/tela', { headers: { host: '127.0.0.1:4477', 'sec-fetch-site': 'same-origin', ...headers } })
const setBatch = (active: boolean): void => {
  getDb().exec('DELETE FROM phone_batches')
  const job = { id: 'conta', accountId: 1, handle: 'bia', minutes: 2, status: active ? 'running' : 'done', detail: '' }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,?,?,?)').run('fila', Number(active), Date.now(), JSON.stringify({ id: 'fila', active, jobs: [job] }))
}

describe('tela do iPhone', () => {
  beforeAll(() => {
    writeFileSync(path.join(dir, 'iph'), `#!/bin/sh
echo "$3" >> '${calls}'
[ -f '${broken}' ] && exit 1
sleep 0.2
printf imagem > "$3"
`, { mode: 0o700 })
    // A primeira leitura cria a tabela da fila.
    latestBatch()
  })
  beforeEach(() => writeFileSync(calls, ''))
  afterAll(() => {
    getDb().close()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 })
  })

  it('não captura nada sem uma sessão em andamento nem para outro site', async () => {
    setBatch(false)
    expect((await see()).status).toBe(409)
    setBatch(true)
    expect((await see({ 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect(readFileSync(calls, 'utf8')).toBe('')
  })

  it('divide a mesma captura entre abas e não deixa a imagem no disco', async () => {
    setBatch(true)
    const [first, second] = await Promise.all([see(), see()])
    expect(first.headers.get('content-type')).toBe('image/png')
    expect(first.headers.get('cache-control')).toBe('no-store')
    expect([await first.text(), await second.text()]).toEqual(['imagem', 'imagem'])
    const files = readFileSync(calls, 'utf8').trim().split('\n')
    expect(files).toHaveLength(1)
    expect(existsSync(path.dirname(files[0]!))).toBe(false)
  })

  it('avisa quando o iPhone não responde e volta a capturar depois', async () => {
    setBatch(true)
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    writeFileSync(broken, '')
    const response = await see()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Não foi possível capturar a tela do aparelho.' })
    log.mockRestore()
    rmSync(broken)
    expect((await see()).status).toBe(200)
  })
})
