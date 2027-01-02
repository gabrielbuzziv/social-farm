// O `vite.config.ts` importa este arquivo antes de existir o atalho `@/`: não importe nada do projeto aqui.

export const SCHEDULE_INTERVAL_MS = 30_000

interface PanelServer {
  once: (event: 'listening' | 'close', listener: () => void) => unknown
}

/**
 * Confere a agenda assim que o painel abre e, depois, de 30 em 30 segundos, até ele fechar.
 * Só o painel aberto por `pnpm dev` ou `pnpm start` confere: os testes e um `vite` avulso não abrem sessões sozinhos.
 */
export const watchSchedules = (
  server: PanelServer | null, check: () => Promise<void>, enabled = !!process.env.UGC_PAINEL,
): void => {
  if (!server || !enabled) return
  const run = (): void => {
    check().catch((error: unknown) => console.error('A agenda não foi conferida', error))
  }
  const timer = setInterval(run, SCHEDULE_INTERVAL_MS)
  server.once('listening', run)
  server.once('close', () => clearInterval(timer))
}
