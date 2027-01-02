import { useEffect } from 'react'
import { useRevalidator } from 'react-router'

const INTERVAL_MS = 30_000

/** Busca os dados da página de tempos em tempos e ao voltar para a aba. Para telas que mudam sem ninguém clicar. */
export const useRefresh = (): void => {
  const { revalidate } = useRevalidator()
  useEffect(() => {
    const refresh = (): void => {
      if (document.visibilityState === 'visible') void revalidate()
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, INTERVAL_MS)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [revalidate])
}
