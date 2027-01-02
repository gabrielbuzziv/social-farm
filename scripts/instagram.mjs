// Reconhecimento da árvore de acessibilidade do Instagram no iPhone.
const label = (element) => element.label?.trim() ?? ''
const only = (items) => items.length === 1 ? items[0] : undefined
const button = (element) => element.role === 'button'
const switcher = /^(?:mudar de conta|trocar de conta|alternar contas?|switch accounts?)\b/i
// O segundo campo identifica a conta. Após a próxima vírgula vêm avisos que podem mudar entre ler e tocar.
const accountRow = /^(?:perfil do instagram|instagram profile),\s*@?([a-z0-9._]{1,30})\s*(?:,|$)/i
const accountHandle = (text) => accountRow.exec(text)?.[1]?.toLowerCase()
const accountName = (e) => button(e) ? accountHandle(label(e)) : undefined
const username = /^@?([a-z0-9._]{1,30})(?:, (?:mudar de conta|trocar de conta|alternar contas?|switch accounts?|nome de usuário|username))?$/i
const header = (e) => !e.frame || e.frame.y < 140
const login = /^(?:entrar|entrar no instagram|faça login|entrar com o facebook|log in|log in to instagram)$/i
const warning = /confirme (?:que é você|sua identidade)|tente novamente mais tarde|restringimos|limitamos a frequência|ação bloqueada|suspendemos sua conta|comportamento automatizado|challenge required|try again later|we restrict|suspicious activity|account suspended|automated behavior/i

export const isAccountPicker = (els) => els.some(accountName)

export const matchesAccountTarget = (e, target) => {
  const name = accountName(e)
  return !!name && (target.toLowerCase() === '@' + name || accountHandle(target) === name)
}

export const onProfile = (els) => {
  if (isAccountPicker(els)) return false
  if (els.some((e) => /^(?:editar perfil|edit profile)$/i.test(label(e)))) return true
  // O Instagram também encurta o botão para “Editar”. Sozinho ele é ambíguo.
  return els.some((e) => button(e) && /^(?:editar|edit)$/i.test(label(e))) &&
    els.some((e) => button(e) && /^(?:compartilhar perfil|share profile)$/i.test(label(e)))
}

// O nome do perfil aparece duas vezes: no botão do topo, que abre o seletor, e em uma aba abaixo da bio.
export const profileName = (els, hits) => onProfile(els) && hits.length > 1
  ? only(hits.filter((e) => button(e) && header(e) && username.test(label(e)))) : undefined

// Só o cabeçalho do próprio perfil serve de prova. Menções, bios e itens do seletor não servem.
export const matchesProfile = (els, handle) => onProfile(els) && els.some((e) => {
  if (!header(e) || e.role === 'application') return false
  const name = switcher.test(label(e)) ? e.value : label(e)
  return username.exec(name ?? '')?.[1]?.toLowerCase() === handle
})

// O perfil tem duas abas "Reels". Só a que fica na linha de "Perfil" abre o feed.
export const reelsTabPoint = (els) => {
  const tabs = els.filter((e) => e.role === 'tab' && e.frame && e.enabled !== false)
  const profile = only(tabs.filter((e) => /^(?:perfil|profile)$/i.test(label(e))))
  if (!profile) return
  // Em um perfil comprido, a aba Reels da grade rola até encostar na barra. Vale a que está na mesma altura de "Perfil".
  const distance = (e) => Math.abs(e.frame.y - profile.frame.y)
  const near = tabs.filter((e) => /^reels$/i.test(label(e)) && distance(e) < profile.frame.h / 2)
  const closest = Math.min(...near.map(distance))
  const target = only(near.filter((e) => distance(e) === closest))
  if (!target) return
  const { x, y, w, h } = target.frame
  return `${Math.round(x + w / 2)},${Math.round(y + h / 2)}`
}

export const isWarning = (e) => login.test(label(e)) || warning.test(label(e))

const validFrame = (f) => f && [f.x, f.y, f.w, f.h].every(Number.isFinite) && f.w > 0 && f.h > 0

// Só a apresentação com título, termos e botão juntos pode ser dispensada. Nunca toque em Continuar.
export const metaIntro = (els) => {
  const title = only(els.filter((e) => /^(?:apresentamos a meta ai|introducing meta ai)$/i.test(label(e))))
  const terms = els.some((e) => /^(?:ao usar a meta ai, você concorda com os termos|by using meta ai, you agree to)/i.test(label(e)))
  const next = only(els.filter((e) => button(e) && /^(?:continuar|continue)$/i.test(label(e))))
  if (!title || !terms || !next) return
  const app = els.find((e) => e.role === 'application')?.frame
  if (![app, title.frame, next.frame].every(validFrame)) return { gesture: null }
  const x = Math.round(app.x + app.w / 2)
  const from = Math.round(title.frame.y - app.h * 0.058)
  const to = Math.round(app.y + app.h * 0.955)
  if (from < app.y + app.h * 0.2 || title.frame.y + title.frame.h >= next.frame.y || to <= next.frame.y + next.frame.h)
    return { gesture: null }
  return { gesture: `${x},${from},${x},${to}` }
}

const commentButton = /^(?:comentar|comentários|ver (?:todos os )?comentários|comments?)(?:$|,| \d)/i
const reelLink = /^(?:(?:vídeo do |vídeo de |video )?reel|reel video) (?:de|by|from) /i
const navigate = /^(?:perfil|meu perfil|profile|reels|início|feed principal|página inicial|home|explorar|explore|pesquisar|pesquisa|buscar|search|voltar|back|fechar|close|cancelar|cancel|mais|ocultar comentários)(?:$|,)/i
const forbidden = /^(?:curtir|curtidos|descurtir|não curtir|remover curtida|seguir|seguindo|salvar|compartilhar|republicar|repostar|enviar|publicar|mensagem|responder|editar|sair|adicionar conta|like|liked|unlike|follow|save|share|repost|send|post|reply|log out)\b/i

// A grade de resultados usa miniaturas sem rótulo. O contador fica dentro da miniatura.
const videoTile = (els, tile) => {
  if (tile.role !== 'other' || label(tile) || !tile.frame) return false
  const results = els.some((e) => e.role === 'text' && label(e) === 'Posts') ||
    els.some((e) => e.role === 'tab' && /^(?:para você|for you)$/i.test(label(e)))
  if (!results || !els.some((e) => e.role === 'search_field' && e.value)) return false
  const { x, y, w, h } = tile.frame
  return els.some((e) => e.role === 'text' && e.frame && /^[\d.,]+(?:\s*(?:mil|mi|k|m))?$/i.test(label(e)) &&
    e.frame.x >= x && e.frame.x + e.frame.w <= x + w && e.frame.y >= y + h * 0.7 && e.frame.y < y + h)
}

export const canNavigate = (els, hits, handle, started) => {
  if (hits.some((e) => forbidden.test(label(e)))) return false
  if (isAccountPicker(els)) {
    // Não deixe um ponto entre duas linhas, ou um controle atrás da lista, escolher outra conta.
    const control = only(hits.filter(button))
    if (!control || control.enabled === false) return false
    if (/^(?:fechar|close|cancelar|cancel)$/i.test(label(control))) return true
    return !started && control === only(els.filter((e) => accountName(e) === handle))
  }
  return hits.some((e) => {
    const text = label(e)
    if (navigate.test(text) || e.role === 'search_field') return true
    if (started) return (commentButton.test(text) && !commentField(els)) ||
      (button(e) && (reelLink.test(text) || /^(?:vídeo de|video by) /i.test(text))) || videoTile(els, e)
    if (switcher.test(text) || (onProfile(els) && header(e) && username.test(text))) return true
    return username.exec(text)?.[1]?.toLowerCase() === handle
  })
}

const input = (els) => only(els.filter((e) => ['search_field', 'text_field', 'text_view'].includes(e.role)))
export const searchKey = (els, query) => {
  const field = input(els)
  if (field?.role !== 'text_field' || (field.value ?? '') !== query) return
  if (!els.some((e) => button(e) && /^(?:voltar|back)$/i.test(label(e)))) return
  return only(els.filter((e) => e.role === 'key' && /^(?:buscar|search)$/i.test(label(e))))
}

export const isSearch = (els) => {
  const field = input(els)
  if (!field) return false
  if (field.role === 'search_field' || /^(?:pesquisar|buscar|search)$/i.test(label(field))) return true
  return !!searchKey(els, '') && els.some((e) => e.role === 'text' && /^(?:pesquisar com a meta ai|search with meta ai)$/i.test(label(e)))
}

const likeButton = /^(?:curtir|like)(?: (?:o )?(?:reel|vídeo|video))?(?:$|,| \d)/i
const undoLike = /^(?:descurtir|não curtir|remover curtida|unlike)\b/i
const isLiked = (e) => undoLike.test(label(e)) || e.selected === true || /^(?:1|selecionado|selected)$/i.test(e.value)
const authorLabel = /^(?:(?:vídeo do |vídeo de |video )?reel|vídeo|post|foto do perfil|perfil|reel video|profile picture) (?:de|by|from|of) @?([a-z0-9._]{0,29}[a-z0-9_])\.?(?:$|[,\s])/i
const isVideo = (e) => e.role === 'video' || reelLink.test(label(e)) || /^vídeo de /i.test(label(e))
  || (/^reels(?:$|,)/i.test(label(e)) && (header(e) || e.selected === true))
  || /^(?:curtir|descurtir|like|unlike) (?:o )?(?:reel|vídeo|video)\b/i.test(label(e))

// Sem autor inequívoco e sem os controles do vídeo, não é seguro interagir.
export const reel = (els) => {
  if (!els.some(isVideo) || onProfile(els) || els.some((e) => /^(?:patrocinado|sponsored|ao vivo|live)(?:$|,)/i.test(label(e)))) return
  const buttons = els.filter(button)
  const like = only(buttons.filter((e) => likeButton.test(label(e)) || undoLike.test(label(e)) ||
    (/^(?:curtidos|liked)$/i.test(label(e)) && isLiked(e))))
  const comments = only(buttons.filter((e) => commentButton.test(label(e))))
  if (!like || !comments) return
  const explicit = els.map((e) => authorLabel.exec(label(e))?.[1]).filter(Boolean)
  const names = explicit.length ? explicit : buttons
    .filter((e) => !navigate.test(label(e)) && !forbidden.test(label(e)) && !commentButton.test(label(e)))
    .map((e) => username.exec(label(e))?.[1]).filter(Boolean)
  const author = only([...new Set(names.map((name) => name.toLowerCase()))])
  if (!author) return
  return { author: '@' + author, like, liked: isLiked(like), comments }
}

export const commentField = (els, handle) => {
  const field = only(els.filter((e) => e.role === 'text_field' || e.role === 'text_view'))
  if (!field || els.some((e) => /^(?:respondendo a|replying to)/i.test(label(e)))) return
  const sender = /^(?:comentar como|comment as) @?([a-z0-9._]+)/i.exec(label(field))?.[1]
  if (handle && sender && sender.replace(/\.+$/, '').toLowerCase() !== handle) return
  if (/^(?:adicione um comentário|adicionar (?:um )?comentário|comentar como|add a comment|comment as)/i.test(label(field)))
    return field
}

// A alça não tem rótulo na árvore. Ela aparece logo acima do primeiro comentário.
export const dismissComments = (els) => {
  const field = commentField(els)
  if (!field || (field.value && field.value !== field.label)) return
  const app = els.find((e) => e.role === 'application')?.frame
  const rows = els.filter((e) => e.role === 'text' && e.frame && /\b(?:disse|comentou|said|commented)\b/i.test(label(e)))
  const y = Math.round(Math.min(...rows.map((e) => e.frame.y)) - 10)
  if (!app || y < 50 || y >= app.h * 0.75) return
  const x = Math.round(app.w / 2)
  return `${x},${y},${x},${Math.round(app.h * 0.875)}`
}

export const publishButton = (els) =>
  only(els.filter((e) => button(e) && /^(?:publicar|publicar comentário|enviar comentário|post|post comment)$/i.test(label(e))))
