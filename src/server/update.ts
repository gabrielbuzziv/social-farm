import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { type Result, failure, success } from '@/lib/result'
import { latestBatch } from '@/server/iphone-runner'

export interface UpdateChange {
  title: string
  /** Endereço da PR no GitHub, quando a mudança veio de uma. */
  url: string | null
}

export interface UpdateStatus {
  /** O que já entrou na main do GitHub e ainda falta neste computador, do mais novo para o mais antigo. */
  changes: UpdateChange[]
  /** Por que não dá para atualizar agora. */
  blocked: string | null
  /** O que deu errado na última tentativa. */
  error: string | null
}

const FETCH_INTERVAL_MS = 30 * 60_000
/** Tempo para a resposta chegar à tela antes de o painel fechar. */
const REPLY_MS = 300
const TARGET = 'origin/main'

const run = promisify(execFile)
const git = async (root: string, ...args: string[]): Promise<string> => {
  const { stdout } = await run('git', args, {
    // Sem isso, um repositório que pede senha travaria à espera de alguém no Terminal.
    cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 30_000, maxBuffer: 10_000_000,
  })
  return stdout.trim()
}

interface FetchState {
  at: number
  running: Promise<void> | null
}
const globalStore = globalThis as typeof globalThis & { ugcUpdateFetch?: FetchState }
const fetchState = (globalStore.ugcUpdateFetch ??= { at: 0, running: null })

/** Duas abas perguntam ao mesmo tempo; dois `git fetch` juntos disputariam a mesma trava. */
const fetchOnce = (root: string): Promise<void> => {
  fetchState.running ??= git(root, 'fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main')
    .then(() => { fetchState.at = Date.now() })
    .finally(() => { fetchState.running = null })
  return fetchState.running
}

/** `feat(ui): refina o visual (#2)` vira `Refina o visual`, com o link da PR 2. */
export const describeChange = (subject: string, body: string, repository: string | null): UpdateChange => {
  const merge = /^Merge pull request #(\d+)/.exec(subject)
  const squash = /^(.+) \(#(\d+)\)$/.exec(subject)
  const pull = merge?.[1] ?? squash?.[2]
  const raw = merge ? body.trim().split('\n')[0] || subject : (squash?.[1] ?? subject)
  const title = raw.replace(/^[a-z]+(\([^)]*\))?!?:\s*/, '')
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    url: pull && repository ? `https://github.com/${repository}/pull/${pull}` : null,
  }
}

const listChanges = async (root: string): Promise<UpdateChange[]> => {
  const [log, origin] = await Promise.all([
    git(root, 'log', '--first-parent', '--format=%s%x1f%b%x1e', `HEAD..${TARGET}`),
    git(root, 'remote', 'get-url', 'origin'),
  ])
  const repository = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(origin)?.[1] ?? null
  return log.split('\x1e').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [subject = '', body = ''] = entry.split('\x1f')
    return describeChange(subject, body, repository)
  })
}

const changedFiles = async (root: string, ...revisions: string[]): Promise<string[]> =>
  (await git(root, 'diff', '--name-only', '-z', ...revisions)).split('\0').filter(Boolean)

const findBlock = async (root: string): Promise<string | null> => {
  if (latestBatch()?.active) return 'Há uma sessão em andamento no celular. Espere terminar ou pare a fila.'
  const branch = await git(root, 'branch', '--show-current')
  if (branch !== 'main') return `O projeto está ${branch ? `na branch ${branch}` : 'fora de uma branch'}. Volte para a main para atualizar.`
  if (await git(root, 'rev-list', '--count', `${TARGET}..HEAD`) !== '0') return 'Este computador tem commits que não estão no GitHub. Atualize pelo Terminal.'
  const [mine, incoming] = await Promise.all([changedFiles(root, 'HEAD'), changedFiles(root, 'HEAD', TARGET)])
  const conflict = mine.find((file) => incoming.includes(file))
  if (conflict) return `O arquivo ${conflict} foi alterado neste computador e também na versão nova. Atualize pelo Terminal.`
  if (!process.env.UGC_PAINEL || !process.send) return 'Feche o painel no Terminal e abra de novo com pnpm dev para poder atualizar por aqui.'
  return null
}

/** Consulta o GitHub no máximo a cada 30 minutos, a não ser que a pessoa peça. */
export const checkUpdate = async (force: boolean, root = process.cwd()): Promise<Result<UpdateStatus>> => {
  if (!existsSync(path.join(root, '.git'))) return failure('Esta pasta não foi baixada com o Git. Siga a instalação do README para receber atualizações.')
  if (force || Date.now() - fetchState.at > FETCH_INTERVAL_MS) {
    try {
      await fetchOnce(root)
    } catch (error) {
      console.error('Não consegui consultar as atualizações no GitHub', error)
      return failure('Não consegui consultar o GitHub. Confira a internet e tente de novo.')
    }
  }
  const changes = await listChanges(root)
  return success({
    changes,
    blocked: changes.length > 0 ? await findBlock(root) : null,
    error: changes.length > 0 ? process.env.UGC_UPDATE_ERROR || null : null,
  })
}

/** Pede ao `scripts/painel.mjs` para fechar, atualizar e abrir de novo. Devolve o processo que vai fechar. */
export const startUpdate = async (root = process.cwd()): Promise<Result<number>> => {
  const status = await checkUpdate(false, root)
  if (!status.ok) return status
  const { changes, blocked } = status.value
  if (blocked) return failure(blocked)
  if (changes.length === 0) return failure('O painel já está na versão mais recente.')
  setTimeout(() => process.send?.('atualizar'), REPLY_MS)
  return success(process.pid)
}
