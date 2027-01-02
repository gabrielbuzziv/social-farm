import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { expect, it, onTestFinished } from 'vitest'

/** Lê o que `scripts/pnpm.mjs` responde em cada sistema. */
const pnpmCommand = (platform: string, running: string): unknown => {
  const code = `import { pnpmCommand } from './scripts/pnpm.mjs'
    console.log(JSON.stringify(pnpmCommand(['install', '--frozen-lockfile'], ${JSON.stringify({ platform, running })})))`
  return JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }).stdout)
}

it('chama o pnpm sem shell quando sabe onde ele está', () => {
  const args = ['install', '--frozen-lockfile']
  const script = 'C:\\Users\\Lia Souza\\npm\\node_modules\\pnpm\\bin\\pnpm.cjs'
  expect(pnpmCommand('darwin', script)).toEqual({ file: 'pnpm', args, options: {} })
  expect(pnpmCommand('win32', script)).toEqual({ file: process.execPath, args: [script, ...args], options: {} })
  expect(pnpmCommand('win32', 'C:\\pnpm\\pnpm.exe')).toEqual({ file: 'C:\\pnpm\\pnpm.exe', args, options: {} })
  for (const running of ['', 'C:\\npm\\bin\\npm-cli.js'])
    expect(pnpmCommand('win32', running)).toEqual({ file: 'pnpm install --frozen-lockfile', args: [], options: { shell: true } })
})

it('reduz a captura do Android sem o sips', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ugc-captura-'))
  onTestFinished(() => rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 }))
  const original = path.join(dir, 'original.png')
  await sharp({ create: { width: 1080, height: 2400, channels: 3, background: '#2080c0' } }).png().toFile(original)
  writeFileSync(path.join(dir, 'adb'), `#!/bin/sh
case "$*" in
  *screencap*) cat '${original}' ;;
  *) echo 'Physical density: 480' ;;
esac
`, { mode: 0o755 })
  // O sharp escolhe o binário pelo sistema, então precisa carregar antes da troca.
  const preload = path.join(process.cwd(), 'node_modules/.ugc-outro-sistema.mjs')
  writeFileSync(preload, "import 'sharp'\nObject.defineProperty(process, 'platform', { value: 'win32' })\n")
  onTestFinished(() => rmSync(preload))
  const target = path.join(dir, 'tela.png')
  const { stdout, stderr } = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, 'scripts/android.mjs', '--serial', 'R5CT', 'screenshot', '-o', target], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH }, encoding: 'utf8',
  })
  expect(stderr).toBe('')
  expect(JSON.parse(stdout)).toEqual({ ok: true })
  expect(await sharp(readFileSync(target)).metadata()).toMatchObject({ format: 'png', width: 720, height: 1600 })
})
