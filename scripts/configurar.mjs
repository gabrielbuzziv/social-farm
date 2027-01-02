// Confere o que o painel precisa neste Mac e ajuda a instalar o que falta.
// No terminal, pergunta antes de cada passo. Sem terminal (um agente, por exemplo), só mostra o que fazer.
import './alias.mjs'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const { env, latestBatch } = await import('../src/server/iphone-runner.ts')
const { agentDrivers } = await import('../src/server/iphone-agents.ts')
const { agentIds, agents } = await import('../src/lib/agent.ts')
const { listDevices } = await import('../src/server/store.ts')

// Uma delas basta. `pnpm configurar claude`, `gpt` ou `grok` prepara a escolhida.
const agentSetups = {
  codex: { cli: 'Codex CLI', install: 'npm install -g @openai/codex', login: 'codex login' },
  claude: { cli: 'Claude Code', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login' },
  // O painel usa um login do Grok separado do pessoal.
  grok: { cli: 'Grok Build', install: 'curl -fsSL https://x.ai/cli/install.sh | bash', login: 'node scripts/grok-login.mjs' },
}
const IPH_INSTALL = 'curl -fsSL https://raw.githubusercontent.com/HyunSeob/iphone-cli/main/install.sh | sh'
const ADB_INSTALL = 'brew install --cask android-platform-tools'
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)

// O mesmo PATH da fila: se funciona aqui, funciona no painel.
const read = (command, args, extra = {}) => {
  const { status, stdout, stderr } = spawnSync(command, args, { env: { ...env(), ...extra }, encoding: 'utf8', timeout: 20_000 })
  return { ok: status === 0, stdout: stdout ?? '', stderr: stderr ?? '' }
}

const ok = (text) => console.log(`✓ ${text}`)
const missing = (text, command) => console.log(`✗ ${text}\n  Rode: ${command}`)

const ask = async (question) => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return (await terminal.question(`  ${question} `)).trim().toLowerCase()
  } finally {
    terminal.close()
  }
}
const confirm = async (question) => ['', 's', 'sim'].includes(await ask(`${question} [S/n]`))

/** Se faltar, oferece o comando e confere de novo. */
const ensure = async ({ check, ready, problem, command, question }) => {
  if (check()) {
    ok(ready)
    return true
  }
  missing(problem, command)
  if (!interactive || !(await confirm(question))) return false
  spawnSync('/bin/sh', ['-c', command], { env: env(), stdio: 'inherit' })
  if (check()) {
    ok(ready)
    return true
  }
  console.log(`✗ Ainda não deu certo. Confira a mensagem acima e rode "pnpm configurar" de novo.`)
  return false
}

const phoneReady = () => {
  const { stdout } = read('iph', ['devices'])
  if (!stdout.trim().startsWith('{')) return false
  return (JSON.parse(stdout).devices ?? []).some((device) => device.ready)
}

const androidReady = () => {
  const { ok: listed, stdout } = read('adb', ['devices'])
  return listed && stdout.split('\n').slice(1).some((line) => /\tdevice$/.test(line.trim()))
}

const agentReady = (id) => {
  const { command, status, connected, env: own } = agentDrivers[id]
  const { ok: finished, stdout, stderr } = read(command, status, own)
  return finished && connected?.(stdout + stderr) !== false
}

const agentSteps = (id) => {
  const { cli, install, login } = agentSetups[id]
  return [
    {
      check: () => read(agentDrivers[id].command, ['--version']).ok,
      ready: `${cli} instalado`,
      problem: `O ${cli} não está instalado.`,
      command: install,
      question: 'Instalar agora?',
    },
    {
      check: () => agentReady(id),
      ready: `${agents[id].name} conectado à sua conta`,
      problem: `O ${agents[id].name} ainda não está conectado à sua conta.`,
      command: login,
      question: 'Entrar agora? O navegador vai abrir.',
    },
  ]
}

const ensureAll = async (steps) => {
  for (const step of steps) if (!(await ensure(step))) return false
  return true
}

const setupOf = (id) => `pnpm configurar ${agents[id].setup}`

/** Sem pedido no comando, basta uma IA conectada; se não houver nenhuma, a pessoa escolhe. */
const ensureAgents = async (wanted) => {
  if (wanted.length > 0) return ensureAll(wanted.flatMap(agentSteps))
  const ready = agentIds.filter(agentReady)
  if (ready.length > 0) {
    for (const id of ready) ok(`${agents[id].name} conectado à sua conta`)
    for (const id of agentIds) if (!ready.includes(id)) console.log(`  Para usar também o ${agents[id].name}, rode: ${setupOf(id)}`)
    return true
  }
  missing('Nenhuma IA conectada. Escolha quem vai conduzir as sessões.', agentIds.map(setupOf).join(' ou '))
  if (!interactive) return false
  const answer = await ask(`${agentIds.map((id, index) => `${index + 1}) ${agents[id].name}`).join('   ')}   Qual?`)
  const chosen = agentIds.find((id, index) => answer === String(index + 1) || answer === agents[id].setup)
  if (chosen) return ensureAll(agentSteps(chosen))
  console.log('✗ Nenhuma IA escolhida.')
  return false
}

const iphoneSteps = [
  {
    check: () => read('iph', ['--version']).ok,
    ready: 'iPhone CLI (iph) instalado',
    problem: 'O iPhone CLI (iph) não está instalado.',
    command: IPH_INSTALL,
    question: 'Baixar e instalar agora?',
  },
  {
    check: phoneReady,
    ready: 'iPhone pronto',
    problem: 'Nenhum iPhone pronto. Conecte o cabo, desbloqueie e toque em Confiar.',
    command: 'iph setup --human',
    question: 'Preparar o iPhone agora?',
  },
]

const androidSteps = [
  {
    check: () => read('adb', ['--version']).ok,
    ready: 'adb instalado',
    problem: 'O adb, que conversa com o Android, não está instalado.',
    command: ADB_INSTALL,
    question: 'Instalar agora pelo Homebrew?',
  },
  {
    check: androidReady,
    ready: 'Android pronto',
    problem: 'Nenhum Android pronto. Em Configurações → Sobre o telefone, toque 7 vezes em Número da versão. Depois ative a Depuração USB em Opções do desenvolvedor, conecte o cabo e toque em Permitir.',
    command: 'adb wait-for-usb-device',
    question: 'Esperar o Android conectar?',
  },
]

const phoneSteps = { iphone: iphoneSteps, android: androidSteps }

/** O que o comando pediu: IAs, aparelhos ou os dois, em qualquer ordem. */
const readRequest = () => {
  const asked = [...new Set(process.argv.slice(2).map((value) => value.toLowerCase()))]
  const agentOf = (value) => agentIds.find((id) => agents[id].setup === value)
  const isSystem = (value) => Object.hasOwn(phoneSteps, value)
  const unknown = asked.find((value) => !agentOf(value) && !isSystem(value))
  if (unknown) {
    const options = [...agentIds.map((id) => agents[id].setup), ...Object.keys(phoneSteps)]
    console.log(`✗ Não conheço "${unknown}". Depois de pnpm configurar, use ${options.join(', ')}.`)
    return null
  }
  return { agents: asked.map(agentOf).filter(Boolean), systems: asked.filter(isSystem) }
}

/** Sem pedido no comando: a pessoa escolhe na hora ou, sem terminal, valem os aparelhos que já estão no painel. */
const chooseSystems = async () => {
  if (!interactive) return [...new Set(listDevices().map(({ system }) => system === 'ios' ? 'iphone' : 'android'))]
  const answer = await ask('Qual celular você vai usar? 1 iPhone, 2 Android, 3 os dois [1]')
  return { 2: ['android'], 3: ['iphone', 'android'] }[answer] ?? ['iphone']
}

const main = async () => {
  if (process.platform !== 'darwin') {
    console.log('✗ O painel só funciona no macOS.')
    return false
  }
  // O preparo do aparelho envia gestos e atrapalharia uma sessão em andamento.
  if (latestBatch()?.active) {
    console.log('✗ Há uma fila rodando no celular. Espere terminar ou pare a fila no painel.')
    return false
  }
  const asked = readRequest()
  if (!asked) return false
  if (!(await ensureAgents(asked.agents))) return false
  const systems = asked.systems.length > 0 ? asked.systems : await chooseSystems()
  return ensureAll(systems.flatMap((system) => phoneSteps[system]))
}

if (await main()) console.log('\nTudo pronto. Rode "pnpm dev" e abra http://127.0.0.1:4477')
else {
  console.log('\nO painel já abre com "pnpm dev". Só as sessões no celular dependem destes passos.')
  process.exitCode = 1
}
