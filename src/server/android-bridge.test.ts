import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { afterEach, beforeEach, expect, it } from 'vitest'

// A ponte e o adaptador são os de verdade. Só o adb e o agent-device, que falam com o aparelho, são simulados.
const PACKAGE = 'com.zhiliaoapp.musically'
type Node = Record<string, unknown>
let dir = ''
let child: ChildProcess
let output: AsyncIterator<string>
const file = (name: string): string => path.join(dir, name)
const calls = (): string[] => readFileSync(file('calls'), 'utf8').trim().split('\n')
const show = (list: Node[], front = PACKAGE): void => {
  writeFileSync(file('front'), front)
  writeFileSync(file('nodes'), JSON.stringify(list.map((node, index) => ({
    index, bundleId: PACKAGE, enabled: true, visibleToUser: true, type: 'android.widget.Button', clickable: true,
    rect: { x: 0, y: index * 100, width: 1080, height: 100 }, ...node,
  }))))
}
const call = async (name: string, args: object = {}): Promise<unknown> => {
  child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })}\n`)
  const { value, done } = await output.next()
  if (done) throw Error('A ponte foi interrompida.')
  return JSON.parse(JSON.parse(value).result.content[0].text)
}
const own = (handle: string): Node[] => [{ label: `@${handle}` }, { label: 'Seguidores', clickable: false, type: 'android.widget.TextView' }, { label: 'Editar' }]
const video: Node[] = [
  { label: 'Lia Estuda', identifier: `${PACKAGE}:id/title` }, { label: 'Curtir vídeo. 40 curtidas' },
  { label: 'Leia ou adicione comentários. 3 comentários' }, { label: 'Três apps para estudar sem internet', type: 'android.widget.TextView', clickable: false },
]

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ugc-android-'))
  writeFileSync(file('calls'), '')
  writeFileSync(file('adb'), `#!/bin/sh
echo "adb $*" >> '${file('calls')}'
case "$*" in
  *dumpsys*) echo "  topResumedActivity=ActivityRecord{1 u0 $(cat '${file('front')}')/.Main t9}"; echo "Physical density: 420"; echo "Override density: 320"; [ -f '${file('locked')}' ] && echo "isKeyguardShowing=true"; echo "  mWakefulness=Awake" ;;
  *'wm size'*) echo "Physical size: 1080x2400" ;;
esac
exit 0
`, { mode: 0o700 })
  writeFileSync(file('agent.mjs'), `import fs from 'node:fs'
const args = process.argv.slice(2)
if (args[0] !== 'snapshot') fs.appendFileSync(${JSON.stringify(file('calls'))}, 'agent ' + args.slice(0, args.indexOf('--platform')).join(' ') + '\\n')
const nodes = JSON.parse(fs.readFileSync(${JSON.stringify(file('nodes'))}, 'utf8'))
console.log(JSON.stringify({ success: true, data: { nodes, viewport: { width: 1080, height: 2400 } } }))
`)
  child = spawn(process.execPath, ['scripts/iphone-session.mjs', dir, 'nina.testa', '3', 'tiktok', 'android', 'R5CT'], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, SOCIAL_FARM_AGENT_DEVICE: file('agent.mjs') },
  })
  output = createInterface({ input: child.stdout! })[Symbol.asyncIterator]()
})
afterEach(() => {
  child.kill()
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
})

it('abre o app, confirma o perfil, assiste e curte no ponto certo da tela', async () => {
  show(own('bia'))
  expect(await call('abrir', { reiniciar: false })).toMatchObject({ rede: 'TikTok', segundosRestantes: null })
  expect(calls()).toContain(`agent open ${PACKAGE} --test-ime --no-snapshot`)
  expect(await call('iniciar')).toContain('Encontrei @bia')
  show(own('nina.testa'))
  expect(await call('iniciar')).toMatchObject({ segundosRestantes: 180 })
  show(video)
  expect(await call('assistir', { segundos: 1 })).toMatchObject({ autor: '@Lia Estuda' })
  await call('curtir', { autor: '@Lia Estuda' })
  // O segundo item fica entre 100 e 200 pixels. A densidade ajustada pela pessoa vale mais que a de fábrica.
  expect(calls()).toContain('agent press 540 150')
  expect(JSON.parse(readFileSync(file('progress.json'), 'utf8')).likes).toEqual(['@Lia Estuda'])
  await call('proximo')
  expect(calls()).toContain('adb -s R5CT shell input swipe 540 1728 540 576 260')
}, 60_000)

it('usa o Voltar do Android, protege o rascunho e não troca de conta durante a sessão', async () => {
  show(own('nina.testa'))
  await call('iniciar')
  const back = 'adb -s R5CT shell input keyevent KEYCODE_BACK'
  const field = { type: 'android.widget.EditText', editable: true, placeholder: 'Adicionar comentário…', focused: true }
  show([{ ...field, value: 'Boa dica' }])
  expect(await call('tocar', { alvo: 'Voltar' })).toContain('rascunho')
  expect(calls()).not.toContain(back)
  show([{ ...field, value: '', hintShowing: true }])
  await call('tocar', { alvo: 'Fechar comentários' })
  expect(calls()).toContain(back)
  show([{ label: '@bia' }, { label: 'Adicionar conta' }])
  expect(await call('tocar', { alvo: '@bia' })).toContain('Não troque de conta')
  expect(calls().filter((line) => line.startsWith('agent press'))).toEqual([])
}, 60_000)

it('para quando o perfil muda, quando a tela bloqueia ou quando outro app toma a frente', async () => {
  show(own('nina.testa'))
  await call('iniciar')
  show(video, 'com.android.vending')
  expect(await call('ler')).toContain('fora de foco')
  writeFileSync(file('locked'), '')
  expect(await call('ler')).toContain('Desbloqueie a tela')
  rmSync(file('locked'))
  show(own('bia'))
  expect(await call('ler')).toContain('Encontrei @bia')
  expect(existsSync(file('stop'))).toBe(true)
}, 60_000)

it('recusa o pedido de permissão que cobre o app ao abrir de novo', async () => {
  const permission = 'com.google.android.permissioncontroller'
  show([
    { label: 'Permitir', bundleId: permission, identifier: 'com.android.permissioncontroller:id/permission_allow_button' },
    { label: 'Não permitir', bundleId: permission, identifier: 'com.android.permissioncontroller:id/permission_deny_button' },
  ], permission)
  await call('abrir', { reiniciar: false })
  expect(calls().filter((line) => line.startsWith('agent'))).toEqual(['agent press 540 150', `agent open ${PACKAGE} --test-ime --no-snapshot`])
}, 60_000)
