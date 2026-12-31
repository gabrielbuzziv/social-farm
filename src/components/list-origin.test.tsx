// @vitest-environment jsdom
import '@/test/dom'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ListOriginProvider, scrollKey } from '@/components/list-origin'
import { Page } from '@/components/page'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { renderAt } from '@/test/render-at'

const Screens = (): ReactNode => {
  const { pathname } = useLocation()
  if (pathname === '/desempenho') return <Page title="Desempenho"><Link to="/personas/1/desempenho?dias=30">Abrir Ana</Link></Page>
  if (pathname === '/' || pathname === '/contas') return <Page title="Lista"><Link to="/personas/1?conta=11">Abrir Ana</Link></Page>
  return pathname.endsWith('/desempenho')
    ? <Page title="Ana" parent={{ href: '/desempenho?dias=30', label: 'Desempenho' }}><Link to="/personas/1">Aba das contas</Link></Page>
    : <Page title="Ana" parent={{ href: '/contas', label: 'Contas' }}>Contas da Ana</Page>
}

const show = (address: string): ReturnType<typeof renderAt> => renderAt(
  <TooltipProvider><SidebarProvider><ListOriginProvider><Screens /></ListOriginProvider></SidebarProvider></TooltipProvider>,
  address,
)
const back = (): HTMLElement => screen.getByRole('link', { name: /^Voltar para/ })

describe('voltar', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  })

  it('não aparece nas listas', () => {
    show('/')
    expect(screen.queryByRole('link', { name: /^Voltar para/ })).toBeNull()
  })

  it('leva à lista da página quando ela foi aberta direto', async () => {
    const { address } = show('/personas/1')
    expect(back()).toHaveAccessibleName('Voltar para Contas')
    await userEvent.click(back())
    expect(address()).toBe('/contas')
  })

  it('leva à lista de origem mesmo depois de trocar de aba', async () => {
    const { address } = show('/desempenho?dias=30&ordem=views')
    await userEvent.click(screen.getByText('Abrir Ana'))
    await userEvent.click(screen.getByText('Aba das contas'))
    expect(screen.getByRole('link', { name: 'Desempenho' })).toBeVisible()
    await userEvent.click(back())
    expect(address()).toBe('/desempenho?dias=30&ordem=views')
  })

  it('volta para Hoje quando a persona foi aberta por lá', async () => {
    const { address } = show('/')
    await userEvent.click(screen.getByText('Abrir Ana'))
    expect(back()).toHaveAccessibleName('Voltar para Hoje')
    await userEvent.click(back())
    expect(address()).toBe('/')
  })

  it('mantém a ordem da lista e usa o período escolhido na persona', async () => {
    const { address } = show('/desempenho?dias=90&ordem=views')
    await userEvent.click(screen.getByText('Abrir Ana'))
    await userEvent.click(back())
    expect(address()).toBe('/desempenho?dias=30&ordem=views')
  })

  it('guarda a rolagem das listas pelo caminho e a das outras telas por visita', () => {
    const place = { search: '?dias=7', hash: '', state: null, key: 'abc' }
    expect(scrollKey({ ...place, pathname: '/contas' } as never)).toBe('/contas')
    expect(scrollKey({ ...place, pathname: '/personas/1' } as never)).toBe('abc')
  })
})
