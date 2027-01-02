// O que muda entre macOS, Linux e Windows para abrir e encerrar os processos da fila.
import { type SpawnOptions, execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const windows = process.platform === 'win32'

export const env = (): NodeJS.ProcessEnv => {
  // No Windows a variável costuma se chamar "Path". Com as duas grafias, só uma chegaria ao processo.
  const others = Object.entries(process.env).filter(([name]) => !windows || name.toUpperCase() !== 'PATH')
  return {
    ...Object.fromEntries(others),
    PATH: [
      process.env.PATH,
      // O npm instala o Codex e o Claude Code ao lado do Node, seja qual for o gerenciador de versões.
      path.dirname(process.execPath),
      path.join(homedir(), '.local/bin'),
      // Onde o Android Studio deixa o adb. No Windows, também as pastas do npm e do winget.
      ...(windows
        ? ['Roaming/npm', 'Local/Microsoft/WinGet/Links', 'Local/Android/Sdk/platform-tools'].map((folder) => path.join(homedir(), 'AppData', folder))
        : ['/opt/homebrew/bin', '/usr/local/bin', path.join(homedir(), 'Library/Android/sdk/platform-tools')]),
    ].join(path.delimiter),
  }
}

const agentPackages = { codex: '@openai/codex', claude: '@anthropic-ai/claude-code' }

/** Procura o `.exe` da IA ou, se ela veio do npm, o arquivo que o atalho `.cmd` abriria. */
export const findAgent = (name: keyof typeof agentPackages, folders: string[]): [file: string, ...args: string[]] | null => {
  for (const folder of folders) {
    const program = path.join(folder, `${name}.exe`)
    if (existsSync(program)) return [program]
    const root = path.join(folder, 'node_modules', agentPackages[name])
    const manifest = path.join(root, 'package.json')
    if (!existsSync(manifest)) continue
    const { bin }: { bin?: Record<string, string> } = JSON.parse(readFileSync(manifest, 'utf8'))
    if (!bin?.[name]) continue
    const file = path.join(root, bin[name])
    return file.endsWith('.exe') ? [file] : [process.execPath, file]
  }
  return null
}

/** Programa e primeiros argumentos da IA. No Windows, o atalho `.cmd` do npm não abre sem um shell. */
export const agentCommand = (name: keyof typeof agentPackages): [file: string, ...args: string[]] =>
  (windows && findAgent(name, (env().PATH ?? '').split(path.delimiter))) || [name]

/** Linha de comando de um processo, para conferir de quem ele é. Falha se ele não existir. */
export const commandLine = async (pid: number): Promise<string> => {
  const { stdout } = windows
    ? await run('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`], { windowsHide: true })
    : await run('ps', ['-ww', '-o', 'command=', '-p', String(pid)])
  return stdout
}

const errorCode = (error: unknown): unknown => error instanceof Error && 'code' in error ? error.code : undefined
const BUSY_CODES = new Set<unknown>(['EPERM', 'EACCES', 'EBUSY', 'ENOENT'])

/** No Windows, trocar e ler um arquivo ao mesmo tempo falha por um instante. Repete por até meio segundo. */
export const retryBusy = <T>(work: () => T): T => {
  for (let attempt = 1; ; attempt++) {
    try {
      return work()
    } catch (error) {
      if (!windows || attempt === 20 || !BUSY_CODES.has(errorCode(error))) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
}

/** Encerra o processo, se ele ainda existir. Com `tree`, leva junto o que ele abriu; no macOS e no Linux, ele precisa liderar o próprio grupo. */
export const kill = (pid: number, tree: boolean): void => {
  if (windows && tree) {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (error) => {
      if (error) console.warn('O taskkill não encerrou o processo', pid, error.message)
    })
    return
  }
  try {
    process.kill(tree ? -pid : pid, 'SIGKILL')
  } catch (error) {
    if (errorCode(error) !== 'ESRCH') throw error
  }
}

/** Abre um script do Node sem pai e sem terminal: fechar o painel, ou o que o abriu, não o derruba. */
export const launchDetached = (script: string, args: string[], log: number): void => {
  const options: SpawnOptions = { detached: true, env: env(), stdio: ['ignore', log, log], windowsHide: true }
  const child = windows
    ? spawn(process.execPath, [script, ...args], options)
    // O shell termina logo e deixa a fila solta. Só o macOS tem o caffeinate, que impede o Mac de dormir enquanto ela roda.
    : spawn('/bin/sh', ['-c', `nohup ${process.platform === 'darwin' ? 'caffeinate -i ' : ''}"$@" &`, 'sh', process.execPath, script, ...args], options)
  child.on('error', (error) => console.error('A fila do celular não abriu', error))
  child.unref()
}

/** No Windows, impede o computador de dormir até este processo terminar. */
export const keepAwake = (): void => {
  if (!windows) return
  // ES_CONTINUOUS | ES_SYSTEM_REQUIRED. O pedido vale enquanto o PowerShell estiver aberto.
  const script = `$power = Add-Type -PassThru -Name Power -Namespace Fila -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void]$power::SetThreadExecutionState([uint32]2147483649)
Wait-Process -Id ${process.pid}`
  const child = spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: 'ignore', windowsHide: true })
  child.on('error', (error) => console.warn('O computador pode dormir durante a fila', error.message))
  child.unref()
}
