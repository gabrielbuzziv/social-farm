// Em alguns perfis o TikTok omite “Mudar de conta” da árvore de acessibilidade.
// A outra versão tem controles de edição e a aba privada do próprio perfil.
// No Android, só o próprio perfil tem o botão de editar. O @ fica logo acima dos contadores, sem a palavra Privado.
// No iPhone, a lista de contas fica fora da árvore de acessibilidade e só aparece na captura.
// Com ela aberta, o perfil continua na leitura, mas sem a barra do topo e sem as abas.
const named = (els, name) => els.find((e) => e.role === 'button' && e.label?.trim() === name)
// Quando o nome ocupa duas linhas, a seta de Mudar de conta passa a fazer parte do texto do nome e o botão some da leitura.
// Só o próprio perfil tem a seta. A foto ao lado repete o nome e separa esse texto de uma legenda do feed.
const nameWithArrow = (els) => els.find((e) => {
  const name = e.role === 'text' && e.frame && /^(.+?)\s*\uFFFC\s*$/s.exec(e.label ?? '')?.[1]
  return name && els.some((photo) => photo.role === 'button' && photo.label?.startsWith(name + ', Foto de perfil'))
})
/** O controle que abre e fecha a lista de contas: o botão ou, sem ele, o nome com a seta. */
export const switchControl = (els) => named(els, 'Mudar de conta') ?? nameWithArrow(els)
/** Onde tocar quando o botão não está na leitura. A primeira linha do nome fica acima da lista aberta. */
export const switchPoint = (els) => {
  if (named(els, 'Mudar de conta')) return
  const frame = nameWithArrow(els)?.frame
  return frame && `${Math.round(frame.x + frame.w / 2)},${Math.round(frame.y + Math.min(frame.h / 2, 12))}`
}
export const accountListOpen = (els) => !!switchControl(els) && !named(els, 'Menu') && !named(els, 'Perfil')

export const profile = (els, handle, android = false) => {
  const labels = els.map((e) => e.label?.trim() ?? '')
  const button = (name) => els.some((e, i) => e.role === 'button' && labels[i] === name)
  const editable = button('Editar') || button('Editar perfil')
  const own = button('Mudar de conta') || !!nameWithArrow(els) || (editable && (android || (button('Menu') && labels.includes('Privado'))))
  const onProfile = own && !labels.includes('feedcells') && !labels.includes('Adicionar conta')
  // Abaixo dos contadores pode haver outro @ na bio ou em uma publicação.
  const counters = android ? /^(?:[\d.,]+\s*(?:mil|mi|k|m)?,?\s*)?(?:Seguindo|Seguidores|Curtidas)$/i
    : /,\s*(Seguindo|Seguidores|Curtidas),?$|^(Publicações|Privado|Favoritos|Curtido)$/i
  const end = labels.findIndex((label) => counters.test(label))
  const names = labels.slice(0, end < 0 ? labels.length : end).filter((label, i) =>
    ['text', 'button'].includes(els[i].role) && /^@[a-z0-9._]{2,24}$/i.test(label))
  const expected = '@' + handle
  const found = names.length === 1 ? names[0].toLowerCase() : undefined
  if (!onProfile) {
    const message = found === expected && !labels.includes('feedcells')
      ? `Li ${expected}, mas a tela não confirmou o perfil. ${android ? 'Não encontrei o botão “Editar”.'
        : 'Não encontrei “Mudar de conta” nem os controles “Editar”, “Menu” e “Privado” juntos.'}`
      : `Abra o perfil de ${expected} no TikTok antes de iniciar.`
    return { onProfile, issue: { kind: 'profile_unconfirmed', message } }
  }
  if (!found) return { onProfile, issue: {
    kind: 'profile_unconfirmed', message: `Não identifiquei um único @ no cabeçalho do perfil. Confira ${expected}.`,
  } }
  if (found !== expected) return { onProfile, issue: {
    kind: 'profile_mismatch', message: `Encontrei ${found} no perfil do TikTok. A sessão é de ${expected}.`,
  } }
  return { onProfile }
}
