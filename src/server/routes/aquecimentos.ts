import { findAccountByHandle, insertWarmup } from '@/server/store'
import { accountReferenceSchema } from '@/schemas/account'
import { warmupEntrySchema } from '@/schemas/warmup'

const bodySchema = warmupEntrySchema.and(accountReferenceSchema)

const reject = (status: number, error: string): Response => Response.json({ ok: false, error }, { status })

/** Porta para agentes e scripts deste computador. Navegadores sempre mandam sec-fetch-site, então outros sites são barrados. */
export const postWarmup = async (request: Request): Promise<Response> => {
  const site = request.headers.get('sec-fetch-site')
  if (site !== null && site !== 'same-origin') return reject(403, 'Origem não permitida.')
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reject(415, 'Envie JSON.')

  const body: unknown = await request.json().catch(() => null)
  if (typeof body !== 'object' || body === null) return reject(400, 'Envie um objeto JSON.')

  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    // Quem chama é um script: o nome do campo diz o que corrigir no JSON.
    return reject(400, parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join(' '))
  }

  const { handle, platform, ...entry } = parsed.data
  const account = findAccountByHandle(handle, platform)
  if (!account) return reject(404, `@${handle} não está cadastrada no painel.`)
  if (!insertWarmup(account.id, entry)) return reject(409, 'Esta conta já tem um aquecimento nesse horário.')
  return Response.json({ ok: true }, { status: 201 })
}
