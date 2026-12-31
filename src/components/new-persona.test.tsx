// @vitest-environment jsdom
import '@/test/dom'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar } from '@/components/app-sidebar'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { SyncProvider } from '@/components/sync-provider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { renderAt } from '@/test/render-at'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-persona-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { connectPanelServer } = await import('@/test/panel-server')
const { NewPersona } = await import('@/components/new-persona')

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const image = (name: string): File => new File([Uint8Array.from(atob(PIXEL), (char) => char.charCodeAt(0))], name, { type: 'image/png' })

let address: () => string
const open = async (): Promise<ReturnType<typeof userEvent.setup>> => {
  const user = userEvent.setup()
  ;({ address } = renderAt(<NewPersona />))
  await user.click(screen.getByRole('button', { name: 'Nova persona' }))
  return user
}
const submit = (): HTMLElement => screen.getByRole('button', { name: 'Criar persona' })

describe('Nova persona', () => {
  store.insertAccount(store.insertPersona('Nina', ''), 'nina')

  beforeEach(connectPanelServer)
  afterEach(() => vi.unstubAllGlobals())
  afterAll(() => rmSync(dir, { recursive: true }))

  it('começa no nome e mostra o erro no campo certo, sem chamar o servidor', async () => {
    const user = await open()
    const name = screen.getByLabelText('Nome')
    await waitFor(() => expect(name).toHaveFocus())
    await user.type(screen.getByLabelText('Conta do TikTok'), 'bia mãe')
    await user.click(submit())
    expect(await screen.findByText('Escreva o nome da persona.')).toBeVisible()
    expect(name).toHaveFocus()
    expect(name).toHaveAccessibleDescription('Escreva o nome da persona.')
    expect(screen.getByLabelText('Conta do TikTok')).toHaveAccessibleDescription('Use o @ da conta ou o link do perfil, como @nomedaconta.')

    await user.type(name, 'Bia')
    expect(screen.queryByText('Escreva o nome da persona.')).toBeNull()
    expect(store.listPersonas()).toHaveLength(1)
  })

  it('devolve ao campo da conta o que só o servidor sabe', async () => {
    const user = await open()
    await user.type(screen.getByLabelText('Nome'), 'Outra Nina')
    await user.type(screen.getByLabelText('Conta do TikTok'), 'https://www.tiktok.com/@Nina?lang=pt')
    await user.click(submit())
    expect(await screen.findByText('@nina já está ligada a Nina.')).toBeVisible()
    await waitFor(() => expect(screen.getByLabelText('Conta do TikTok')).toHaveFocus())
    expect(address()).toBe('/')
  })

  it('deixa tirar uma foto escolhida e cria a persona com as que ficaram', async () => {
    const user = await open()
    await user.type(screen.getByLabelText('Nome'), ' Bia ')
    await user.type(screen.getByLabelText('Conta do TikTok'), '@Bia.Mae')
    await user.type(screen.getByLabelText('Conta do Instagram'), 'instagram.com/Bia.Mae/')
    await user.upload(screen.getByLabelText('Fotos do rosto'), [image('frente.png'), image('lado.png')])
    await user.upload(screen.getByLabelText('Fotos do rosto'), image('errada.png'))
    await user.click(screen.getByRole('button', { name: 'Tirar errada.png' }))
    await user.click(submit())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 5000 })

    const persona = store.listPersonas().find(({ name }) => name === 'Bia')
    expect(address()).toBe(`/personas/${persona?.id}`)
    expect(store.findAccountByHandle('bia.mae')?.personaId).toBe(persona?.id)
    expect(store.findAccountByHandle('bia.mae', 'instagram')?.personaId).toBe(persona?.id)
    const photos = store.listPhotos().filter(({ personaId }) => personaId === persona?.id)
    expect(photos.map(({ isMain }) => isMain)).toEqual([true, false])
    expect(photos.every(({ file }) => existsSync(path.join(dir, 'media', file)))).toBe(true)
  })

  it('no celular, fecha o menu ao abrir a persona criada por ele', async () => {
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const user = userEvent.setup()
    const { address } = renderAt(
      <TooltipProvider>
        <SyncProvider staleAccountIds={[]}>
          <PhoneQueueProvider>
            <SidebarProvider>
              <AppSidebar navigation={{ personas: [], pendingToday: 0 }} />
            </SidebarProvider>
          </PhoneQueueProvider>
        </SyncProvider>
      </TooltipProvider>,
      '/contas',
    )
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Nova persona' }))
    await user.click(submit())
    expect(await screen.findByText('Escreva o nome da persona.')).toBeVisible()
    expect(address()).toBe('/contas')
    await user.type(screen.getByLabelText('Nome'), 'Lia')
    await user.click(submit())
    await waitFor(() => expect(address()).toMatch(/^\/personas\/\d+$/))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('mantém o que foi digitado quando o servidor quebra', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = await open()
    await user.type(screen.getByLabelText('Nome'), 'Clara')
    getDb().close()
    await user.click(submit())
    const dialog = within(screen.getByRole('dialog'))
    expect(await dialog.findByText('Não consegui concluir. Veja o terminal do painel e tente de novo.')).toBeVisible()
    expect(dialog.getByLabelText('Nome')).toHaveValue('Clara')
    await waitFor(() => expect(submit()).toHaveFocus())
  })
})
