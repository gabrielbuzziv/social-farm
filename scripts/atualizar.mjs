// Traz a versão nova já baixada em origin/main, com o painel fechado. Se algo falhar, volta para a versão anterior.
// Quem chama é `painel.mjs`; o botão da tela só deixa chegar aqui quando `src/server/update.ts` não achou impedimento.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { pnpmCommand } from './pnpm.mjs'

const [mode = 'dev'] = process.argv.slice(2)
const DEPENDENCY_FILES = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']

// Parar no meio deixaria código novo com dependências antigas. O painel fecha quando isto terminar.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => undefined)

const read = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

const run = (command, args, options = {}) => {
  // CI: o pnpm não para para fazer perguntas.
  const { status, error } = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, CI: 'true' }, ...options })
  if (error) throw error
  if (status !== 0) throw new Error(`"${command} ${args.join(' ')}" terminou com erro`)
}

const runPnpm = (...args) => {
  const command = pnpmCommand(args)
  run(command.file, command.args, command.options)
}

/** Uma versão nova pode alterar as tabelas, e isso não tem volta. */
const backupDatabase = async () => {
  const folder = process.env.UGC_DATA_DIR ?? path.join(process.cwd(), 'data')
  const file = path.join(folder, 'ugc.db')
  if (!existsSync(file)) return
  const database = new DatabaseSync(file)
  try {
    await backup(database, path.join(folder, 'ugc-antes-da-atualizacao.db'))
  } finally {
    database.close()
  }
}

const update = async () => {
  const previous = read('rev-parse', 'HEAD')
  const changed = read('diff', '--name-only', 'HEAD', 'origin/main').split('\n')
  const prepare = () => {
    if (DEPENDENCY_FILES.some((file) => changed.includes(file))) runPnpm('install', '--frozen-lockfile')
    if (mode === 'start') runPnpm('build')
  }

  if (changed.includes('src/server/db.ts')) await backupDatabase()
  run('git', ['merge', '--ff-only', 'origin/main'])
  try {
    prepare()
  } catch (error) {
    console.error(error)
    // `--keep` preserva o que a pessoa tiver alterado nos arquivos do projeto.
    run('git', ['reset', '--keep', previous])
    prepare()
    throw new Error('A versão nova não instalou, então o painel voltou para a anterior.', { cause: error })
  }
}

console.log('Atualizando o painel…')
try {
  await update()
  console.log('Painel atualizado.')
} catch (error) {
  console.error('A atualização falhou.', error)
  const reverted = error instanceof Error && error.cause
  process.send?.({ error: `${reverted ? error.message : 'A atualização falhou.'} Veja o motivo no Terminal do painel.` })
  process.exitCode = 1
}
