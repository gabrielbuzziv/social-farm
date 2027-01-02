// Ponte MCP privada de uma única execução. A IA não recebe um terminal.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, renameSync, existsSync, statSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { systems } from '../src/lib/device.ts'
import { platforms } from '../src/lib/platform.ts'
import { deviceCommand } from '../src/server/device-command.ts'
import { dismissalOptions, isAlert, isContent, isDismissal, requiresConsent, screenKey } from './iphone-navigation.mjs'
import * as ig from './instagram.mjs'
import * as tiktok from './tiktok.mjs'

const [directory, handle, duration, platform = 'tiktok', system = 'ios', serial = ''] = process.argv.slice(2)
if (!Object.hasOwn(platforms, platform)) throw Error('Rede desconhecida.')
if (!Object.hasOwn(systems, system)) throw Error('Aparelho desconhecido.')
const { [system]: bundle, name: app } = platforms[platform]
const instagram = platform === 'instagram'
const android = system === 'android'
const device = deviceCommand({ system, serial: serial || null }, import.meta.dirname)
process.chdir(directory)
// A fila usa este número para encerrar a ponte se a IA cair.
writeFileSync('ponte.pid', String(process.pid))
const progress = { started: 0, platform, handle, likes: [], comments: [], searches: [], videos: [], events: [], warning: '' }
// Ao retomar, a fila deixa aqui o que já foi feito.
if (existsSync('progress.json')) {
  const previous = JSON.parse(readFileSync('progress.json', 'utf8'))
  if ((previous.platform ?? 'tiktok') !== platform || previous.handle !== handle)
    throw Error('O progresso salvo pertence a outra conta.')
  Object.assign(progress, previous)
}
const save = (message) => {
  if (message) progress.events.push({ at: Date.now(), message })
  writeFileSync('progress.tmp', JSON.stringify(progress))
  renameSync('progress.tmp', 'progress.json')
}
const check = () => {
  if (existsSync('lease') && Date.now() - statSync('lease').mtimeMs > 60000) throw Error('A fila foi encerrada.')
  if (existsSync('stop') || progress.warning) throw Error(progress.warning || 'Execução interrompida.')
}
const fail = (issue) => {
  // A fila registra a tentativa com esse motivo. Cada chamada já fica no log do agente.
  progress.issue = { ...issue, at: Date.now() }
  save()
  throw Error(issue.message)
}
const readTimeout = () => fail({
  kind: 'read_failed', message: `A tela não respondeu. Use abrir(false) uma vez e leia de novo o ${app} antes de tocar.`,
})
const runIph = (...args) => {
  check()
  let result
  try {
    // O iph pode levar 30 s para confirmar o gesto de fechar uma janela do Instagram.
    // No Android, digitar envolve ler a tela antes e depois.
    const timeout = args[0] === 'swipe' || (android && args[0] === 'type') ? 40_000 : 30_000
    result = JSON.parse(execFileSync(device.file, [...device.args, ...args], { encoding: 'utf8', timeout, maxBuffer: 4e6 }))
  } catch (error) {
    if (args[0] === 'read' && error.code === 'ETIMEDOUT') readTimeout()
    if (!error.stdout) throw Error(`Falha ao chamar o ${systems[system].name}. Confira o cabo e o desbloqueio.`)
    result = JSON.parse(error.stdout)
    if (error.status === 3 && args[0] === 'read') result.outcome = 'pending'
  }
  return result
}
const checked = (result) => {
  if (!result.ok) throw Error(result.error?.message || 'Resultado incerto. Leia a tela antes de continuar.')
  return result
}
const iph = (...args) => checked(runIph(...args))
// Uma leitura pendente não informa qual app está em foco. Aguarde a mesma solicitação
// e, se ela travar, peça uma nova árvore uma única vez. Nunca repita o toque anterior.
const readScreen = () => {
  let state = runIph('read')
  if (state.outcome === 'pending' && state.request_id != null)
    state = runIph('read', '--request-id', String(state.request_id))
  if (state.outcome === 'pending') state = runIph('read', '--reask')
  if (state.outcome === 'pending' || state.error?.code === 'ax_timeout') readTimeout()
  return checked(state)
}
const profile = (els) => {
  if (!instagram) return tiktok.profile(els, handle, android)
  const onProfile = ig.onProfile(els)
  if (ig.matchesProfile(els, handle)) return { onProfile }
  const issue = onProfile
    ? { kind: 'profile_mismatch', message: `O cabeçalho do Instagram não corresponde a @${handle}.` }
    : { kind: 'profile_unconfirmed', message: `Abra o perfil de @${handle} no Instagram antes de iniciar.` }
  return { onProfile, issue }
}
let size
const screen = (dismissIntro = false, recheck = false) => {
  const state = readScreen()
  size = state.screen
  if (progress.issue?.kind === 'read_failed') {
    delete progress.issue
    save()
  }
  const front = state.apps?.[0]
  if (front?.bundle_id ? front.bundle_id !== bundle : front?.name !== app)
    throw Error(`${app} fora de foco. Abra o ${app}.`)
  const els = state.elements || []
  const alert = els.find((e) => ((instagram && ig.isWarning(e)) || isAlert(e)) && !isContent(e, handle))
  if (alert) {
    progress.warning = alert.label.slice(0, 300)
    save(`Aviso do ${app}. Fila interrompida.`)
    throw Error(progress.warning)
  }
  const intro = instagram && ig.metaIntro(els)
  if (intro) {
    if (!dismissIntro || !intro.gesture) throw Error('A apresentação da Meta AI continua aberta. Use ler. Não aceite os termos.')
    watched = ''
    iph('swipe', intro.gesture, '--duration', '220')
    const after = screen()
    save('Apresentação da Meta AI fechada sem aceitar os termos.')
    return after
  }
  if (progress.started) {
    const { onProfile, issue } = profile(els)
    if (onProfile && issue?.kind === 'profile_mismatch') {
      // O cabeçalho pode estar carregando. Só uma segunda leitura igual encerra a sessão.
      if (!recheck) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800)
        return screen(dismissIntro, true)
      }
      writeFileSync('stop', '')
      fail(issue)
    }
  }
  return els
}
let watched = ''
const tools = []
const actions = {}
const string = { type: 'string', minLength: 1, maxLength: 300 }
const register = (name, description, properties, action) => {
  tools.push({
    name,
    description,
    inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  })
  actions[name] = action
}
const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const clock = () => ({
  conta: handle,
  rede: app,
  segundosRestantes: progress.started
    ? Math.max(0, Math.ceil(Number(duration) * 60 - (Date.now() - progress.started) / 1000))
    : null,
})
register('tempo', 'Tempo real restante na sessão.', {}, clock)
register(
  'abrir',
  instagram ? 'Abre apenas o Instagram. Use reiniciar=false.' : 'Abre somente o TikTok. Use reiniciar apenas para conferir curtidas.',
  { reiniciar: { type: 'boolean' } },
  async ({ reiniciar }) => {
    watched = ''
    const opened = runIph('launch', bundle, ...(reiniciar ? ['--restart'] : []))
    // Às vezes o iOS fecha o app e recusa a reabertura imediata. Abrir de novo é seguro.
    if (reiniciar && !opened.ok) {
      await wait(1500)
      iph('launch', bundle)
    } else checked(opened)
    save(reiniciar ? 'Conferindo curtidas' : 'Abrindo ' + app)
    return clock()
  },
)
const tried = new Map()
const exits = (els) => {
  if (instagram ? ig.isAccountPicker(els) : els.some((e) => e.label === 'Adicionar conta')) return []
  return dismissalOptions(els, tried)
}
// A lista de contas do TikTok no iPhone não aparece em ler. Sem aviso, a IA conclui que Mudar de conta não fez nada.
const switcher = !instagram && !android
const closeList = 'toque em "Mudar de conta" para fechar a lista'
const pickAccount = () => {
  const points = size?.width ? ` A tela mede ${Math.round(size.width)} por ${Math.round(size.height)} pontos.` : ''
  return `Use ver para achar ${handle} e toque uma vez no nome, pelo ponto x,y que a imagem mostrar, em pontos inteiros e não em fração da tela.${points} Não toque em Adicionar conta. Se ${handle} não estiver na lista, ${closeList} e pare.`
}
const accountList = (els) => switcher && tiktok.accountListOpen(els)
// Antes de iniciar, o perfil de outra conta não é motivo para parar: falta trocar de conta.
// Sem este aviso, a IA trata a diferença como divergência e encerra, ainda mais quando o botão não está na leitura.
const wrongAccountNotice = (els) => {
  if (progress.started || android) return {}
  const { onProfile, issue } = profile(els)
  if (!onProfile || issue?.kind !== 'profile_mismatch') return {}
  const start = `Este perfil não é o de @${handle}. A sessão ainda não começou, então isso não é motivo para parar: `
  return { aviso: start + (instagram
    ? `toque no nome do topo para abrir o seletor de contas e escolha "@${handle}".`
    : `use tocar com "Mudar de conta" para abrir a lista de contas${tiktok.switchPoint(els) ? ', mesmo sem esse botão na leitura' : ''}.`) }
}
const accountListNotice = (els) => {
  if (!accountList(els)) return wrongAccountNotice(els)
  if (progress.started) return { aviso: `A lista de contas está aberta e não aparece em ler. Não troque de conta durante a sessão: ${closeList} e leia de novo.` }
  if (!profile(els).issue) return { aviso: `A lista de contas está aberta e não aparece em ler. A conta já é @${handle}: ${closeList} e leia de novo.` }
  return { aviso: `A lista de contas está aberta, mas não aparece em ler. ${pickAccount()}` }
}
const describe = (els) => ({
  ...accountListNotice(els),
  saidas: exits(els).map((e) => e.label),
  tela: els.slice(0, 80).map((e) => {
    const value = e.value?.toString().slice(0, 100) ?? (instagram && e.selected ? 'selecionado' : null)
    return [e.role, e.label?.slice(0, 400), value, e.frame]
  }),
  ...clock(),
})
register('ler', `Lê a tela do ${app} em pontos. "saidas" lista botões de dispensa disponíveis para tocar pelo nome.`, {}, () =>
  describe(screen(true)))
register('ver', `Captura visual do ${app}. Coordenadas de toque em pontos, não pixels.`, {}, () => {
  screen(true)
  iph('screenshot', '-o', 'screen.png')
  return { content: [{ type: 'image', mimeType: 'image/png', data: readFileSync('screen.png', 'base64') }] }
})
register('iniciar', 'Confere o @ no perfil e inicia o relógio uma única vez.', {}, () => {
  const { issue } = profile(screen())
  if (issue) fail(issue)
  if (!progress.started) {
    delete progress.issue
    const elapsed = progress.elapsed
    delete progress.elapsed
    progress.started = Date.now() - (elapsed ?? 0) * 1000
    save(elapsed === undefined ? 'Perfil confirmado. Sessão iniciada.' : 'Perfil confirmado. Sessão retomada.')
  } else if (progress.issue) {
    delete progress.issue
    save()
  }
  return clock()
})
if (instagram) register('conferir', 'Após o tempo zerar, confirma novamente o perfil e informa as curtidas verificadas.', {}, () => {
  if (clock().segundosRestantes !== 0 || !ig.matchesProfile(screen(), handle)) throw Error('Volte ao perfil correto ao final da sessão.')
  progress.verifiedAt = Date.now()
  save('Perfil e curtidas conferidos.')
  return { ...clock(), confirmedLikes: progress.likes.length }
})
const tapControl = ({ role, label }) => {
  if (!label || /["\\\n\r]/.test(label)) throw Error('Controle não identificado.')
  iph('tap', `role=${role} label="${label}"`, '--no-wait')
}
const dismiss = async (els, hits) => {
  const controls = hits.filter((e) => ['button', 'link', 'tab'].includes(e.role))
  const button = controls.length === 1 && controls[0]
  if (!button || !exits(els).includes(button))
    throw Error('Saída ambígua, indisponível ou já tentada. Use ler e ver para escolher outro caminho.')
  const before = screenKey(els)
  tried.set(button.label, before)
  watched = ''
  save(`Tentando dispensar a tela com “${button.label}”.`)
  tapControl(button)
  await wait(450)
  const after = screen()
  if (screenKey(after) === before) {
    save(`A tela não mudou após “${button.label}”.`)
    throw Error('A tela não mudou. Não repita o toque por coordenadas. Use ler e ver para escolher outro caminho.')
  }
  save(`A tela mudou após “${button.label}”.`)
  return describe(after)
}
register(
  'tocar',
  'Toca em um rótulo literal ou ponto x,y para navegação. Para dispensar uma tela opcional, escolha um rótulo de saidas. Não use para curtir nem enviar.' +
    (instagram ? ' No seletor de contas, use somente @' + handle + ' ou Fechar.' : '') +
    (android ? ' Se não houver um botão de voltar com nome, "Voltar" usa o do Android.' : ''),
  { alvo: string },
  ({ alvo }) => {
    const els = screen()
    const point = /^(\d+),(\d+)$/.exec(alvo)
    // O Android tem um botão de voltar do sistema. Ele fecha listas e comentários que não mostram um botão com nome.
    if (android && /^(?:fechar(?: comentários)?|voltar)$/i.test(alvo) && !els.some((e) => e.label === alvo)) {
      if (els.some((e) => e.role === 'text_field' && e.value))
        throw Error('Há um rascunho aberto. Confira a tela antes de voltar.')
      watched = ''
      iph('button', 'back')
      return clock()
    }
    if (android && !instagram && progress.started && els.some((e) => e.label === 'Adicionar conta'))
      throw Error('Não troque de conta durante a sessão. Use Voltar.')
    if (instagram && /^(?:fechar(?: comentários)?|voltar|close(?: comments)?|back)$/i.test(alvo)) {
      const gesture = ig.dismissComments(els)
      if (gesture) {
        watched = ''
        iph('swipe', gesture, '--duration', '220')
        return clock()
      }
    }
    const hits = els.filter((e) => {
      const f = e.frame
      return point
        ? f && +point[1] >= f.x && +point[1] <= f.x + f.w && +point[2] >= f.y && +point[2] <= f.y + f.h
        : e.label === alvo || (instagram && ig.matchesAccountTarget(e, alvo))
    })
    // Com a lista aberta, o toque em Mudar de conta só fecha a lista, e um ponto escolheria outra conta.
    const listOpen = accountList(els)
    const control = switcher ? tiktok.switchControl(els) : undefined
    // Sem o botão na leitura, o nome "Mudar de conta" vale pelo ponto da seta ao lado do nome do perfil.
    const arrow = !point && !hits.length && alvo === 'Mudar de conta' && control ? tiktok.switchPoint(els) : undefined
    const opens = !!arrow || hits.some((e) => e.label === 'Mudar de conta' || e === control)
    if (progress.started && (listOpen ? point : opens))
      throw Error(listOpen ? `Não troque de conta durante a sessão. A lista de contas está aberta: ${closeList}.` : 'Não troque de conta durante a sessão.')
    const picker = instagram && ig.isAccountPicker(els)
    if (hits.some(requiresConsent)) throw Error('Não aceite termos ou permissões nem abra os ajustes. Consulte as saídas em ler.')
    if (!picker && hits.some(isDismissal)) return dismiss(els, hits)
    if (
      alvo.includes('=') ||
      (instagram && !ig.canNavigate(els, hits, handle, !!progress.started)) ||
      (!point && !hits.length && !arrow) ||
      hits.some((e) =>
        /^(curtir vídeo|vídeo curtido|seguir |publicar|enviar|compartilhar vídeo|adicionar aos favoritos|editar perfil|editar$|sair da conta)/i.test(
          e.label || '',
        ),
      )
    ) {
      if (picker) throw Error(progress.started
        ? 'A sessão já começou. Feche o seletor sem trocar de conta.'
        : `Seleção indisponível. Use "@${handle}" se houver uma única opção correspondente ou feche o seletor.`)
      const options = exits(els).map((e) => e.label)
      throw Error(options.length
        ? `Toque indisponível. Confira se pode dispensar a janela com ${options.join(' ou ')}.`
        : 'Toque indisponível. Confira a tela com ler e ver e procure outro caminho. Não repita por coordenadas.')
    }
    if (instagram) watched = ''
    // Mesmo para uma coordenada, o iph deve reencontrar o botão exato se a lista se mover.
    const name = instagram && !point && !picker && ig.profileName(els, hits)
    if (picker) tapControl(hits.find((e) => e.role === 'button'))
    else if (name) tapControl(name)
    else if (instagram && /^reels$/i.test(alvo) && hits.length > 1) {
      const tab = ig.reelsTabPoint(els)
      if (!tab) throw Error('Não encontrei a aba Reels na barra inferior.')
      iph('tap', tab, '--no-wait')
    } else iph('tap', arrow ?? alvo, '--no-wait')
    if (switcher && !progress.started && !listOpen && alvo === 'Mudar de conta')
      return { ...clock(), aviso: `A lista de contas só aparece em ver, nunca em ler. ${pickAccount()}` }
    return clock()
  },
)
const active = () => {
  if (!progress.started || !clock().segundosRestantes) throw Error('Fora do período de navegação.')
}
// A leitura pode levar mais tempo do que ainda resta para navegar.
const activeScreen = () => {
  active()
  const els = screen()
  active()
  return els
}
register('buscar', 'Digita a busca apenas com campo de pesquisa aberto.', { tema: string }, ({ tema }) => {
  const fields = activeScreen()
  const search = instagram ? ig.isSearch(fields) : fields.some((e) => e.role === 'search_field')
    && !fields.some((e) => ['text_field', 'text_view'].includes(e.role))
  if (!search) throw Error('Abra a pesquisa.')
  watched = ''
  const typed = runIph('type', tema, '--submit')
  // O iph pode ter colado o texto e retido o Return. Nunca digite de novo às cegas.
  if (instagram && typed.error?.code === 'type_not_verified' && typed.sent === true && typed.submit_sent === false) {
    const key = ig.searchKey(screen(), tema)
    if (!key) throw Error('Não confirmei a pesquisa digitada. Confira a tela antes de continuar.')
    active()
    tapControl(key)
  } else checked(typed)
  progress.searches.push(tema)
  save('Busca por ' + tema)
  return clock()
})
register(
  'assistir',
  `Aguarda de 1 a 45 segundos de reprodução no ${app} e informa o tempo restante. Para assistir por mais tempo, chame de novo.`,
  { segundos: { type: 'integer', minimum: 1, maximum: 45 } },
  async ({ segundos }) => {
    const els = activeScreen()
    const author = instagram ? ig.reel(els)?.author : els.find((e) => e.role === 'button' && e.label?.startsWith('@'))?.label
    if (!author) throw Error('Vídeo sem autor identificado.')
    // Continuar no mesmo vídeo não conta outro.
    if (watched !== author) progress.videos.push({ author, seconds: 0 })
    save('Assistindo a ' + author)
    const seconds = Math.min(segundos, clock().segundosRestantes)
    await wait(seconds * 1000)
    progress.videos.at(-1).seconds += seconds
    save()
    watched = author
    return { ...clock(), autor: author }
  },
)
register('proximo', 'Passa ao próximo vídeo.', {}, () => {
  activeScreen()
  watched = ''
  iph('swipe', 'up')
  return clock()
})
const likeRequest = 'Solicitando curtida em '
// Uma tentativa sem confirmação também conta: repetir o toque poderia descurtir.
const likeAttempts = new Set(
  progress.events.filter(({ message }) => message.startsWith(likeRequest)).map(({ message }) => message.slice(likeRequest.length)),
)
register('curtir', 'Curte vídeo após reprodução completa confirmada.', { autor: string }, async ({ autor }) => {
  const els = activeScreen()
  const reel = instagram ? ig.reel(els) : undefined
  const available = instagram ? reel?.author === autor && !reel.liked
    : els.some((e) => e.role === 'button' && e.label === autor && autor.startsWith('@'))
      && els.some((e) => /^Curtir vídeo/i.test(e.label))
  if (!available || watched !== autor || likeAttempts.size >= 5 || likeAttempts.has(autor))
    throw Error('Curtida indisponível.')
  likeAttempts.add(autor)
  save(likeRequest + autor)
  if (instagram) {
    tapControl(reel.like)
    await wait(600)
    const after = ig.reel(screen())
    if (after?.author !== autor || !after.liked) throw Error('Curtida não confirmada. Não repita o toque.')
  } else {
    iph('tap', 'role=button label~="Curtir vídeo"', '--no-wait')
  }
  progress.likes.push(autor)
  save(instagram ? 'Curtida confirmada em ' + autor : undefined)
  return clock()
})
const postInstagramComment = async (comments, message) => {
  // A folha de comentários pode ocultar o Reel. Abra somente o botão dele, já reconferido.
  tapControl(comments)
  watched = ''
  await wait(900)
  const emptyField = () => {
    const field = ig.commentField(activeScreen(), handle)
    if (!field || (field.value && field.value !== field.label)) throw Error('Campo de comentário ausente ou com rascunho.')
    return field
  }
  const field = emptyField()
  if (!field.focused) {
    tapControl(field)
    // A abertura do teclado pode deixar a leitura pendente. Só digite no campo vazio e em foco.
    if (!emptyField().focused) throw Error('O campo de comentário não recebeu o foco.')
  }
  const typed = runIph('type', message)
  if (typed.outcome === 'pending' || typed.error?.code === 'ax_timeout')
    throw Error('Não foi possível conferir a digitação. Verifique o rascunho e não repita o envio.')
  if (checked(typed).value !== message) throw Error('Texto divergente. Revise o rascunho.')
  const els = screen()
  const publish = ig.publishButton(els)
  if (!publish || ig.commentField(els, handle)?.value !== message) throw Error('Não conferi o rascunho ou o botão de publicar.')
  active()
  tapControl(publish)
}
const commentsButton = (e) => !!e.label?.startsWith('Leia ou adicione comentários')
/** No Android, o campo só existe com os comentários abertos. Um rascunho antigo impede o envio. */
const openTikTokComments = async () => {
  tapControl(activeScreen().find(commentsButton) ?? {})
  await wait(1200)
  const fields = activeScreen().filter((e) => e.role === 'text_field')
  if (fields.length !== 1 || fields[0].value) throw Error('Campo de comentário ausente ou com rascunho.')
}
register(
  'comentar',
  'Solicita aprovação no painel. Só digita e envia o texto após aprovação. Feche os comentários e volte ao vídeo antes de chamar.',
  { autor: string, legenda: string, comentario: string },
  async (data) => {
    active()
    if (progress.comments.length >= 2) throw Error('Limite de sugestões atingido.')
    const verify = () => {
      const els = activeScreen()
      const reel = instagram ? ig.reel(els) : undefined
      const correctVideo = instagram ? reel?.author === data.autor
        : els.some((e) => e.label === data.autor) && els.some((e) => android ? commentsButton(e) : e.role === 'text_field')
      if (
        watched !== data.autor ||
        !data.autor.startsWith('@') ||
        !correctVideo ||
        !els.some((e) => e.label?.includes(data.legenda))
      )
        throw Error('Não conferi o autor, a legenda e os comentários.')
      return reel?.comments
    }
    verify()
    const id = randomUUID()
    progress.comments.push({ ...data, id, posted: false })
    progress.pending = { ...data, id }
    save('Aguardando aprovação para ' + data.autor)
    const file = 'decision-' + id
    for (let i = 0; i < 90 && !existsSync(file); i++) {
      check()
      await wait(500)
    }
    delete progress.pending
    const approved = existsSync(file) && readFileSync(file, 'utf8') === 'approve'
    save(approved ? 'Comentário aprovado' : 'Comentário ignorado')
    if (!approved) return 'Não publicar.'
    active()
    const comments = verify()
    if (instagram) {
      await postInstagramComment(comments, data.comentario)
    } else {
      if (android) await openTikTokComments()
      iph('tap', 'role=text_field', '--no-wait')
      if (android) await wait(900)
      if (iph('type', data.comentario).value !== data.comentario) throw Error('Texto divergente. Revise o rascunho.')
      if (!screen().some((e) => e.label === 'Publicar comentário')) throw Error('Botão de publicar ausente.')
      iph('tap', 'role=button label="Publicar comentário"', '--no-wait')
    }
    await wait(1500)
    if (!instagram && screen().some(commentsButton)) {
      iph('tap', 'role=button label~="Leia ou adicione comentários"', '--no-wait')
      await wait(1200)
    }
    // No Android, o comentário publicado pode ser tocável ou vir junto do nome de quem escreveu.
    progress.comments.at(-1).posted = screen().some((e) => android
      ? !['text_field', 'search_field'].includes(e.role) && e.label?.includes(data.comentario)
      : e.role === 'text' && e.label === data.comentario)
    save('Conferência de comentário concluída')
    return progress.comments.at(-1).posted
  },
)
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  let result
  try {
    if (method === 'initialize')
      result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'ugc', version: '1.0.0' },
      }
    else if (method === 'tools/list') result = { tools }
    else if (method === 'tools/call') {
      check()
      const tool = tools.find((t) => t.name === params.name)
      if (!tool) throw Error('Ferramenta desconhecida.')
      for (const [key, spec] of Object.entries(tool.inputSchema.properties)) {
        const v = params.arguments?.[key]
        if (spec.type === 'integer') {
          if (!Number.isInteger(v) || v < spec.minimum || v > spec.maximum)
            throw Error(`Informe um número inteiro de ${spec.minimum} a ${spec.maximum} para ${key}.`)
        } else if (typeof v !== spec.type || (spec.type === 'string' && (!v.trim() || v.length > 300 || v.startsWith('-')))) {
          throw Error('Parâmetro inválido.')
        }
      }
      const value = await actions[tool.name](params.arguments || {})
      result = value?.content ? value : text(value)
    } else result = {}
  } catch (error) {
    result = { ...text(error.message), isError: true }
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
}
