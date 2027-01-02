// Controla um Android com os mesmos comandos e respostas em JSON do `iph`, para a ponte e a fila tratarem os dois igual.
// O agent-device lê a tela, toca e digita. O adb informa o app em foco, tira a foto da tela e lista os aparelhos.
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { platforms } from '../src/lib/platform.ts'
import { findTarget, readTree } from './android-tree.mjs'

const run = promisify(execFile)
const argv = process.argv.slice(2)
const serial = argv[0] === '--serial' ? argv.splice(0, 2)[1] : undefined
const [verb, ...args] = argv

// Uma pasta própria evita disputar o processo de fundo com outro agent-device deste computador.
const agentEnv = { ...process.env, AGENT_DEVICE_STATE_DIR: process.env.SOCIAL_FARM_AGENT_STATE ?? path.join(homedir(), '.social-farm/agent-device') }
const agentBin = process.env.SOCIAL_FARM_AGENT_DEVICE ?? fileURLToPath(new URL('../node_modules/agent-device/bin/agent-device.mjs', import.meta.url))
const permissionApp = /permissioncontroller|packageinstaller/

const problem = (code, message, extra = {}) =>
  Object.assign(Error(message), { answer: { ok: false, error: { code, message }, ...extra } })

const adb = async (...command) => {
  try {
    const { stdout } = await run('adb', [...(serial ? ['-s', serial] : []), ...command], { timeout: 15_000, maxBuffer: 64e6, encoding: 'buffer', windowsHide: true })
    return stdout
  } catch (error) {
    if (error.code === 'ENOENT') throw problem('adb_missing', 'O adb não está instalado neste computador.')
    if (error.killed) throw problem('ax_timeout', 'O Android demorou a responder.')
    const detail = String(error.stderr ?? '')
    if (/unauthorized/.test(detail)) throw problem('unauthorized', 'Permita a depuração USB na tela do Android.')
    if (/not found|offline|no devices/.test(detail)) throw problem('not_connected', 'O Android não está conectado.')
    throw problem('adb_failed', detail.trim().slice(0, 300) || 'O adb falhou.')
  }
}
const shell = async (command) => String(await adb('shell', command)).replaceAll('\r', '')

const agent = async (...command) => {
  let output
  try {
    output = (await run(process.execPath, [agentBin, ...command, '--platform', 'android', '--serial', serial, '--session', `farm-${serial.replace(/\W/g, '-')}`, '--json'],
      { env: agentEnv, timeout: 25_000, maxBuffer: 16e6, windowsHide: true })).stdout
  } catch (error) {
    if (error.killed) throw problem('ax_timeout', 'O Android demorou a responder.')
    output = String(error.stdout ?? '')
    if (!output.trim().startsWith('{')) throw problem('agent_failed', String(error.stderr ?? error.message).trim().slice(0, 300))
  }
  const answer = JSON.parse(output)
  if (!answer.success) throw problem(/timeout/i.test(answer.error?.code) ? 'ax_timeout' : 'agent_failed', answer.error?.message ?? 'O agent-device falhou.')
  return answer.data
}

/** App em foco, tamanho do ponto e bloqueio, em uma única ida ao aparelho. */
const status = async () => {
  const output = await shell('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"; wm density; dumpsys window | grep -m1 -E "isKeyguardShowing=|mDreamingLockscreen=|isStatusBarKeyguard="; dumpsys power | grep -m1 mWakefulness=')
  const density = Number([...output.matchAll(/density: (\d+)/g)].at(-1)?.[1] ?? 160)
  return {
    bundle: /ResumedActivity[^\n]*?\s([\w.]+)\/[\w.$]+/.exec(output)?.[1] ?? '',
    scale: density / 160,
    locked: /(?:isKeyguardShowing|mDreamingLockscreen|isStatusBarKeyguard)=true/.test(output) || /mWakefulness=(?:Asleep|Dozing)/.test(output),
  }
}

const platformOf = (bundle) => Object.keys(platforms).find((name) => platforms[name].android === bundle)

const look = async () => {
  const [{ bundle, scale, locked }, { nodes, viewport }] = await Promise.all([status(), agent('snapshot', '--raw')])
  if (locked) throw problem('locked', 'Desbloqueie a tela do Android.')
  return { bundle, scale, nodes, elements: readTree(nodes, { bundle, platform: platformOf(bundle), scale, viewport }) }
}

const press = ({ x, y }, scale) => agent('press', String(Math.round(x * scale)), String(Math.round(y * scale)))

const launch = async (bundle, ...options) => {
  // Um pedido de permissão fica por cima do app. Recusar é a única resposta que a sessão pode dar.
  const { bundle: front } = await status()
  if (permissionApp.test(front)) {
    const { nodes } = await agent('snapshot', '--raw')
    const deny = nodes.find((n) => /:id\/permission_(?:deny|no_upgrade)\w*button$/.test(n.identifier ?? ''))
    if (deny) await agent('press', String(Math.round(deny.rect.x + deny.rect.width / 2)), String(Math.round(deny.rect.y + deny.rect.height / 2)))
    else await shell('input keyevent KEYCODE_BACK')
  }
  // O teclado auxiliar é o único que aceita acentos. O comando `close` devolve o teclado da pessoa.
  await agent('open', bundle, '--test-ime', '--no-snapshot', ...(options.includes('--restart') ? ['--relaunch'] : []))
  return {}
}

const tap = async (target) => {
  // Um ponto dispensa a leitura. Um rótulo é procurado de novo, caso a tela tenha se movido.
  if (/^\d+,\d+$/.test(target)) await press(findTarget([], target), (await status()).scale)
  else {
    const { elements, scale } = await look()
    await press(findTarget(elements, target), scale)
  }
  return {}
}

const swipe = async (gesture, _flag, duration = '260') => {
  const { scale } = await status()
  let points = /^\d+(?:,\d+){3}$/.test(gesture) ? gesture.split(',').map((value) => Math.round(value * scale)) : null
  if (!points) {
    const [, width, height] = /(\d+)x(\d+)\s*$/.exec(await shell('wm size')).map(Number)
    const x = Math.round(width / 2)
    const [low, high] = [Math.round(height * 0.72), Math.round(height * 0.24)]
    points = gesture === 'up' ? [x, low, x, high] : [x, high, x, low]
  }
  await shell(`input swipe ${points.join(' ')} ${Number(duration)}`)
  return {}
}

const fieldOf = (elements) => {
  const fields = elements.filter((e) => ['text_field', 'search_field'].includes(e.role))
  return fields.find((e) => e.focused) ?? (fields.length === 1 ? fields[0] : undefined)
}

const type = async (text, option) => {
  const submit = option === '--submit'
  let { elements, scale } = await look()
  let field = fieldOf(elements)
  if (submit && field && !field.focused) {
    // No Instagram, tocar na busca abre outra tela com um campo novo.
    await press(findTarget([], `${Math.round(field.frame.x + field.frame.w / 2)},${Math.round(field.frame.y + field.frame.h / 2)}`), scale)
    await wait(900)
    ;({ elements, scale } = await look())
    field = fieldOf(elements)
  }
  if (!field?.focused) throw problem('no_focus', 'Nenhum campo de texto está em foco.', { sent: false })
  // Uma busca nova substitui a anterior.
  if (submit && field.value) await shell(`input keyevent KEYCODE_MOVE_END${' KEYCODE_DEL'.repeat(field.value.length)}`)
  await agent('type', text)
  const value = fieldOf((await look()).elements)?.value
  if (value !== text) throw problem('type_not_verified', 'O texto digitado não confere com o campo.', { sent: true, submit_sent: false, value })
  if (submit) await shell('input keyevent KEYCODE_ENTER')
  return { value, sent: true, submit_sent: submit }
}

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const screenshot = async (_flag, file) => {
  const [image, { scale }] = await Promise.all([adb('exec-out', 'screencap', '-p'), status()])
  // Em aparelhos dobráveis o Android escreve um aviso antes da imagem.
  const start = image.indexOf(png)
  if (start < 0) throw problem('screenshot_failed', 'O Android não devolveu a imagem da tela.')
  const data = image.subarray(start)
  writeFileSync(file, data)
  // Dois pixels por ponto, como no iPhone: basta para ler a tela e pesa menos para a IA.
  const height = Math.round((data.readUInt32BE(20) / scale) * 2)
  if (height >= data.readUInt32BE(20)) return {}
  if (process.platform === 'darwin') await run('sips', ['--resampleHeight', String(height), file], { timeout: 8000 })
  else {
    const { default: sharp } = await import('sharp')
    await sharp(data).resize({ height }).png().toFile(file)
  }
  return {}
}

const button = async (name) => {
  const key = { home: 'KEYCODE_HOME', back: 'KEYCODE_BACK' }[name]
  if (!key) throw problem('unknown_button', 'Botão desconhecido.')
  await shell(`input keyevent ${key}`)
  return {}
}

const devices = async () => {
  const lines = String(await adb('devices', '-l')).split('\n').slice(1).filter((line) => line.trim())
  return {
    devices: await Promise.all(lines.map(async (line) => {
      const [id, state] = line.trim().split(/\s+/)
      const model = /model:(\S+)/.exec(line)?.[1]?.replaceAll('_', ' ')
      if (state !== 'device') return { serial: id, model, ready: false, state }
      const { stdout } = await run('adb', ['-s', id, 'shell', 'getprop ro.product.marketname; getprop ro.config.marketing_name; getprop ro.product.brand; getprop ro.product.model'], { timeout: 5000, windowsHide: true })
      const [market, marketing, brand = '', plain = model] = stdout.replaceAll('\r', '').split('\n').map((value) => value.trim())
      const full = plain?.toLowerCase().startsWith(brand.toLowerCase()) ? plain : `${brand.charAt(0).toUpperCase()}${brand.slice(1)} ${plain}`
      return { serial: id, model: market || marketing || full, ready: true, state: 'ready' }
    })),
  }
}

const read = async () => {
  const { bundle, elements } = await look()
  return { apps: [{ bundle_id: bundle }], elements }
}

const close = async () => {
  await agent('close')
  return {}
}

const verbs = { devices, read, launch, tap, swipe, type, screenshot, button, close }

try {
  if (!Object.hasOwn(verbs, verb)) throw problem('unknown_command', `Comando desconhecido. Use ${Object.keys(verbs).join(', ')}.`)
  if (verb !== 'devices' && !serial) throw problem('no_serial', 'Informe o aparelho com --serial.')
  console.log(JSON.stringify({ ok: true, ...(await verbs[verb](...args)) }))
} catch (error) {
  console.log(JSON.stringify(error.answer ?? { ok: false, error: { code: 'unexpected', message: error.message } }))
  process.exitCode = 1
}
