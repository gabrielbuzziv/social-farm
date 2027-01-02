import { mkdirSync } from 'node:fs'
import path from 'node:path'

/** O mesmo nome que `scripts/ensure-yt-dlp.mjs` baixa para cada sistema. */
const ytDlpFile = process.platform === 'darwin' ? 'yt-dlp_macos' : process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp_linux'

export const dataDir = process.env.UGC_DATA_DIR ?? path.join(process.cwd(), 'data')
export const mediaDir = path.join(dataDir, 'media')
export const ytDlpPath = path.join(process.cwd(), 'bin', 'yt-dlp', ytDlpFile)

export const ensureDataDirs = (): void => {
  mkdirSync(mediaDir, { recursive: true })
}
