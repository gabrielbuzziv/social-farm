import { type ReactNode, createContext, use, useState } from 'react'
import { type Location, useLocation } from 'react-router'

export interface PageLink {
  href: string
  label: string
}

/** Telas de onde se entra em uma persona. */
const listLabels = new Map([['/', 'Hoje'], ['/contas', 'Contas'], ['/agenda', 'Agenda'], ['/desempenho', 'Desempenho']])

const ListOriginContext = createContext<PageLink | null>(null)

/** Guarda a última lista aberta, com os filtros, para o botão de voltar levar até ela. */
export const ListOriginProvider = ({ children }: { children: ReactNode }): ReactNode => {
  const { pathname, search } = useLocation()
  const [origin, setOrigin] = useState<PageLink | null>(null)
  const label = listLabels.get(pathname)
  const href = pathname + search
  if (label && origin?.href !== href) setOrigin({ href, label })
  return <ListOriginContext value={origin}>{children}</ListOriginContext>
}

/** Para onde voltar: a lista de onde a pessoa veio ou, se ela abriu a página direto, `parent`. */
export const useListOrigin = (parent: PageLink | undefined): PageLink | undefined => {
  const origin = use(ListOriginContext)
  if (!parent || !origin) return parent
  const [originPath = '/', originSearch] = origin.href.split('?')
  const [parentPath, parentSearch] = parent.href.split('?')
  if (originPath !== parentPath || !parentSearch) return origin
  // O período pode ter mudado dentro da persona, então o de agora vale mais que o guardado.
  const params = new URLSearchParams(originSearch)
  new URLSearchParams(parentSearch).forEach((value, key) => params.set(key, value))
  return { ...origin, href: `${originPath}?${params}` }
}

/** As listas guardam a rolagem pelo caminho, para voltar ao mesmo ponto. As outras telas abrem no topo. */
export const scrollKey = ({ pathname, key }: Location): string => (listLabels.has(pathname) ? pathname : key)
