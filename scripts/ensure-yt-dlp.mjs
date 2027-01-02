// Baixa o yt-dlp oficial para bin/ e o renova a cada 14 dias.
// O TikTok muda com frequência e uma versão antiga para de ler os vídeos.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000
const RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
// No macOS o zip abre mais rápido que o arquivo único. Nos outros sistemas, o download já é o programa.
const FILE = { darwin: 'yt-dlp_macos', win32: 'yt-dlp.exe' }[process.platform] ?? 'yt-dlp_linux'
const ASSET = process.platform === 'darwin' ? `${FILE}.zip` : FILE

const binDir = path.join(import.meta.dirname, '..', 'bin')
const installDir = path.join(binDir, 'yt-dlp')
const executable = path.join(installDir, FILE)

const download = async (name) => {
  const response = await fetch(`${RELEASE_URL}/${name}`, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`Download de ${name} falhou (HTTP ${response.status})`)
  return Buffer.from(await response.arrayBuffer())
}

const install = async () => {
  const [archive, sums] = await Promise.all([download(ASSET), download('SHA2-256SUMS')])
  const expected = sums
    .toString('utf8')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, name]) => name === ASSET)?.[0]
  const actual = createHash('sha256').update(archive).digest('hex')
  if (!expected || expected !== actual) throw new Error('A soma de verificação do yt-dlp não confere')

  mkdirSync(binDir, { recursive: true })
  const stagingDir = path.join(binDir, 'yt-dlp.novo')
  rmSync(stagingDir, { recursive: true, force: true })
  if (process.platform === 'darwin') {
    const zipPath = path.join(binDir, ASSET)
    writeFileSync(zipPath, archive)
    execFileSync('/usr/bin/ditto', ['-x', '-k', zipPath, stagingDir])
    rmSync(zipPath)
  } else {
    mkdirSync(stagingDir)
    writeFileSync(path.join(stagingDir, FILE), archive, { mode: 0o755 })
  }
  rmSync(installDir, { recursive: true, force: true })
  renameSync(stagingDir, installDir)
  const now = new Date()
  utimesSync(executable, now, now)
}

const installed = existsSync(executable)
const isFresh = installed && Date.now() - statSync(executable).mtimeMs < MAX_AGE_MS

if (!isFresh) {
  console.log(installed ? 'Atualizando o leitor do TikTok (yt-dlp)…' : 'Baixando o leitor do TikTok (yt-dlp)…')
  try {
    await install()
    console.log('Leitor do TikTok pronto.')
  } catch (error) {
    if (!installed) throw error
    console.warn(`Não consegui atualizar o yt-dlp, sigo com a versão atual: ${error.message}`)
  }
}
