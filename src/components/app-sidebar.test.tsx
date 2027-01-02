// @vitest-environment jsdom
import '@/test/dom'
import { cleanup, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar } from '@/components/app-sidebar'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { SyncProvider } from '@/components/sync-provider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import type { Navigation } from '@/server/navigation'
import { renderAt } from '@/test/render-at'

const navigation: Navigation = {
  pendingToday: 2,
  personas: [
    { id: 1, name: 'Ana', portrait: null, paused: false, hasMetrics: true, accountIds: [11, 12], warmup: { state: 'warming', summary: 'Aquecendo, 4 de 7 dias', progress: 4 / 7, doneToday: true } },
    { id: 2, name: 'Bia', portrait: null, paused: true, hasMetrics: true, accountIds: [21], warmup: { state: 'warm', summary: 'Aquecida', progress: 1, doneToday: false } },
    { id: 3, name: 'Duda', portrait: null, paused: false, hasMetrics: false, accountIds: [], warmup: null },
  ],
}

const job = (accountId: number, status: PhoneJob['status']): PhoneJob => ({
  id: String(accountId), accountId, platform: 'tiktok', handle: 'ana', device: { id: 1, name: 'iPhone', system: 'ios', serial: null },
  minutes: 5, status, detail: '',
})

let batch: PhoneBatch | null = null
const show = (address: string, overrides: Partial<Navigation> = {}): void => {
  renderAt(
    <TooltipProvider>
      <SyncProvider staleAccountIds={[]}>
        <PhoneQueueProvider>
          <SidebarProvider><AppSidebar navigation={{ ...navigation, ...overrides }} /></SidebarProvider>
        </PhoneQueueProvider>
      </SyncProvider>
    </TooltipProvider>,
    address,
  )
}
const persona = (name: string): HTMLElement => screen.getByRole('link', { name: new RegExp(name) })
const current = (): (string | null)[] => screen.getAllByRole('link', { current: 'page' }).map((link) => link.getAttribute('href'))

describe('barra lateral', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    batch = null
    vi.stubGlobal('fetch', async (path: string) => Response.json(
      path === '/api/iphone' ? { batch } : { ok: true, value: { changes: [], blocked: null, error: null } },
    ))
  })

  it('mostra os totais de alunos e aulas e abre o curso em outra aba mesmo sem personas', () => {
    show('/', { personas: [], pendingToday: 0 })
    const course = screen.getByRole<HTMLAnchorElement>('link', { name: /SaaS do Zero à Escala/ })
    const url = new URL(course.href)
    expect(course).toHaveTextContent(/\d+ alunos · \d+ aulas/)
    expect(url.origin + url.pathname).toBe('https://gabrielbuzzi.com/aplicativos')
    expect(url.searchParams.get('utm_content')).toBe('app')
    expect(course).toHaveAttribute('target', '_blank')
    expect(course).toHaveAttribute('rel', expect.stringContaining('noreferrer'))
  })

  it('leva às páginas do painel e marca a atual', () => {
    show('/agenda')
    const pages = ['Hoje', 'Contas', 'Agenda', 'Desempenho', 'Aparelhos'].map((name) => screen.getByRole('link', { name: new RegExp(`^${name}`) }).getAttribute('href'))
    expect(pages).toEqual(['/', '/contas', '/agenda', '/desempenho', '/aparelhos'])
    expect(current()).toEqual(['/agenda'])
  })

  it('resume a situação de cada persona', () => {
    show('/')
    expect(persona('Ana')).toHaveTextContent('Aquecendo, 4 de 7 dias')
    expect(persona('Ana')).toHaveTextContent('Já aqueceu hoje')
    expect(persona('Bia')).toHaveTextContent('Pausada')
    expect(persona('Duda')).toHaveTextContent('Sem conta ligada')
    expect(screen.getByText('faltam 2')).toBeVisible()
  })

  it('conta no singular e some quando não falta nenhuma', () => {
    show('/', { pendingToday: 1 })
    expect(screen.getByText('falta 1')).toBeVisible()
    cleanup()
    show('/', { pendingToday: 0 })
    expect(screen.queryByText(/falta/)).toBeNull()
  })

  it('troca o que falta pelo andamento enquanto a fila roda', async () => {
    batch = {
      id: 'fila', created: 1, minutes: 5, prompt: 'livros', agent: 'codex', active: true, stopping: false,
      jobs: [job(11, 'done'), job(12, 'running'), job(21, 'queued')],
    }
    show('/')
    expect(await screen.findByText('1 de 3')).toBeVisible()
    expect(screen.getByRole('link', { name: /^Hoje/ })).toHaveTextContent('Aquecendo, 1 de 3')
    expect(screen.queryByText(/falta/)).toBeNull()
  })

  it('abre as contas da persona', () => {
    show('/personas/1?conta=12')
    expect(persona('Bia')).toHaveAttribute('href', '/personas/2')
    expect(current()).toEqual(['/personas/1'])
  })

  it('continua no desempenho ao trocar de persona, no mesmo período', () => {
    show('/personas/2/desempenho?dias=90')
    expect(persona('Ana')).toHaveAttribute('href', '/personas/1/desempenho?dias=90')
    expect(persona('Duda')).toHaveAttribute('href', '/personas/3')
    expect(current()).toEqual(['/personas/2/desempenho?dias=90'])
  })
})
