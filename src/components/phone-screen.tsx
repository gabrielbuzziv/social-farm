import { type ReactNode, useEffect, useState } from 'react'
import { LiveDot } from '@/components/live-dot'
import { cn } from '@/lib/utils'

const PAUSE_MS = 300
const RETRY_MS = 2000
/** Uma captura perdida é comum quando o agente está tocando na tela. */
const FAILURES_BEFORE_WARNING = 3

interface PhoneFeed {
  url: string | null
  lost: boolean
}

/** Pede uma imagem depois da outra, só com a aba à vista. */
const usePhoneFeed = (): PhoneFeed => {
  const [url, setUrl] = useState<string | null>(null)
  const [lost, setLost] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    let reading = false
    let failures = 0

    const read = async (): Promise<void> => {
      timer = undefined
      if (document.hidden) return
      reading = true
      let pause = PAUSE_MS
      try {
        const response = await fetch('/api/iphone/tela', { cache: 'no-store', signal })
        if (!response.ok) throw new Error(`A tela do aparelho respondeu ${response.status}`)
        const image = await response.blob()
        if (signal.aborted) return
        failures = 0
        setUrl(URL.createObjectURL(image))
        setLost(false)
      } catch (error) {
        if (signal.aborted) return
        failures += 1
        pause = RETRY_MS
        if (failures === FAILURES_BEFORE_WARNING) {
          console.error(error)
          setLost(true)
        }
      } finally {
        reading = false
      }
      timer = setTimeout(() => void read(), pause)
    }

    // Com a aba escondida a sequência para; ao voltar, só recomeça se não houver outra leitura a caminho.
    const resume = (): void => {
      if (!reading && timer === undefined) void read()
    }
    void read()
    document.addEventListener('visibilitychange', resume)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])

  // Cada imagem fica na memória do navegador até ser liberada.
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  return { url, lost }
}

interface PhoneScreenProps {
  /** Nome do aparelho. */
  device: string
  className?: string
}

/** Tela do aparelho ao vivo, só para olhar. */
export const PhoneScreen = ({ device, className }: PhoneScreenProps): ReactNode => {
  const { url, lost } = usePhoneFeed()
  const live = url !== null && !lost
  return (
    <figure className={cn('flex flex-col items-center gap-2.5', className)}>
      <div className="w-full rounded-[2rem] bg-neutral-950 p-1.5 shadow-lg ring-1 shadow-black/10 ring-foreground/10 dark:bg-[#2b3447] dark:shadow-black/40 dark:ring-foreground/20">
        <div className="aspect-[414/896] overflow-hidden rounded-[1.625rem] bg-neutral-900 dark:bg-black">
          {url && (
            <img
              src={url}
              alt={`Tela de ${device} neste momento`}
              className={cn('size-full object-contain transition-opacity duration-200', lost && 'opacity-40')}
            />
          )}
        </div>
      </div>
      <figcaption className="flex items-center gap-2 text-xs text-muted-foreground">
        <LiveDot active={live} />
        {live ? 'Ao vivo' : lost ? `Sem imagem de ${device}` : 'Conectando à tela…'}
      </figcaption>
    </figure>
  )
}
