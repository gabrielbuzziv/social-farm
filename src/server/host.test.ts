import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { commandLine, env, findAgent, kill } from '@/server/host'

const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

it('mantém um único PATH, com a pasta do Node', () => {
  const names = Object.keys(env()).filter((name) => name.toUpperCase() === 'PATH')
  expect(names).toEqual(['PATH'])
  expect(env().PATH?.split(path.delimiter)).toContain(path.dirname(process.execPath))
})

it('reconhece o processo pelos argumentos e o encerra com o que ele abriu', async () => {
  const script = `const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 500)'], { stdio: 'ignore' })
    console.log(child.pid); setInterval(() => {}, 500)`
  const parent = spawn(process.execPath, ['-e', script, 'sessao-de-teste'], { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] })
  const [output] = await once(parent.stdout, 'data')
  const child = Number(String(output))
  expect(await commandLine(parent.pid!)).toContain('sessao-de-teste')
  const closed = once(parent, 'close')
  kill(parent.pid!, true)
  await closed
  await expect.poll(() => isAlive(child), { timeout: 5000 }).toBe(false)
}, 20_000)

it('acha a IA instalada pelo npm ou pelo instalador próprio, sem passar pelo atalho .cmd', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-ia-'))
  onTestFinished(() => rmSync(dir, { recursive: true }))
  const install = (name: string, bin: Record<string, string>): string => {
    const root = path.join(dir, 'npm/node_modules', name)
    mkdirSync(root, { recursive: true })
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ bin }))
    return root
  }
  const codex = install('@openai/codex', { codex: 'bin/codex.js' })
  const claude = install('@anthropic-ai/claude-code', { claude: 'bin/claude.exe' })
  const folders = [path.join(dir, 'vazia'), path.join(dir, 'npm')]
  expect(findAgent('codex', folders)).toEqual([process.execPath, path.join(codex, 'bin/codex.js')])
  expect(findAgent('claude', folders)).toEqual([path.join(claude, 'bin/claude.exe')])

  const own = path.join(dir, 'propria')
  mkdirSync(own)
  writeFileSync(path.join(own, 'claude.exe'), '')
  expect(findAgent('claude', [own, ...folders])).toEqual([path.join(own, 'claude.exe')])
  expect(findAgent('codex', [own])).toBeNull()
})
