import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-media-'))
process.env.UGC_DATA_DIR = dir
const { readMedia, savePhoto } = await import('@/server/media')

afterAll(() => rmSync(dir, { recursive: true, force: true }))

const image = sharp({ create: { width: 2000, height: 1000, channels: 4, background: '#ff000080' } })

it.each(['png', 'jpeg', 'webp'] as const)('salva %s como JPG no tamanho máximo', async (format) => {
  const content = await image.clone().toFormat(format).toBuffer()
  const result = await savePhoto(new File([new Uint8Array(content)], `foto.${format}`))
  if (!result.ok) throw new Error(result.error)
  expect(await sharp(await readMedia(result.value)).metadata()).toMatchObject({ format: 'jpeg', width: 1600, height: 800 })
})

it('recusa um arquivo que não é imagem', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await savePhoto(new File(['texto'], 'nota.png'))).toMatchObject({ ok: false })
})
