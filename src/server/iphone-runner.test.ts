import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-phone-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', dir + path.delimiter + process.env.PATH)
const { startBatch, latestBatch, controlBatch, resumeBatch } = await import('@/server/iphone-runner')
const { getDb } = await import('@/server/db')
const store = await import('@/server/store')
const { postPhone } = await import('@/server/routes/iphone')
const ids: number[] = []
beforeAll(() => {
  writeFileSync(path.join(dir, 'iph'), '#!/bin/sh\necho \'{"apps":[]}\'\n', { mode: 0o700 })
  writeFileSync(
    path.join(dir, 'codex'),
    `#!/usr/bin/env node
const fs=require('node:fs')
if(process.argv[2]==='login') process.exit(0)
const prompt=fs.readFileSync(0,'utf8')
const resume=process.argv[3]==='resume'
const handle=prompt.match(/(?:apenas para|A sessão de) @([\\w.]+)/)[1]
const config=process.argv[process.argv.indexOf('-c')+1]
const [,,account,duration,platform]=JSON.parse(config.match(/args=(\\[.*\\]),required/)[1])
const minutes=Number(duration)
if(account!==handle || (platform==='instagram' && !prompt.includes('tocar com "@'+handle+'"'))) process.exit(1)
if(resume) {
  if(!process.argv.includes('sessao-seletor') || JSON.parse(fs.readFileSync('progress.json')).started!==0) process.exit(1)
} else {
  if(!prompt.includes(' no '+(platform==='instagram'?'Instagram':'TikTok'))) process.exit(1)
  if(platform==='instagram' && (!prompt.includes('Reels') || prompt.includes('TikTok'))) process.exit(1)
  if(!prompt.includes('Navegue por '+minutes+' min')) process.exit(1)
}
if(prompt.includes('"preferencias":"falha no seletor"') && handle==='sofia.teste') {
  console.log(JSON.stringify({type:'thread.started',thread_id:'sessao-seletor'}))
  fs.writeFileSync('progress.json', JSON.stringify({platform,handle,started:0,likes:[],comments:[],events:[{at:Date.now(),message:'Abrindo Instagram'}],searches:[],warning:''}))
  fs.writeFileSync('result.json',JSON.stringify({handle,completed:false,notes:'Toque indisponível.',warning:'',videosWatched:0,videosPartial:0,confirmedLikes:0}))
  process.exit(0)
}
const progress={platform,handle,started:Date.now()-minutes*60000-(prompt.includes('segunda')?60000:0),likes:['@bia'],comments:[],events:[{at:Date.now(),message:'Assistindo a @bia'}],searches:['enxoval'],warning:''}
if(prompt.includes('"preferencias":"rede errada"')) progress.platform='tiktok'
if(platform==='instagram' && !prompt.includes('"preferencias":"sem conferência"')) progress.verifiedAt=Date.now()
if(prompt.includes('aguardar')) progress.pending={id:'teste'}
if(prompt.includes('"preferencias":"aviso"')) progress.warning='Atividade suspeita'
fs.writeFileSync('progress.json',JSON.stringify(progress))
if(progress.pending) setInterval(()=>{},500)
else fs.writeFileSync('result.json',JSON.stringify({handle:prompt.includes('"preferencias":"errada"')?'outra':handle,completed:true,notes:'ok',warning:'',videosWatched:handle==='julia'?0:2,videosPartial:3,confirmedLikes:handle==='julia'?0:1}))
`,
    { mode: 0o700 },
  )
  for (const handle of ['nina', 'julia', 'sofia', 'clara'])
    ids.push(store.insertAccount(store.insertPersona(handle, ''), handle))
})
afterAll(() => {
  getDb().close()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 })
})
const finished = async (): Promise<void> =>
  vi.waitFor(() => expect(latestBatch()?.active).toBe(false), { timeout: 30_000 })
const post = (ids: number[], duration: object = {}, origin = 'http://localhost'): Promise<Response> =>
  postPhone(
    new Request('http://localhost/api/iphone', {
      method: 'POST',
      headers: { host: 'localhost', origin, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'start', ids, minutes: 12, prompt: 'teste', ...duration }),
    }),
  )

it('rejeita origens externas, duração inválida e seleção vazia, repetida ou inexistente', async () => {
  expect((await post(ids, {}, 'https://example.com')).status).toBe(403)
  expect((await post(ids, { minutes: 0 })).status).toBe(400)
  expect((await post(ids, { minutes: 3, maxMinutes: 3 })).status).toBe(400)
  expect((await post(ids, { minutes: 4, maxMinutes: 3 })).status).toBe(400)
  expect((await post([])).status).toBe(400)
  expect((await post([1, 1])).status).toBe(400)
  expect((await post([99])).status).toBe(409)
})
it('processa só as duas selecionadas, em ordem, e registra 3 minutos por conta', async () => {
  expect((await post(ids.slice(0, 2), { minutes: '3', maxMinutes: '' })).status).toBe(202)
  await finished()
  expect(latestBatch()?.jobs.map((j) => j.status)).toEqual(['done', 'done'])
  expect(latestBatch()?.jobs.map((j) => j.detail)).toEqual([
    '3 min · 2 até o fim · 3 em parte · 1 curtida · 0 comentários',
    '3 min · 0 até o fim · 3 em parte · 0 curtidas · 0 comentários',
  ])
  expect(
    store
      .listWarmupSessions()
      .map((s) => s.accountId)
      .sort(),
  ).toEqual(ids.slice(0, 2))
  expect(store.listWarmupSessions().find((s) => s.accountId === ids[0])).toMatchObject({
    likes: 1,
    minutes: 3,
    comments: 0,
    videosWatched: 2,
    videosPartial: 3,
  })
  expect(store.listWarmupSessions().find((s) => s.accountId === ids[1])).toMatchObject({
    likes: 0,
    videosWatched: 0,
    videosPartial: 3,
  })
})
it('bloqueia concorrência, exige aprovação específica e cancela o restante da fila', async () => {
  const batch = await startBatch(ids, 12, 'aguardar')
  await vi.waitFor(() => expect(latestBatch()?.jobs[0]?.progress?.pending).toBeTruthy(), { timeout: 30_000 })
  await expect(startBatch(ids, 12, 'teste')).rejects.toThrow('em uso')
  expect(() => controlBatch(batch.id, 'approve', 'inexistente')).toThrow('expirou')
  controlBatch(batch.id, 'skip', 'teste')
  expect(existsSync(path.join(dir, 'iphone', batch.jobs[0]!.id, 'decision-teste'))).toBe(true)
  controlBatch(batch.id, 'stop')
  await finished()
  expect(latestBatch()?.jobs.every((j) => j.status === 'stopped')).toBe(true)
  expect(store.listWarmupSessions()).toHaveLength(2)
})
it('não credita atividade a um perfil divergente e interrompe as próximas contas', async () => {
  await startBatch(ids, 12, 'errada')
  await finished()
  expect(latestBatch()?.jobs.map((j) => j.status)).toEqual(['failed', 'stopped', 'stopped', 'stopped'])
  expect(store.listWarmupSessions()).toHaveLength(2)
})
it('bloqueia tentativas após um aviso mesmo sem sessão concluída', async () => {
  await startBatch([ids[3]!], 12, 'aviso')
  await finished()
  await expect(startBatch([ids[3]!], 12, 'teste')).rejects.toThrow('Aviso recente')
})
it('respeita o limite diário e contas pausadas', async () => {
  await startBatch([ids[0]!], 12, 'segunda')
  await finished()
  await expect(startBatch([ids[0]!], 12, 'teste')).rejects.toThrow('Limite diário')
  store.updatePersona(2, 'Julia', '', 'paused')
  await expect(startBatch([ids[1]!], 12, 'teste')).rejects.toThrow('Pausada')
})

it('aceita rodar de novo uma conta já aquecida', async () => {
  const id = store.insertAccount(store.insertPersona('Isa', ''), 'isa')
  store.setMarkedWarm(id, Date.now() / 1000)
  await startBatch([id], 3, 'teste')
  await finished()
  expect(latestBatch()?.jobs.map((j) => j.status)).toEqual(['done'])
  expect(store.listWarmupSessions().filter((s) => s.accountId === id)).toHaveLength(1)
})

it('sorteia uma vez por conta e registra os dois extremos do intervalo', async () => {
  const accounts = ['ana', 'duda'].map((handle) => store.insertAccount(store.insertPersona(handle, ''), handle))
  const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999999)
  try {
    expect((await post(accounts, { minutes: '3', maxMinutes: '601' })).status).toBe(202)
  } finally {
    random.mockRestore()
  }
  await finished()
  expect(latestBatch()).toMatchObject({
    minutes: 3, maxMinutes: 601,
    jobs: [{ minutes: 3, status: 'done' }, { minutes: 601, status: 'done' }],
  })
  const sessions = store.listWarmupSessions()
  expect(accounts.map((id) => sessions.find((s) => s.accountId === id)?.minutes)).toEqual([3, 601])
})

it('roda uma fila mista com o mesmo @ e mantém as sessões e os avisos em cada rede', async () => {
  const persona = store.insertPersona('Joana', '')
  const instagram = store.insertAccount(persona, 'jo.ana', 'instagram')
  const tiktok = store.insertAccount(persona, 'jo.ana')
  expect((await post([instagram, tiktok], { minutes: 1 })).status).toBe(202)
  await finished()
  expect(latestBatch()?.jobs).toMatchObject([
    { platform: 'instagram', status: 'done', accountId: instagram, minutes: 1 },
    { platform: 'tiktok', status: 'done', accountId: tiktok, minutes: 1 },
  ])
  for (const id of [instagram, tiktok])
    expect(store.listWarmupSessions().filter((s) => s.accountId === id)).toMatchObject([{ minutes: 1, likes: 1 }])

  await startBatch([instagram], 2, 'aviso')
  await finished()
  await expect(startBatch([instagram], 2, 'teste')).rejects.toThrow('Aviso recente')
  await startBatch([tiktok], 2, 'teste')
  await finished()
  expect(latestBatch()?.jobs[0]?.status).toBe('done')
})

it.each(['rede errada', 'sem conferência'])('não credita a sessão do Instagram com %s', async (reason) => {
  const id = store.insertAccount(store.insertPersona('Maria', ''), 'maria_' + reason.length, 'instagram')
  await startBatch([id], 3, reason)
  await finished()
  expect(latestBatch()?.jobs[0]?.status).toBe('failed')
  expect(store.listWarmupSessions().some((s) => s.accountId === id)).toBe(false)
})

it('retoma uma falha no seletor do Instagram e segue a fila sem duplicar sessões', async () => {
  const accounts = ['sofia.teste', 'julia.teste'].map((handle) => store.insertAccount(store.insertPersona(handle, ''), handle, 'instagram'))
  const batch = await startBatch(accounts, 10, 'falha no seletor')
  await vi.waitFor(() => expect(latestBatch()?.jobs[0]).toMatchObject({ status: 'retrying', detail: 'Toque indisponível.' }), { timeout: 30_000 })
  controlBatch(batch.id, 'stop')
  await finished()
  const entries = (): number[] => store.listWarmupSessions().map((s) => s.accountId).filter((id) => accounts.includes(id))
  expect(entries()).toEqual([])
  await resumeBatch(batch.id)
  await finished()
  expect(latestBatch()?.jobs.map((job) => job.status)).toEqual(['done', 'done'])
  expect(entries().toSorted((a, b) => a - b)).toEqual(accounts)
})

it('retoma os perfis parados por um aviso informativo do Instagram, mantendo o tempo já registrado', async () => {
  latestBatch()
  const notices = [
    'O Instagram exibiu o aviso “Apresentamos a Meta AI”, com termos de uso e o botão “Continuar”.',
    'Apresentamos a Meta AI. Ao usar a Meta AI, você concorda com os Termos da IA.',
    'O Instagram avisou que as interações nesse Reel também podem aparecer publicamente no Facebook com o perfil do Instagram.',
  ]
  const jobs = notices.map((warning, index) => {
    const handle = 'conta.meta' + index
    const accountId = store.insertAccount(store.insertPersona(handle, ''), handle, 'instagram')
    return { id: handle, accountId, handle, platform: 'instagram', minutes: 13, status: 'failed', detail: warning,
      progress: { started: 0, elapsed: index === 0 ? 168 : 0, warning } }
  })
  const batch = { id: 'fila-meta', active: false, prompt: 'teste', minutes: 13, jobs }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,0,?,?)').run(batch.id, Date.now(), JSON.stringify(batch))
  expect(latestBatch()).toMatchObject({ resumable: true, jobs: [
    { progress: { elapsed: 168, warning: '' } }, { progress: { elapsed: 0, warning: '' } }, { progress: { elapsed: 0, warning: '' } },
  ] })
  await resumeBatch(batch.id)
  await finished()
  expect(latestBatch()?.jobs.map((job) => job.status)).toEqual(['done', 'done', 'done'])
})

it('a apresentação da Meta AI não encobre uma restrição na mesma mensagem ou em outra fila', async () => {
  latestBatch()
  const handle = 'teste.restricao'
  const accountId = store.insertAccount(store.insertPersona(handle, ''), handle, 'instagram')
  const saveWarning = (id: string, warning: string): void => {
    const job = { id, accountId, handle, platform: 'instagram', minutes: 13, status: 'failed', progress: { warning } }
    const batch = { id, active: false, minutes: 13, jobs: [job] }
    getDb().prepare('INSERT INTO phone_batches VALUES (?,0,?,?)').run(id, Date.now(), JSON.stringify(batch))
  }
  saveWarning('aviso-misto', 'Apresentamos a Meta AI. Ação bloqueada.')
  expect(latestBatch()?.resumable).toBe(false)
  saveWarning('facebook-misto', 'Suas interações também podem aparecer publicamente no Facebook com o perfil do Instagram. Ação bloqueada.')
  expect(latestBatch()?.resumable).toBe(false)
  saveWarning('apresentacao', 'Apresentamos a Meta AI')
  await expect(startBatch([accountId], 13, 'teste')).rejects.toThrow('Aviso recente')
})

it('recupera a rede, a duração e a IA das filas anteriores ao Instagram', () => {
  const old = { active: false, minutes: 4, jobs: [{ handle: 'nina', accountId: 1, status: 'done' }] }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,0,?,?)').run('antiga', 1, JSON.stringify(old))
  expect(latestBatch()?.jobs[0]).toMatchObject({ platform: 'tiktok', minutes: 4 })
  expect(latestBatch()?.agent).toBe('codex')
})
