import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { it, expect, vi } from 'vitest'

interface TikTokProfileBridge {
  file: (name: string) => string
  call: (name: string, alvo?: string) => Promise<unknown>
  screen: (...labels: string[]) => void
  close: () => void
}

const profileBridge = (handle: string, minutes: number): TikTokProfileBridge => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-bridge-'))
  const file = (name: string): string => path.join(dir, name)
  const screen = (...labels: string[]): string => JSON.stringify({
    ok: true, apps: [{ name: 'TikTok' }], elements: labels.map((label) => ({ role: label.startsWith('@') ? 'text' : 'button', label })),
  })
  writeFileSync(file('profile'), screen('Mudar de conta', '@' + handle))
  writeFileSync(file('iph'), `#!/bin/sh
echo "$@" >> calls
case "$1:$2" in
  read:*) cat screen; exit ;;
  launch:*) case "$3" in --restart) echo '{"ok":false,"error":{"message":"CoreDevice"}}'; exit 1 ;; esac ;;
  'tap:role=button label="Agora não"') cp profile screen ;;
esac
echo '{"ok":true}'`, { mode: 0o700 })
  const child = spawn(process.execPath, ['scripts/iphone-session.mjs', dir, handle, String(minutes)], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH },
  })
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const call = async (name: string, alvo?: string): Promise<unknown> => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { alvo, reiniciar: name === 'abrir' } } }) + '\n')
    const response = await output.next()
    if (response.done) throw Error('A ponte foi interrompida.')
    return JSON.parse(JSON.parse(response.value).result.content[0].text)
  }
  return {
    call, file,
    screen: (...labels) => writeFileSync(file('screen'), screen(...labels)),
    close: () => {
      child.stdin.end()
      child.kill()
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
    },
  }
}

it('recusa permissões no TikTok e relê o perfil depois de dispensar a janela', async () => {
  const { call, file, screen, close } = profileBridge('nina', 3)
  try {
    screen('Ativar notificações', 'Permitir', 'Agora não')
    expect(await call('ler')).toMatchObject({ saidas: ['Agora não'] })
    expect(await call('tocar', 'Permitir')).toContain('permissões')
    expect(await call('tocar', 'Ativar notificações')).toContain('permissões')
    expect(await call('tocar', 'Agora não')).toMatchObject({ saidas: [], segundosRestantes: null })
    expect(await call('iniciar')).toMatchObject({ segundosRestantes: 180 })
    expect(readFileSync(file('calls'), 'utf8').match(/^tap .*$/gm)).toEqual(['tap role=button label="Agora não" --no-wait'])
  } finally {
    close()
  }
})

it('reconhece o perfil da Clara sem o botão Mudar de conta, mas não o feed, a bio ou outra conta', async () => {
  const handle = 'clara.dicas.de.c'
  const { call, file, screen, close } = profileBridge(handle, 11)
  const header = ['Editar', 'Profile view. 0 visualizações do perfil.', 'Encontrar pessoas', 'Menu',
    'Clara Dicas de Casa', 'Clara Dicas de Casa, Foto de perfil,']
  const stats = ['0, Seguindo,', '0, Seguidores,', '0, Curtidas,']
  const tabs = ['Publicações', 'Privado', 'Favoritos', 'Curtido']
  const username = '@' + handle
  try {
    screen('feedcells', username, 'Curtir vídeo', 'Para você')
    expect(await call('iniciar')).toContain('Abra o perfil')
    screen('Editar', username)
    expect(await call('iniciar')).toContain('não confirmou')
    expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).issue.kind).toBe('profile_unconfirmed')
    screen(...header, ...stats, username, ...tabs)
    expect(await call('iniciar')).toContain('cabeçalho')
    screen(...header, '@outra', username, ...stats, ...tabs)
    expect(await call('iniciar')).toContain('cabeçalho')
    screen(...header, '@outra', ...stats, username, ...tabs)
    expect(await call('iniciar')).toContain('Encontrei @outra')
    expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).issue.kind).toBe('profile_mismatch')
    expect(await call('tempo')).toMatchObject({ segundosRestantes: null })
    screen(...header, username, ...stats, 'Plus', 'Add biografia · Minha conta é sobre…', ...tabs)
    expect(await call('iniciar')).toMatchObject({ segundosRestantes: 660 })
    expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).issue).toBeUndefined()
    screen(...header, '@outra', ...stats, ...tabs)
    expect(await call('ler')).toContain('@outra')
    expect(existsSync(file('stop'))).toBe(true)
  } finally {
    close()
  }
})

it('confere perfil, reprodução, autor, aprovação e alerta no processo real da ponte', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-bridge-'))
  const file = (name: string): string => path.join(dir, name)
  writeFileSync(
    file('iph'),
    `#!/usr/bin/env node
const fs=require('node:fs')
const args=process.argv.slice(2)
fs.appendFileSync('calls',JSON.stringify(args)+'\\n')
console.log(JSON.stringify({ok:true,apps:[{name:'TikTok'}],elements:JSON.parse(fs.readFileSync('screen','utf8'))}))`,
    { mode: 0o700 },
  )
  const child = spawn(process.execPath, ['scripts/iphone-session.mjs', dir, 'nina', '12'], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH },
  })
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const call = async (name: string, args: object = {}): Promise<boolean> => {
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) + '\n',
    )
    const result = await output.next()
    return !JSON.parse(result.value!).result.isError
  }
  const screen = (...labels: string[]): void =>
    writeFileSync(
      file('screen'),
      JSON.stringify(labels.map((label) => ({ label, role: label === 'campo' ? 'text_field' : 'button' }))),
    )
  try {
    screen('Mudar de conta', '@outra')
    expect(await call('iniciar')).toBe(false)
    screen('Mudar de conta', '@nina')
    expect(await call('iniciar')).toBe(true)
    screen('@bia', 'Curtir vídeo', 'Cômoda', 'campo')
    expect(await call('curtir', { autor: '@bia' })).toBe(false)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).videos).toEqual([{ author: '@bia', seconds: 2 }])
    expect(await call('curtir', { autor: '@outra' })).toBe(false)
    expect(await call('curtir', { autor: '@bia' })).toBe(true)
    expect(await call('curtir', { autor: '@bia' })).toBe(false)
    const suggestion = call('comentar', { autor: '@bia', legenda: 'Cômoda', comentario: 'E as meias?' })
    const pending = await vi.waitFor(() => {
      const id = JSON.parse(readFileSync(file('progress.json'), 'utf8')).pending?.id
      expect(id).toBeTruthy()
      return id
    }, { timeout: 30_000 })
    writeFileSync(file('decision-' + pending), 'skip')
    expect(await suggestion).toBe(true)
    expect(readFileSync(file('calls'), 'utf8')).not.toContain('E as meias?')
    expect(await call('proximo')).toBe(true)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).videos).toHaveLength(2)
    screen('Verificação de segurança')
    expect(await call('ler')).toBe(false)
    expect(await call('proximo')).toBe(false)
    expect(existsSync(file('progress.json'))).toBe(true)
  } finally {
    child.stdin.end()
    child.kill()
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}, 60_000)

it('retoma o relógio só depois de conferir o perfil e não repete a curtida pedida', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-bridge-'))
  const file = (name: string): string => path.join(dir, name)
  writeFileSync(
    file('iph'),
    `#!/usr/bin/env node
const fs=require('node:fs')
console.log(JSON.stringify({ok:true,apps:[{name:'TikTok'}],elements:JSON.parse(fs.readFileSync('screen','utf8'))}))`,
    { mode: 0o700 },
  )
  writeFileSync(file('progress.json'), JSON.stringify({
    started: 0, elapsed: 60, platform: 'tiktok', handle: 'nina', likes: [], comments: [], searches: ['mala'], videos: [{ author: '@bia', seconds: 60 }],
    events: [{ at: 1, message: 'Solicitando curtida em @bia' }], warning: '',
  }))
  const child = spawn(process.execPath, ['scripts/iphone-session.mjs', dir, 'nina', '2'], { env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH } })
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const call = async (name: string, args: object = {}): Promise<{ isError?: boolean; content: { text: string }[] }> => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) + '\n')
    return JSON.parse((await output.next()).value!).result
  }
  const show = (...labels: string[]): void => writeFileSync(file('screen'), JSON.stringify(labels.map((label) => ({ label, role: 'button' }))))
  try {
    show('@bia', 'Curtir vídeo')
    expect((await call('assistir', { segundos: 1 })).isError).toBe(true)
    show('Mudar de conta', '@nina')
    expect(JSON.parse((await call('iniciar')).content[0]!.text).segundosRestantes).toBe(60)
    show('@bia', 'Curtir vídeo')
    expect((await call('assistir', { segundos: 1 })).isError).toBeUndefined()
    expect((await call('curtir', { autor: '@bia' })).isError).toBe(true)
    const saved = JSON.parse(readFileSync(file('progress.json'), 'utf8'))
    expect(saved.elapsed).toBeUndefined()
    expect(saved.searches).toEqual(['mala'])
    expect(saved.videos).toHaveLength(2)
    expect(saved.events.map(({ message }: { message: string }) => message)).toContain('Perfil confirmado. Sessão retomada.')
  } finally {
    child.stdin.end()
    child.kill()
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
  }
}, 60_000)

it('não trata legenda, som ou comentário como alerta, mas para em um aviso do TikTok', async () => {
  const handle = 'nina.organiza12'
  const { call, file, screen, close } = profileBridge(handle, 3)
  try {
    screen('feedcells', 'Depois de muitas tentativas, nosso positivo chegou', 'Vocês passam no captcha? #maternidade',
      'Som Conta suspensa', '@bia tive que fazer login de novo')
    expect(await call('ler')).toMatchObject({ conta: handle })
    expect(existsSync(file('progress.json'))).toBe(false)
    screen('Muitas tentativas. Tente novamente mais tarde.')
    expect(await call('ler')).toContain('Muitas tentativas')
  } finally {
    close()
  }
})

it('reconhece um alerta que cita a própria conta', async () => {
  const { call, screen, close } = profileBridge('nina', 3)
  try {
    screen('Conta suspensa: @nina')
    expect(await call('ler')).toContain('Conta suspensa')
  } finally {
    close()
  }
})

it('reabre o TikTok quando o iPhone fecha o app e recusa o reinício', async () => {
  const { call, file, close } = profileBridge('nina', 3)
  try {
    expect(await call('abrir')).toMatchObject({ conta: 'nina' })
    expect(readFileSync(file('calls'), 'utf8').match(/^launch .*$/gm)).toEqual([
      'launch com.zhiliaoapp.musically --restart', 'launch com.zhiliaoapp.musically',
    ])
  } finally {
    close()
  }
})
