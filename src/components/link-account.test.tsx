// @vitest-environment jsdom
import '@/test/dom'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type BoundFunctions, type queries, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterAll, describe, expect, it } from 'vitest'
import { LinkAccount } from '@/components/link-account'
import { renderAt } from '@/test/render-at'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-contas-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { connectPanelServer } = await import('@/test/panel-server')
const { panelScreen, todayScreen } = await import('@/server/screens')

const personaId = store.insertPersona('Ana', '')
const tiktok = store.insertAccount(personaId, 'ana')
store.setMarkedWarm(tiktok, Math.floor(Date.now() / 1000))

const open = async (): Promise<{ user: UserEvent; dialog: BoundFunctions<typeof queries> }> => {
  const user = userEvent.setup()
  const persona = store.getPersona(personaId)
  if (!persona) throw new Error('faltou a persona do teste')
  renderAt(<LinkAccount persona={persona} devices={store.listDevices()} />)
  await user.click(screen.getByRole('button', { name: 'Ligar conta a Ana' }))
  return { user, dialog: within(screen.getByRole('dialog', { name: 'Ligar conta a Ana' })) }
}

describe('ligar conta', () => {
  connectPanelServer()

  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true })
  })

  it('mostra no campo a conta que já está ligada', async () => {
    const { user, dialog } = await open()
    await user.type(dialog.getByLabelText('@ ou link do perfil'), '@Ana')
    await user.click(dialog.getByRole('button', { name: 'Ligar conta' }))
    expect(await dialog.findByText('@ana já está ligada a Ana.')).toBeVisible()
    expect(dialog.getByLabelText('@ ou link do perfil')).toBeInvalid()
    expect(store.listAccounts()).toHaveLength(1)
  })

  it('liga o mesmo @ nas duas redes, separa o aquecimento e só sincroniza o TikTok', async () => {
    const { user, dialog } = await open()
    // Com um aparelho só, a conta nova já vai para ele.
    expect(dialog.queryByLabelText('Aparelho')).toBeNull()
    await user.click(dialog.getByRole('radio', { name: 'Instagram' }))
    await user.type(dialog.getByLabelText('@ ou link do perfil'), 'https://instagram.com/Ana/')
    await user.click(dialog.getByRole('button', { name: 'Ligar conta' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const instagram = store.findAccountByHandle('ana', 'instagram')
    expect(instagram?.personaId).toBe(personaId)
    expect(todayScreen().sessionAccounts).toMatchObject([
      { id: tiktok, platform: 'tiktok', handle: 'ana', reason: '', pending: false, warm: true },
      { id: instagram?.id, platform: 'instagram', handle: 'ana', reason: '', pending: true, warm: false },
    ])
    expect(panelScreen()).toMatchObject({ navigation: { pendingToday: 1 }, staleAccountIds: [tiktok] })
    expect(() => store.insertAccount(personaId, 'ana', 'instagram')).toThrow()
  })
})
