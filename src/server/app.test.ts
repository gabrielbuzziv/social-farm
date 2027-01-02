import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { encodeArguments } from '@/lib/action-body'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-servidor-'))
process.env.UGC_DATA_DIR = dir
// A Agenda confere os aparelhos no cabo: nada aqui chega a um celular.
vi.mock('@/server/devices', async (original) => ({
  ...await original<typeof import('@/server/devices')>(), connectedDevices: async () => [],
}))
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { mediaDir } = await import('@/server/paths')
const { app } = await import('@/server/app')

const get = (address: string): Response | Promise<Response> => app.request(`http://127.0.0.1:4477${address}`)
const act = (name: string, args: unknown[], site = 'same-origin'): Response | Promise<Response> =>
  app.request(`http://127.0.0.1:4477/api/acoes/${name}`, {
    method: 'POST', headers: { 'sec-fetch-site': site }, body: encodeArguments(args),
  })

describe('servidor do painel', () => {
  let personaId = 0
  let accountId = 0

  beforeAll(() => {
    personaId = store.insertPersona('Bia', '')
    accountId = store.insertAccount(personaId, 'bia')
    writeFileSync(path.join(mediaDir, 'capa-1.png'), 'imagem')
  })
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true })
  })

  it('entrega os dados de cada tela', async () => {
    expect(await (await get('/api/telas/painel')).json()).toMatchObject({
      navigation: { pendingToday: 1, personas: [{ id: personaId }] }, staleAccountIds: [accountId],
    })
    expect(await (await get('/api/telas/hoje')).json()).toMatchObject({
      hasPersonas: true, warmups: [{ account: { id: accountId } }], sessionAccounts: [{ id: accountId, persona: 'Bia', pending: true, reason: '' }],
    })
    expect(await (await get('/api/telas/contas')).json()).toMatchObject({ personas: [{ persona: { name: 'Bia' }, warmups: [{ account: { handle: 'bia' } }] }] })
    expect(await (await get('/api/telas/desempenho?dias=7')).json()).toMatchObject({ overviews: [{ persona: { name: 'Bia' }, periodVideos: [] }] })
    expect(await (await get(`/api/telas/personas/${personaId}`)).json()).toMatchObject({ persona: { name: 'Bia' }, photos: [], warmups: [{ account: { id: accountId } }] })
    expect(await (await get(`/api/telas/personas/${personaId}/desempenho`)).json()).toMatchObject({ overview: { accounts: [{ handle: 'bia' }] } })
  })

  it('entrega a semana pedida na agenda', async () => {
    const agenda = await (await get('/api/telas/agenda?semana=2026-12-31')).json()
    expect(agenda.rows).toMatchObject([{ account: { id: accountId } }])
    expect(agenda.rows[0].days.map(({ day }: { day: string }) => day)).toEqual([
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
    ])
  })

  it('responde 404 para persona, ação ou imagem que não existe', async () => {
    const paths = ['/api/telas/personas/99', '/api/telas/personas/abc', '/api/telas/personas/99/desempenho', '/media/..%2Fugc.db', '/media/ugc.db']
    expect(await Promise.all(paths.map(async (address) => (await get(address)).status))).toEqual([404, 404, 404, 404, 404])
    expect((await act('toString', [])).status).toBe(404)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect((await get('/media/sumiu.png')).status).toBe(404)
  })

  it('entrega a imagem com o tipo certo', async () => {
    const response = await get('/media/capa-1.png')
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(await response.text()).toBe('imagem')
  })

  it('executa a ação só quando o pedido vem do próprio painel', async () => {
    expect((await act('deletePersonaAction', [personaId], 'cross-site')).status).toBe(403)
    expect(store.getPersona(personaId)).not.toBeNull()
    expect(await (await act('markWarmAction', [accountId, true])).json()).toEqual({ ok: true, value: null })
    expect(store.getAccount(accountId)?.markedWarmAt).not.toBeNull()
  })

  it('recusa um domínio de fora apontado para este Mac', async () => {
    expect((await app.request('http://site-malicioso.com:4477/api/telas/hoje')).status).toBe(403)
  })
})
