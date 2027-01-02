import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterAll, expect, it } from 'vitest'

const run = promisify(execFile)
const dir = mkdtempSync(path.join(tmpdir(), 'ugc-falsos-'))
const env = { ...process.env, PATH: dir + path.delimiter + process.env.PATH }
afterAll(() => rmSync(dir, { recursive: true, maxRetries: 20, retryDelay: 50 }))

it.each(['iph', 'adb', 'codex', 'claude'])('não abre o %s de verdade, nem em outro processo', async (name) => {
  await expect(run(name, ['--version'], { env })).rejects.toMatchObject({ code: 'ENOENT' })
  expect(spawnSync(path.join(path.sep, 'instalado', `${name}.exe`), ['--version'], { env }).error).toMatchObject({ code: 'ENOENT' })
  const code = `console.log(require('node:child_process').spawnSync('${name}', ['--version']).error?.code)`
  expect((await run(process.execPath, ['-e', code], { env })).stdout.trim()).toBe('ENOENT')
})

it('abre os programas falsos em sh e em Node com os argumentos inteiros', async () => {
  writeFileSync(path.join(dir, 'iph'), '#!/bin/sh\nprintf "%s|" "$@"\n', { mode: 0o700 })
  writeFileSync(path.join(dir, 'codex'), "#!/usr/bin/env node\nprocess.stdout.write(process.argv.slice(2).join('|') + '|')\n", { mode: 0o700 })
  const args = ['role=button label="Agora não"', 'dois  espaços', '']
  const expected = `${args.join('|')}|`
  expect((await run('iph', args, { env })).stdout).toBe(expected)
  expect((await run('codex', args, { env })).stdout).toBe(expected)
  const installed = path.join(path.sep, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  expect((await run(process.execPath, [installed, ...args], { env })).stdout).toBe(expected)
})
