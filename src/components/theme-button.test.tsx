// @vitest-environment jsdom
import '@/test/dom'
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeButton } from '@/components/theme-button'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { renderAt } from '@/test/render-at'

const show = (): void => {
  renderAt(<TooltipProvider><SidebarProvider><ThemeButton /></SidebarProvider></TooltipProvider>, '/')
}

describe('modo noturno', () => {
  const saved = new Map<string, string>()

  beforeEach(() => {
    saved.clear()
    document.documentElement.classList.remove('dark')
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.stubGlobal('localStorage', { setItem: (key: string, value: string) => saved.set(key, value) })
  })

  it('escurece o painel, volta ao claro e guarda a escolha', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Modo noturno' }))
    expect(document.documentElement).toHaveClass('dark')
    expect(saved.get('tema')).toBe('escuro')
    fireEvent.click(screen.getByRole('button', { name: 'Modo claro' }))
    expect(document.documentElement).not.toHaveClass('dark')
    expect(saved.get('tema')).toBe('claro')
  })

  it('já abre oferecendo o modo claro quando o painel está escuro', () => {
    document.documentElement.classList.add('dark')
    show()
    expect(screen.getByRole('button', { name: 'Modo claro' })).toBeVisible()
  })
})
