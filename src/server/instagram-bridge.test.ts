import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { expect, it, vi } from 'vitest'
import type { PhoneProgress } from '@/lib/iphone'

const button = (label: string): object => ({ role: 'button', label })
const profile = [button('Nina.Mae'), button('Editar perfil'), button('Reels')]
const reel = [
  { role: 'text', label: 'Reel de bia.' }, button('Post de bia'), button('Foto do perfil de bia'),
  button('Curtir'), button('Comentar'), { role: 'text', label: 'A cômoda' },
]
const suggestion = { autor: '@bia', legenda: 'A cômoda', comentario: 'E as meias?' }

interface InstagramBridge {
  call: (name: string, args?: object) => Promise<boolean>
  read: () => Promise<{ saidas: string[] }>
  progress: () => PhoneProgress
  decide: (decision: 'approve' | 'skip') => Promise<void>
  screen: (elements: object[], apps?: { bundle_id: string }[]) => void
  pendingRead: (until?: 'request' | 'reask' | 'expired' | 'never') => void
  focusComment: (field: object) => void
  calls: () => string
  end: () => void
  close: () => void
}

// Executa o servidor MCP de verdade. Só o aparelho é simulado. Cada toque muda a próxima leitura.
const bridge = (handle = 'nina.mae'): InstagramBridge => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-instagram-'))
  const file = (name: string): string => path.join(dir, name)
  const write = (name: string, value: string): void => writeFileSync(file(name), value)
  const state = (elements: object[], apps = [{ bundle_id: 'com.burbn.instagram' }]): string =>
    JSON.stringify({ ok: true, apps, elements })
  const field = { role: 'text_view', label: 'Adicione um comentário...' }
  write('liked', state([{ role: 'text', label: 'Reel de bia.' }, { ...button('Curtidos'), selected: true }, button('Comentar'), { role: 'text', label: 'A cômoda' }]))
  write('comments', state([field]))
  write('focused', state([{ ...field, focused: true }]))
  write('draft', state([{ ...field, value: suggestion.comentario }, button('Publicar')]))
  write('posted', state([field, { role: 'text', label: suggestion.comentario }]))
  write('query', state([button('Voltar'), { role: 'text_field', value: 'enxoval de bebê' }, { role: 'key', label: 'buscar' }]))
  write('profile', state(profile))
  writeFileSync(file('iph'), `#!/bin/sh
echo "$@" >> calls
case "$1:$2" in
  read:*)
    if [ -f pending-read ]; then
      case "$(cat pending-read):$2" in
        expired:--request-id) touch end; rm pending-read ;;
        request:--request-id|reask:--reask) rm pending-read ;;
        *) echo '{"ok":true,"outcome":"pending","request_id":42}'; exit 3 ;;
      esac
    fi
    cat screen; exit ;;
  'swipe:207,558,207,856') cp profile screen ;;
  screenshot:*) echo image > screen.png ;;
  'tap:role=button label="Pular"') cp profile screen ;;
  'tap:role=button label="Curtir"') cp liked screen ;;
  'tap:role=button label="Comentar"') cp comments screen ;;
  'tap:role=text_view label="Adicione um comentário..."') cp focused screen; echo reask > pending-read ;;
  'tap:role=button label="Publicar"') cp posted screen ;;
  'type:enxoval de bebê'|'type:outro tema')
    cp query screen
    echo '{"ok":false,"error":{"code":"type_not_verified"},"sent":true,"submit_sent":false}'
    exit 2 ;;
  'type:E as meias?')
    if [ -f pending-read ]; then
      echo '{"ok":false,"outcome":"pending","error":{"code":"ax_timeout","message":"still waiting for the accessibility tree"}}'
      exit 3
    fi
    cp draft screen; echo '{"ok":true,"value":"E as meias?"}'; exit ;;
esac
echo '{"ok":true}'`, { mode: 0o700 })
  write('clock.mjs', "import { existsSync } from 'node:fs'; const now = Date.now; Date.now = () => now() + (existsSync('end') ? 60000 : 0)")
  const child = spawn(process.execPath, ['--import', file('clock.mjs'), 'scripts/iphone-session.mjs', dir, handle, '1', 'instagram'], {
    env: { ...process.env, PATH: dir + ':' + process.env.PATH },
  })
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const request = async (name: string, args: object = {}): Promise<{ isError?: boolean; content: { text: string }[] }> => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) + '\n')
    const result = await output.next()
    if (result.done) throw Error('A ponte foi interrompida.')
    return JSON.parse(result.value).result
  }
  const call = async (name: string, args: object = {}): Promise<boolean> => !(await request(name, args)).isError
  const progress = (): PhoneProgress => JSON.parse(readFileSync(file('progress.json'), 'utf8'))
  const decide = async (decision: string): Promise<void> => {
    const pending = await vi.waitFor(() => {
      const id = progress().pending?.id
      expect(id).toBeTruthy()
      return id
    }, { timeout: 4000 })
    write('decision-' + pending, decision)
  }
  return {
    call, progress, decide,
    read: async () => JSON.parse((await request('ler')).content[0]!.text),
    screen: (els: object[], apps?: { bundle_id: string }[]): void => write('screen', state(els, apps)),
    pendingRead: (until = 'request'): void => write('pending-read', until),
    focusComment: (input: object): void => write('focused', state([input])),
    calls: (): string => readFileSync(file('calls'), 'utf8'),
    end: (): void => write('end', ''),
    close: (): void => {
      child.stdin.end()
      child.kill()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

it('pula a sincronização de contatos e confirma o perfil sem abrir os ajustes', async () => {
  const { call, screen, calls, read, close } = bridge()
  try {
    screen([
      { ...button('Pular'), frame: { x: 345, y: 48, w: 66, h: 44 } },
      { role: 'text', label: 'Encontre amigos mais rapidamente sincronizando os contatos do dispositivo' },
      button('Ir para Configurações'),
    ])
    expect((await read()).saidas).toEqual(['Pular'])
    expect(await call('tocar', { alvo: 'Ir para Configurações' })).toBe(false)
    expect(await call('tocar', { alvo: 'Pular' })).toBe(true)
    expect(await call('iniciar')).toBe(true)
    expect(calls().match(/^tap .*$/gm)).toEqual(['tap role=button label="Pular" --no-wait'])
  } finally {
    close()
  }
})

it('descobre saídas em uma tela nova e evita repetir por coordenadas um toque sem efeito', async () => {
  const { call, screen, calls, read, progress, close } = bridge()
  try {
    screen([
      { role: 'text', label: 'Conheça as novidades da semana' },
      { ...button('Agora não'), frame: { x: 300, y: 48, w: 100, h: 44 } },
      button('Pular'), button('Continuar'),
    ])
    expect((await read()).saidas).toEqual(['Agora não', 'Pular'])
    expect(await call('tocar', { alvo: 'Agora não' })).toBe(false)
    expect(await call('tocar', { alvo: '372,70' })).toBe(false)
    expect((await read()).saidas).toEqual(['Pular'])
    expect(await call('tocar', { alvo: 'Pular' })).toBe(true)
    expect((await read()).saidas).toEqual([])
    expect(progress().started).toBe(0)
    expect(progress().events.at(-1)?.message).toContain('A tela mudou')
    expect(calls().match(/^tap .*$/gm)).toEqual([
      'tap role=button label="Agora não" --no-wait', 'tap role=button label="Pular" --no-wait',
    ])
  } finally {
    close()
  }
})

it('não oferece dispensas sobre rascunho, seletor, controles incertos ou alerta', async () => {
  const { call, screen, calls, read, close } = bridge()
  try {
    for (const els of [
      [button('Pular'), button('Pular')],
      [{ ...button('Pular'), enabled: false }],
      [{ role: 'text', label: 'Pular' }],
      [button('Pular'), { role: 'text_view', label: 'Comentar', value: 'rascunho' }],
      [button('Pular'), button('Perfil do Instagram, outra')],
    ]) {
      screen(els)
      expect((await read()).saidas).toEqual([])
      expect(await call('tocar', { alvo: 'Pular' })).toBe(false)
    }
    screen([button('Pular'), button('Verificação de segurança')])
    expect(await call('tocar', { alvo: 'Pular' })).toBe(false)
    expect(calls()).not.toContain('tap ')
  } finally {
    close()
  }
})

it('aguarda a mesma leitura pendente do iph e confere o app antes de iniciar', async () => {
  const { call, screen, pendingRead, calls, close } = bridge()
  try {
    screen(profile, [{ bundle_id: 'com.zhiliaoapp.musically' }])
    pendingRead()
    expect(await call('iniciar')).toBe(false)
    screen(profile)
    pendingRead()
    expect(await call('iniciar')).toBe(true)
    expect(calls()).toBe('read\nread --request-id 42\n'.repeat(2))
  } finally {
    close()
  }
})

it('substitui uma leitura que continua pendente e confere a tela renovada', async () => {
  const { call, screen, pendingRead, calls, close } = bridge()
  try {
    screen(profile)
    pendingRead('reask')
    expect(await call('iniciar')).toBe(true)
    expect(calls()).toBe('read\nread --request-id 42\nread --reask\n')
  } finally {
    close()
  }
})

it('encerra uma leitura ainda pendente sem repetir ações nem tocar na tela', async () => {
  const { call, screen, pendingRead, calls, progress, close } = bridge()
  try {
    screen(profile)
    pendingRead('never')
    expect(await call('tocar', { alvo: 'Reels' })).toBe(false)
    expect(calls()).toBe('read\nread --request-id 42\nread --reask\n')
    expect(progress().issue?.kind).toBe('read_failed')
    pendingRead()
    expect(await call('ler')).toBe(true)
    expect(progress().issue).toBeUndefined()
  } finally {
    close()
  }
})

it.each(['proximo', 'assistir', 'buscar'])('cancela %s se o tempo acabar durante uma leitura pendente', async (tool) => {
  const { call, screen, pendingRead, calls, progress, close } = bridge()
  try {
    screen(profile)
    expect(await call('iniciar')).toBe(true)
    screen(tool === 'buscar' ? [{ role: 'search_field', label: 'Pesquisar' }] : reel)
    pendingRead('expired')
    const args = tool === 'buscar' ? { tema: 'enxoval' } : tool === 'assistir' ? { segundos: 1 } : {}
    expect(await call(tool, args)).toBe(false)
    expect(calls()).not.toMatch(/swipe|type |tap /)
    expect(progress()).toMatchObject({ videos: [], searches: [] })
  } finally {
    close()
  }
})

const intro = [
  { role: 'application', label: 'Instagram', frame: { x: 0, y: 0, w: 414, h: 896 } },
  { role: 'text', label: 'Apresentamos a Meta AI', frame: { x: 71, y: 610, w: 273, h: 29 } },
  { role: 'text', label: 'Ao usar a Meta AI, você concorda com os Termos da IA. Saiba mais.' },
  { ...button('Continuar'), frame: { x: 8, y: 802, w: 398, h: 44 } },
]

it.each(['ler', 'ver'])('dispensa a apresentação da Meta AI ao chamar %s sem aceitar os termos', async (tool) => {
  const { call, screen, calls, progress, close } = bridge()
  try {
    if (tool === 'ver') {
      screen(profile)
      expect(await call('iniciar')).toBe(true)
    }
    screen(intro)
    expect(await call('tocar', { alvo: 'Continuar' })).toBe(false)
    expect(await call(tool)).toBe(true)
    expect(calls()).toContain('swipe 207,558,207,856 --duration 220\nread')
    expect(calls()).not.toContain('tap ')
    expect(progress().warning).toBe('')
    expect(await call('iniciar')).toBe(true)
  } finally {
    close()
  }
})

it('não arrasta em uma tela parecida ou com bloqueio de segurança', async () => {
  const { call, screen, calls, progress, close } = bridge()
  try {
    screen(intro.slice(0, 2))
    await call('ler')
    screen([...intro, button('Verificação de segurança')])
    expect(await call('ler')).toBe(false)
    expect(progress().warning).toBe('Verificação de segurança')
    expect(calls()).not.toMatch(/swipe|tap /)
  } finally {
    close()
  }
})

it('não arrasta a apresentação da Meta AI sem posições válidas nem sobre outro app', async () => {
  const { call, screen, calls, close } = bridge()
  try {
    screen(intro, [{ bundle_id: 'com.zhiliaoapp.musically' }])
    expect(await call('ler')).toBe(false)
    for (const frame of [undefined, {}, { x: 0, y: 850, w: 414, h: 44 }]) {
      screen([...intro.slice(0, -1), { ...button('Continuar'), frame }])
      expect(await call('ler')).toBe(false)
    }
    expect(calls()).not.toMatch(/swipe|tap /)
  } finally {
    close()
  }
})

it('interrompe a leitura se a apresentação da Meta AI permanecer após o gesto', async () => {
  const { call, screen, calls, close } = bridge()
  try {
    screen([{ role: 'application', frame: { x: 0, y: 0, w: 412, h: 896 } }, ...intro.slice(1)])
    expect(await call('ver')).toBe(false)
    expect(calls().trim().split('\n')).toEqual(['read', 'swipe 206,558,206,856 --duration 220', 'read'])
    expect(await call('iniciar')).toBe(false)
  } finally {
    close()
  }
})

// Mesmos rótulos, seleção e posições da leitura do iph em um iPhone de 414 × 896 pontos.
const accountRow = (handle: string, y: number, notice = ''): object => ({
  role: 'button', label: 'Perfil do Instagram, ' + handle + (notice ? ', ' + notice : ''), frame: { x: 16, y, w: 382, h: 64 },
})
const picker = [
  { role: 'application', label: 'Instagram', frame: { x: 0, y: 0, w: 414, h: 896 } },
  button('Fechar'),
  { ...accountRow('julia.organizada', 545), selected: true },
  accountRow('sofiaexemplo', 609),
  accountRow('claraexemplo', 673),
  button('Adicionar Instagram'),
  button('Ir para as configurações da Conta Meta'),
]

it.each(['Perfil do Instagram, sofiaexemplo', '140,641'])('seleciona só a conta solicitada por %s e exige confirmação no perfil', async (alvo) => {
  const { call, screen, calls, close } = bridge('sofiaexemplo')
  try {
    screen(picker)
    expect(await call('iniciar')).toBe(false)
    expect(await call('tocar', { alvo })).toBe(true)
    expect(calls()).toContain('tap role=button label="Perfil do Instagram, sofiaexemplo"')
    expect(await call('iniciar')).toBe(false)
    screen([button('julia.organizada'), button('Editar perfil')])
    expect(await call('iniciar')).toBe(false)
    screen([button('sofiaexemplo'), button('Editar perfil')])
    expect(await call('iniciar')).toBe(true)
    screen(picker)
    expect(await call('tocar', { alvo })).toBe(false)
    expect(await call('tocar', { alvo: 'Fechar' })).toBe(true)
  } finally {
    close()
  }
})

const julia = 'julia.organizada'
const notice = '1 pessoa começou a seguir'
const shortLabel = 'Perfil do Instagram, ' + julia
const fullLabel = shortLabel + ', ' + notice

it.each([fullLabel, shortLabel, '@' + julia, '140,641'])('encontra o @ antes da notificação do Instagram ao tocar em %s', async (alvo) => {
  const { call, screen, calls, close } = bridge(julia)
  try {
    const menu = [
      { ...accountRow('sofiaexemplo', 545), selected: true },
      accountRow(julia, 609, notice),
      accountRow('claraexemplo', 673),
    ]
    screen(menu)
    expect(await call('tocar', { alvo })).toBe(true)
    expect(calls()).toContain('tap role=button label="' + fullLabel + '" --no-wait')
    expect(await call('iniciar')).toBe(false)
    screen([button(julia), button('Editar'), button('Compartilhar perfil')])
    expect(await call('iniciar')).toBe(true)
    screen(menu)
    expect(await call('tocar', { alvo })).toBe(false)
    expect(calls().match(/^tap /gm)).toHaveLength(1)
  } finally {
    close()
  }
})

it('usa o botão atual se a notificação mudou entre a leitura e o toque', async () => {
  const { call, screen, calls, close } = bridge(julia)
  try {
    screen([accountRow(julia, 609, notice)])
    expect(await call('ler')).toBe(true)
    screen([button('Instagram profile, @Julia.Organizada, 2 new notifications')])
    expect(await call('tocar', { alvo: fullLabel })).toBe(true)
    expect(calls()).toContain('tap role=button label="Instagram profile, @Julia.Organizada, 2 new notifications"')
  } finally {
    close()
  }
})

it('recusa prefixos, menções em avisos, contas duplicadas e botões desabilitados', async () => {
  const { call, screen, calls, close } = bridge(julia)
  try {
    for (const menu of [
      [accountRow(julia + '2', 609, notice)],
      [accountRow('outra', 609, '@' + julia + ' começou a seguir')],
      [accountRow(julia, 609), accountRow(julia, 673, notice)],
      [{ ...accountRow(julia, 609, notice), enabled: false }],
    ]) {
      screen(menu)
      for (const alvo of ['@' + julia, shortLabel, '140,641']) expect(await call('tocar', { alvo })).toBe(false)
    }
    expect(calls()).not.toContain('tap ')
  } finally {
    close()
  }
})

it('bloqueia outra conta, linhas ambíguas e as configurações no seletor do Instagram', async () => {
  const { call, screen, calls, close } = bridge('sofiaexemplo')
  try {
    screen(picker)
    for (const alvo of ['Perfil do Instagram, julia.organizada', '140,700', '140,609', 'Adicionar Instagram', 'Ir para as configurações da Conta Meta'])
      expect(await call('tocar', { alvo })).toBe(false)
    screen([accountRow('sofiaexemplo2', 609)])
    expect(await call('tocar', { alvo: '140,641' })).toBe(false)
    screen([...picker, accountRow('sofiaexemplo', 810)])
    expect(await call('tocar', { alvo: '140,641' })).toBe(false)
    expect(calls()).not.toContain('tap ')
  } finally {
    close()
  }
})

it('confirma o perfil com Editar e Compartilhar perfil e abre os Reels da barra inferior', async () => {
  const { call, screen, calls, progress, end, close } = bridge('sofiaexemplo')
  const header = { ...button('sofiaexemplo'), frame: { x: 119, y: 48, w: 176, h: 50 } }
  const edit = button('Editar')
  const share = button('Compartilhar perfil')
  const tabs = [
    { role: 'tab', label: 'Reels', frame: { x: 138, y: 278, w: 138, h: 44 } },
    { role: 'tab', label: 'Reels', frame: { x: 84, y: 813, w: 82, h: 49 } },
    { role: 'tab', label: 'Perfil', selected: true, frame: { x: 330, y: 813, w: 82, h: 49 } },
  ]
  const ownProfile = [header, edit, share, ...tabs]
  try {
    for (const els of [[header, edit], [header, share], [button('outra'), edit, share, button('Mudou para sofiaexemplo')], [...ownProfile, ...picker]]) {
      screen(els)
      expect(await call('iniciar')).toBe(false)
    }
    screen(ownProfile)
    expect(await call('iniciar')).toBe(true)
    expect(await call('tocar', { alvo: 'Reels' })).toBe(true)
    expect(calls()).toContain('tap 125,838 --no-wait')
    // Em um perfil comprido, a aba da grade rola até encostar na barra inferior. Vale a que está na altura de "Perfil".
    screen([header, edit, share, { role: 'tab', label: 'Reels', frame: { x: 131, y: 800, w: 131, h: 44 } }, ...tabs.slice(1)])
    expect(await call('tocar', { alvo: 'Reels' })).toBe(true)
    expect(calls().match(/^tap 125,838 --no-wait$/gm)).toHaveLength(2)
    // Duas abas na mesma altura continuam ambíguas.
    screen([header, edit, share, { role: 'tab', label: 'Reels', frame: { x: 200, y: 813, w: 82, h: 49 } }, ...tabs.slice(1)])
    expect(await call('tocar', { alvo: 'Reels' })).toBe(false)
    end()
    expect(await call('conferir')).toBe(true)
    expect(progress().verifiedAt).toEqual(expect.any(Number))
  } finally {
    close()
  }
})

it('abre o seletor pelo nome do topo quando a aba abaixo da bio repete o nome do perfil', async () => {
  const { call, read, screen, calls, close } = bridge('sofiaexemplo')
  const own = (name: string): object[] => [
    { ...button(name), frame: { x: 131, y: 29, w: 130, h: 109 } }, { role: 'tab', label: name, frame: { x: 40, y: 310, w: 53, h: 14 } },
    button('Editar'), button('Compartilhar perfil'), { role: 'tab', label: 'Perfil', frame: { x: 295, y: 770, w: 66, h: 60 } },
  ]
  try {
    screen(own('outraconta'))
    expect(await call('iniciar')).toBe(false)
    // Antes de iniciar, a conta errada pede a troca, e não o fim da sessão.
    expect(await read()).toMatchObject({ aviso: 'Este perfil não é o de @sofiaexemplo. A sessão ainda não começou, então isso não é motivo para parar: toque no nome do topo para abrir o seletor de contas e escolha "@sofiaexemplo".' })
    expect(await call('tocar', { alvo: 'outraconta' })).toBe(true)
    expect(calls().match(/^tap .*$/gm)).toEqual(['tap role=button label="outraconta" --no-wait'])
    // A aba sozinha não abre o seletor.
    screen(own('outraconta').slice(1))
    expect(await call('tocar', { alvo: 'outraconta' })).toBe(false)
    screen(own('sofiaexemplo'))
    expect(await read()).not.toHaveProperty('aviso')
    expect(await call('iniciar')).toBe(true)
    expect(await call('tocar', { alvo: 'sofiaexemplo' })).toBe(false)
    expect(calls().match(/^tap .*$/gm)).toHaveLength(1)
  } finally {
    close()
  }
})

it('reconfere a pesquisa antes de enviar e só abre um resultado que tem contador de visualizações', async () => {
  const { call, screen, calls, progress, close } = bridge()
  const search = [button('Voltar'), { role: 'text_field' }, { role: 'text', label: 'Pesquisar com a Meta AI' }, { role: 'key', label: 'buscar' }]
  try {
    screen(profile)
    expect(await call('iniciar')).toBe(true)
    screen(search)
    expect(await call('buscar', { tema: 'outro tema' })).toBe(false)
    expect(calls()).not.toContain('tap role=key')
    screen(search)
    expect(await call('buscar', { tema: 'enxoval de bebê' })).toBe(true)
    expect(calls()).toContain('tap role=key label="buscar"')
    expect(progress().searches).toEqual(['enxoval de bebê'])
    const results = [
      { role: 'search_field', label: 'Pesquisar com a Meta AI', value: 'enxoval de bebê' },
      { role: 'text', label: 'Posts' },
      { role: 'other', frame: { x: 0, y: 496, w: 206, h: 275 } },
    ]
    screen(results)
    expect(await call('tocar', { alvo: '92,610' })).toBe(false)
    screen([...results, { role: 'text', label: '309 mil', frame: { x: 21, y: 751, w: 176, h: 14 } }])
    expect(await call('tocar', { alvo: '92,610' })).toBe(true)
    // Para alguns temas o resumo ocupa o lugar do título "Posts".
    screen([
      { role: 'search_field', label: 'Pesquisar com a Meta AI', value: 'organização da cômoda do bebê' },
      { role: 'tab', label: 'Para você' }, { role: 'tab', label: 'Perfis' },
      { role: 'other', frame: { x: 0, y: 540.3, w: 206.5, h: 275.3 } },
      { role: 'text', label: '1,8 mi', frame: { x: 21.5, y: 795.7, w: 179.5, h: 14.5 } },
    ])
    expect(await call('tocar', { alvo: '103,678' })).toBe(true)
    screen([...results, button('Vídeo de ana')])
    expect(await call('tocar', { alvo: 'Vídeo de ana' })).toBe(true)
  } finally {
    close()
  }
})

it('fecha a folha de comentários pela alça e preserva rascunhos', async () => {
  const { call, screen, calls, close } = bridge()
  const sheet = [
    { role: 'application', label: 'Instagram', frame: { x: 0, y: 0, w: 414, h: 896 } },
    { role: 'text', label: 'ana disse Quero. Comentou 6 dias atrás.', frame: { x: 0, y: 383.5, w: 414, h: 67 } },
    { role: 'text', label: 'Deixe um comentário para bia' },
  ]
  const field = { role: 'text_field', label: 'Adicionar um comentário' }
  try {
    screen([...sheet, { ...field, value: 'rascunho' }])
    expect(await call('tocar', { alvo: 'Fechar' })).toBe(false)
    expect(calls()).not.toContain('swipe')
    screen([...sheet, field])
    expect(await call('tocar', { alvo: 'Fechar comentários' })).toBe(true)
    expect(calls()).toContain('swipe 207,374,207,784 --duration 220')
    expect(calls()).not.toContain('tap ')
  } finally {
    close()
  }
})

it('confere foco, perfil, Reel, curtida, decisão e perfil final no Instagram', async () => {
  const { call, screen, progress, decide, calls, end, close } = bridge()
  try {
    expect(await call('abrir', { reiniciar: false })).toBe(true)
    expect(calls()).toContain('launch com.burbn.instagram')
    screen(profile, [{ bundle_id: 'com.zhiliaoapp.musically' }, { bundle_id: 'com.burbn.instagram' }])
    expect(await call('iniciar')).toBe(false)
    screen([button('outra'), button('Editar perfil'), { role: 'text', label: '@nina.mae', frame: { y: 280 } }])
    expect(await call('iniciar')).toBe(false)
    screen(profile)
    expect(await call('iniciar')).toBe(true)
    expect(await call('conferir')).toBe(false)
    expect(await call('tocar', { alvo: 'Nina.Mae' })).toBe(false)
    expect(await call('tocar', { alvo: 'Reels' })).toBe(true)
    screen([{ role: 'text_view', label: 'Adicione um comentário...' }])
    expect(await call('buscar', { tema: 'teste' })).toBe(false)
    screen([{ role: 'search_field', label: 'Pesquisar' }])
    expect(await call('buscar', { tema: 'enxoval' })).toBe(true)
    screen([...reel, button('Seguir'), button('Publicar'), button('Compartilhar')])
    for (const alvo of ['Curtir', 'Seguir', 'Publicar', 'Compartilhar', '10,20'])
      expect(await call('tocar', { alvo })).toBe(false)
    expect(await call('curtir', { autor: '@bia' })).toBe(false)
    expect(await call('assistir', { segundos: 55 })).toBe(false)
    expect(progress().videos).toHaveLength(0)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    expect(await call('curtir', { autor: '@outra' })).toBe(false)
    expect(await call('curtir', { autor: '@bia' })).toBe(true)
    expect(await call('curtir', { autor: '@bia' })).toBe(false)
    const skipped = call('comentar', suggestion)
    await decide('skip')
    expect(await skipped).toBe(true)
    expect(calls()).not.toContain(suggestion.comentario)
    const accepted = call('comentar', suggestion)
    await decide('approve')
    expect(await accepted).toBe(true)
    expect(calls()).toContain('read --reask\ntype E as meias?')
    expect(calls().match(/type E as meias/g)).toHaveLength(1)
    expect(calls()).toContain('tap role=button label="Publicar"')
    end()
    screen(profile)
    expect(await call('conferir')).toBe(true)
    expect(progress()).toMatchObject({
      platform: 'instagram', handle: 'nina.mae', verifiedAt: expect.any(Number),
      searches: ['enxoval'], likes: ['@bia'], comments: [{ posted: false }, { posted: true }],
    })
  } finally {
    close()
  }
}, 20000)

it.each([
  { motivo: 'surgiu um rascunho', campo: { label: 'Adicionar um comentário', focused: true, value: 'Já escrevi aqui' } },
  { motivo: 'o campo perdeu o foco', campo: { label: 'Adicionar um comentário', focused: false } },
  { motivo: 'a conta mudou', campo: { label: 'Comentar como @outra', focused: true } },
])('não digita o comentário aprovado se $motivo ao abrir o teclado', async ({ campo }) => {
  const { call, screen, decide, focusComment, calls, close } = bridge()
  try {
    screen(profile)
    expect(await call('iniciar')).toBe(true)
    screen(reel)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    focusComment({ role: 'text_field', ...campo })
    const comment = call('comentar', suggestion)
    await decide('approve')
    expect(await comment).toBe(false)
    expect(calls()).not.toMatch(/type |label="Publicar"/)
  } finally {
    close()
  }
}, 10000)

it('não confunde fotos com Reels nem envia um comentário aprovado se a legenda mudou', async () => {
  const { call, screen, decide, progress, calls, close } = bridge()
  try {
    screen(profile)
    expect(await call('iniciar')).toBe(true)
    screen([button('Foto do perfil de bia'), button('Curtir'), button('Comentar')])
    expect(await call('assistir', { segundos: 1 })).toBe(false)
    screen(reel)
    expect(await call('assistir', { segundos: 1 })).toBe(true)
    const comment = call('comentar', suggestion)
    await vi.waitFor(() => expect(progress().pending).toBeDefined(), { timeout: 4000 })
    screen([button('Reel de bia'), button('Curtir'), button('Comentar'), { role: 'text', label: 'Outra legenda' }])
    await decide('approve')
    expect(await comment).toBe(false)
    expect(calls()).not.toContain('type ')
  } finally {
    close()
  }
}, 10000)

it('interrompe a navegação quando o perfil muda ou o Instagram restringe a conta', async () => {
  for (const next of [[button('outra'), button('Editar perfil')], [button('Tente novamente mais tarde')]]) {
    const { screen, call, close } = bridge()
    try {
      screen(profile)
      expect(await call('iniciar')).toBe(true)
      screen(next)
      expect(await call('ler')).toBe(false)
      screen(profile)
      expect(await call('proximo')).toBe(false)
    } finally {
      close()
    }
  }
})
