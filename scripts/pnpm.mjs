// No Windows, o pnpm costuma ser um atalho `.cmd`, que só abre com um shell.
import path from 'node:path'

/** Programa, argumentos e opções para chamar o pnpm. `args` vai para o shell sem aspas: use só textos fixos. */
export const pnpmCommand = (args, { platform = process.platform, running = process.env.npm_execpath ?? '' } = {}) => {
  if (platform !== 'win32') return { file: 'pnpm', args, options: {} }
  // O pnpm que abriu o painel informa onde está. Chamá-lo direto dispensa o shell.
  const name = path.win32.basename(running)
  if (/^pnpm\.[cm]?js$/.test(name)) return { file: process.execPath, args: [running, ...args], options: {} }
  if (name === 'pnpm.exe') return { file: running, args, options: {} }
  return { file: ['pnpm', ...args].join(' '), args: [], options: { shell: true } }
}
