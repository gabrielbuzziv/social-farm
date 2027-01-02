import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { ensureDataDirs, mediaDir } from '@/server/paths'
import { type Result, failure, success } from '@/lib/result'

const run = promisify(execFile)

const PHOTO_MAX_SIZE = 1600
const MEDIA_NAME = /^[\w-]+\.(jpg|png|webp)$/

const extensionByType: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export const contentTypeByExtension: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

export const isMediaName = (name: string): boolean => MEDIA_NAME.test(name)

export const readMedia = (name: string): Promise<Buffer> => readFile(path.join(mediaDir, name))

export const removeMedia = async (names: string[]): Promise<void> => {
  await Promise.all(names.filter(isMediaName).map((name) => rm(path.join(mediaDir, name), { force: true })))
}

/** O sips do macOS também lê HEIC, o formato padrão das fotos do iPhone. */
const convertWithSips = async (content: Buffer, target: string): Promise<void> => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'ugc-foto-'))
  try {
    const source = path.join(workDir, 'original')
    await writeFile(source, content)
    await run('/usr/bin/sips', [
      '--setProperty', 'format', 'jpeg',
      '--setProperty', 'formatOptions', '88',
      '--resampleHeightWidthMax', String(PHOTO_MAX_SIZE),
      source, '--out', target,
    ])
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

const isHeic = (content: Buffer): boolean => /^ftyp(hei|hev|mif1|msf1)/.test(content.toString('latin1', 4, 12))

/** Windows e Linux não têm o sips, e o sharp sozinho não lê o HEIC do iPhone. */
const convertWithSharp = async (content: Buffer, target: string): Promise<void> => {
  const { default: sharp } = await import('sharp')
  const toJpeg = (image: Buffer) =>
    sharp(image)
      .rotate()
      .resize({ width: PHOTO_MAX_SIZE, height: PHOTO_MAX_SIZE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 88 })
      .toFile(target)
  if (!isHeic(content)) {
    await toJpeg(content)
    return
  }
  const { default: convertHeic } = await import('heic-convert')
  const jpeg = await convertHeic({ buffer: content, format: 'JPEG', quality: 1 })
  await toJpeg(Buffer.from(jpeg))
}

const convertPhoto = process.platform === 'darwin' ? convertWithSips : convertWithSharp

export const savePhoto = async (photo: File): Promise<Result<string>> => {
  ensureDataDirs()
  const name = `foto-${randomUUID()}.jpg`
  try {
    await convertPhoto(Buffer.from(await photo.arrayBuffer()), path.join(mediaDir, name))
    await readMedia(name)
    return success(name)
  } catch (error) {
    console.error(`Falha ao salvar a foto ${photo.name}`, error)
    return failure(`Não consegui abrir "${photo.name}". Use uma imagem JPG, PNG, WebP ou HEIC.`)
  }
}

interface RemoteImage {
  content: Buffer
  extension: string
}

const fetchImage = async (url: string, label: string): Promise<RemoteImage | null> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' })
  const type = response.headers.get('content-type')?.split(';')[0] ?? ''
  const extension = extensionByType[type]
  if (!response.ok || !extension) {
    console.warn(`Imagem ${label} ignorada (HTTP ${response.status}, ${type || 'sem tipo'})`)
    return null
  }
  return { content: Buffer.from(await response.arrayBuffer()), extension }
}

const saveRemoteImage = async (url: string, label: string, toBaseName: (content: Buffer) => string): Promise<string | null> => {
  ensureDataDirs()
  try {
    const image = await fetchImage(url, label)
    if (!image) return null
    const name = `${toBaseName(image.content)}.${image.extension}`
    await writeFile(path.join(mediaDir, name), image.content)
    return name
  } catch (error) {
    console.warn(`Falha ao baixar a imagem ${label}`, error)
    return null
  }
}

/** Os links de imagem do TikTok expiram em horas, então a cópia local é a que o painel mostra. */
export const downloadImage = (url: string, baseName: string): Promise<string | null> =>
  saveRemoteImage(url, baseName, () => baseName)

/** O nome muda junto com a foto; com o mesmo nome, a tela aberta continuaria mostrando a antiga. */
export const downloadAvatar = (url: string, accountId: number): Promise<string | null> =>
  saveRemoteImage(url, `perfil-${accountId}`, (content) =>
    `perfil-${accountId}-${createHash('sha256').update(content).digest('hex').slice(0, 12)}`,
  )
