import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PhoneBatch } from '@/lib/iphone'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-retomar-'))
vi.stubEnv('UGC_DATA_DIR', dir)
vi.stubEnv('PATH', `${dir}:${process.env.PATH}`)
const { startBatch, latestBatch, resumeBatch } = await import('@/server/iphone-runner')
const { getDb } = await import('@/server/db')
const { app } = await import('@/server/app')
const store = await import('@/server/store')

const THREAD = '00000000-0000-7000-8000-000000000001'
const ids: number[] = []
const file = (batch: PhoneBatch, index: number, name: string): string => path.join(dir, 'iphone', batch.jobs[index]!.id, name)
const until = (check: (batch: PhoneBatch) => void): Promise<void> => vi.waitFor(() => check(latestBatch()!), { timeout: 8000, interval: 50 })
const running = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

describe('fila do iPhone fora do painel', () => {
  beforeAll(() => {
    writeFileSync(path.join(dir, 'iph'), '#!/bin/sh\necho \'{"apps":[]}\'\n', { mode: 0o700 })
    // Na primeira vez cai ou trava, conforme o pedido. Ao ser retomado, continua o que encontrou na pasta.
    writeFileSync(path.join(dir, 'codex'), `#!/usr/bin/env node
const fs=require('node:fs')
if(process.argv[2]==='login') process.exit(0)
const resumed=process.argv[3]==='resume'
const prompt=fs.readFileSync(0,'utf8')
fs.writeFileSync('chamada-'+(resumed?'retomada':'inicial'),JSON.stringify({args:process.argv.slice(2),prompt}))
console.log(JSON.stringify({type:'thread.started',thread_id:'${THREAD}'}))
const handle=prompt.match(/@([\\w.]+)/)[1]
const events=[{at:Date.now(),message:'Assistindo a @bia'}]
const save=(p)=>fs.writeFileSync('progress.json',JSON.stringify(p))
const base={platform:'tiktok',handle,likes:['@bia'],comments:[],searches:[],events,warning:''}
if(resumed||handle==='julia'){
  if(resumed) fs.copyFileSync('progress.json','recebido.json')
  save({...base,started:Date.now()-3*60000})
  fs.writeFileSync('result.json',JSON.stringify({handle,completed:true,notes:'ok',warning:'',videosWatched:2,videosPartial:0,confirmedLikes:1}))
}else{
  save({...base,started:Date.now()-40000,pending:{id:'teste'}})
  if(prompt.includes('"preferencias":"travar"')) setInterval(()=>{},500)
  else setTimeout(()=>{console.log(JSON.stringify({type:'turn.failed',error:{message:'limite de uso atingido'}}));process.exitCode=1},1200)
}
`, { mode: 0o700 })
    for (const handle of ['nina', 'julia', 'sofia']) ids.push(store.insertAccount(store.insertPersona(handle, ''), handle))
  })
  afterAll(() => {
    getDb().close()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true })
  })

  it('guarda o motivo da queda e continua a mesma conversa do Codex, sem repetir a conta pronta', async () => {
    const batch = await startBatch([ids[1]!, ids[0]!], 3, 'cair')
    await until(({ active }) => expect(active).toBe(false))
    const failed = latestBatch()!
    expect(failed.jobs.map(({ status }) => status)).toEqual(['done', 'failed'])
    expect(failed.jobs[1]!.detail).toBe('O GPT parou: limite de uso atingido')
    expect(failed.resumable).toBe(true)
    const elapsed = failed.jobs[1]!.progress!.elapsed!
    expect(elapsed).toBeGreaterThanOrEqual(40)
    expect(elapsed).toBeLessThan(50)

    await resumeBatch(batch.id)
    await until(({ active }) => expect(active).toBe(false))
    expect(latestBatch()).toMatchObject({ resumable: false, jobs: [{ status: 'done' }, { status: 'done' }] })
    const call = JSON.parse(readFileSync(file(batch, 1, 'chamada-retomada'), 'utf8'))
    expect(call.args.slice(0, 2)).toEqual(['exec', 'resume'])
    expect(call.args.at(-2)).toBe(THREAD)
    expect(call.prompt).toContain('continua agora')
    // A ponte só religa o relógio depois de conferir o perfil, e a sugestão antiga já venceu.
    const received = JSON.parse(readFileSync(file(batch, 1, 'recebido.json'), 'utf8'))
    expect(received).toMatchObject({ started: 0, elapsed, likes: ['@bia'] })
    expect(received.pending).toBeUndefined()
    expect(existsSync(file(batch, 0, 'chamada-retomada'))).toBe(false)
    expect(store.listWarmupSessions()).toHaveLength(2)
    await expect(resumeBatch(batch.id)).rejects.toThrow('não pode ser retomada')
  }, 20_000)

  it('mostra o log de cada conta só para o painel', async () => {
    const id = latestBatch()!.jobs[1]!.id
    const see = (job: string, site = 'same-origin'): Response | Promise<Response> =>
      app.request(`http://127.0.0.1:4477/api/iphone/log/${job}`, { headers: { host: '127.0.0.1:4477', 'sec-fetch-site': site } })
    expect(await (await see(id)).json()).toEqual({ entries: [{ at: expect.any(Number), kind: 'error', text: 'limite de uso atingido' }] })
    expect((await see(id, 'cross-site')).status).toBe(403)
    expect((await see('..%2F..%2Fugc.db')).status).toBe(400)
  })

  it('percebe que a fila morreu, encerra o Codex que sobrou e retoma', async () => {
    const batch = await startBatch([ids[2]!], 3, 'travar')
    await until(({ jobs, pid }) => { expect(pid).toBeGreaterThan(0); expect(jobs[0]!.progress?.started).toBeGreaterThan(0) })
    const codex = Number(readFileSync(file(batch, 0, 'codex.pid'), 'utf8'))
    const { pid } = latestBatch()!
    // Nem o painel nem o teste são o pai da fila.
    expect(pid).not.toBe(process.pid)
    process.kill(pid!, 'SIGKILL')
    await vi.waitFor(() => expect(running(pid!)).toBe(false))
    expect(running(codex)).toBe(true)
    getDb().prepare('UPDATE phone_batches SET heartbeat=? WHERE id=?').run(Date.now() - 31_000, batch.id)
    expect(latestBatch()).toMatchObject({ active: false, resumable: true, jobs: [{ status: 'stopped', detail: 'A execução parou sem aviso. Retome para continuar.' }] })

    // Duas abas pedem ao mesmo tempo, e só uma pode abrir a fila.
    const attempts = await Promise.allSettled([resumeBatch(batch.id), resumeBatch(batch.id)])
    expect(attempts.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected'])
    expect(attempts.find(({ status }) => status === 'rejected')).toMatchObject({ reason: { message: 'Esta fila não pode ser retomada.' } })
    expect(running(codex)).toBe(false)
    await until(({ active }) => expect(active).toBe(false))
    expect(latestBatch()!.jobs[0]!.status).toBe('done')
  }, 20_000)

  it('não toma por morta uma fila viva que ficou em silêncio', async () => {
    getDb().exec('DELETE FROM phone_batches')
    const payload = { ...latestBatch(), id: 'viva', pid: process.pid, active: true, jobs: [{ id: 'conta', accountId: 1, handle: 'nina', minutes: 3, status: 'queued', detail: '' }] }
    getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run('viva', Date.now() - 60_000, JSON.stringify(payload))
    expect(latestBatch()).toMatchObject({ active: true, resumable: false })
  })
})
