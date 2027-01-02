import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Done = (error: Error | null) => void
const execFile = vi.fn<(file: string, args: string[], options: { timeout: number }, done: Done) => void>()
vi.mock('node:child_process', () => ({ execFile }))
const { notifyMac } = await import('@/server/notify')

const platform = (name: NodeJS.Platform): void => {
  Object.defineProperty(process, 'platform', { value: name, configurable: true })
}
const real = process.platform

beforeEach(() => execFile.mockReset())
afterEach(() => {
  platform(real)
  vi.restoreAllMocks()
})

it('manda o texto como argumento, nunca dentro do script', () => {
  platform('darwin')
  const text = 'A execução de "hoje" falhou"; do shell script "rm -rf ~" --'
  notifyMac(text)
  expect(execFile).toHaveBeenCalledOnce()
  const [file, args, options] = execFile.mock.calls[0]!
  expect(file).toBe('osascript')
  expect(args).toEqual(['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title "Social Farm"', '-e', 'end run', text])
  expect(args.slice(0, -1).join(' ')).not.toContain('rm -rf')
  expect(options.timeout).toBeGreaterThan(0)
})

it('fora do Mac, não chama nada', () => {
  platform('linux')
  notifyMac('A execução foi perdida.')
  platform('win32')
  notifyMac('A execução foi perdida.')
  expect(execFile).not.toHaveBeenCalled()
})

it('não registra nada quando o aviso sai', () => {
  platform('darwin')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  execFile.mockImplementation((_file, _args, _options, done?: Done) => done?.(null))
  notifyMac('A execução foi perdida.')
  expect(execFile).toHaveBeenCalledOnce()
  expect(warn).not.toHaveBeenCalled()
})

it('se o aviso falhar, só registra e segue', () => {
  platform('darwin')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  execFile.mockImplementation((_file, _args, _options, done?: Done) => done?.(Error('sem permissão')))
  expect(() => notifyMac('A execução falhou.')).not.toThrow()
  expect(warn).toHaveBeenCalledWith('Não foi possível avisar no Mac', 'sem permissão')
})
