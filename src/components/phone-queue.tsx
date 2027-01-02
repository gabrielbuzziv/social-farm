import { type ReactNode, createContext, use, useCallback, useEffect, useMemo, useState } from 'react'
import { useRevalidator } from 'react-router'
import type { AgentProblems } from '@/lib/agent'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import { type Result, failure, success } from '@/lib/result'
import type { PhoneCommand } from '@/schemas/iphone'

const ACTIVE_INTERVAL_MS = 2000
const IDLE_INTERVAL_MS = 15_000

const countDone = (jobs: PhoneJob[]): number => jobs.filter(({ status }) => status === 'done').length

/** O servidor não respondeu, diferente de responder recusando. */
const UNREACHABLE = 'O painel não responde. Confira se ele está aberto no terminal.'

interface PhoneReply {
  batch: PhoneBatch | null
  agents?: AgentProblems
}

const request = async (path: string, init: RequestInit): Promise<Result<PhoneReply>> => {
  try {
    const response = await fetch(path, init)
    const data: Partial<PhoneReply> & { error?: string } = await response.json()
    return response.ok ? success({ batch: data.batch ?? null, agents: data.agents }) : failure(data.error ?? 'Falha ao acessar o painel.')
  } catch (error) {
    console.error(error)
    return failure(UNREACHABLE)
  }
}

const readBatch = (): Promise<Result<PhoneReply>> => request('/api/iphone', { cache: 'no-store' })

/** Além de ler a fila, confere quais IAs estão conectadas. */
const checkPhone = (): Promise<Result<PhoneReply>> => request('/api/iphone?check=1', { cache: 'no-store' })

const sendCommand = (command: PhoneCommand): Promise<Result<PhoneReply>> =>
  request('/api/iphone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) })

interface PhoneQueueState {
  batch: PhoneBatch | null
  active: boolean
  completed: number
  busy: boolean
  /** Falha do último pedido. */
  error: string | null
  /** O painel parou de responder; volta sozinho quando ele reabrir. */
  offline: boolean
  check: () => Promise<Result<PhoneReply>>
  send: (command: PhoneCommand) => Promise<Result<PhoneReply>>
}

const PhoneQueueContext = createContext<PhoneQueueState | null>(null)

export const usePhoneQueue = (): PhoneQueueState => {
  const state = use(PhoneQueueContext)
  if (!state) throw new Error('usePhoneQueue precisa estar dentro de PhoneQueueProvider')
  return state
}

interface PhoneQueueProviderProps {
  children: ReactNode
}

/** Acompanha a fila: de 2 em 2 segundos enquanto roda, de 15 em 15 quando está parada. */
export const PhoneQueueProvider = ({ children }: PhoneQueueProviderProps): ReactNode => {
  const { revalidate } = useRevalidator()
  const [batch, setBatch] = useState<PhoneBatch | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = batch?.active ?? false
  const completed = batch ? countDone(batch.jobs) : 0

  useEffect(() => {
    if (busy) return
    let ignore = false
    const read = async (): Promise<void> => {
      const result = await readBatch()
      if (ignore) return
      setOffline(!result.ok && result.error === UNREACHABLE)
      setReadError(result.ok ? null : result.error)
      if (!result.ok) return
      const next = result.value.batch
      setBatch(next)
      // Uma sessão terminou ou a agenda abriu uma fila: os dados da página mudaram.
      if (active !== (next?.active ?? false) || (next?.active && countDone(next.jobs) !== completed)) void revalidate()
    }
    void read()
    const timer = setInterval(() => void read(), active ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS)
    return () => {
      ignore = true
      clearInterval(timer)
    }
  }, [active, busy, completed, revalidate])

  const track = useCallback(async (work: () => Promise<Result<PhoneReply>>): Promise<Result<PhoneReply>> => {
    setError(null)
    const result = await work()
    if (result.ok) setBatch(result.value.batch)
    else setError(result.error)
    return result
  }, [])

  const check = useCallback(() => track(checkPhone), [track])

  const send = useCallback(async (command: PhoneCommand): Promise<Result<PhoneReply>> => {
    setBusy(true)
    const result = await track(() => sendCommand(command))
    setBusy(false)
    return result
  }, [track])

  const state = useMemo(
    () => ({ batch, active, completed, busy, error: error ?? readError, offline, check, send }),
    [batch, active, completed, busy, error, readError, offline, check, send],
  )
  return <PhoneQueueContext value={state}>{children}</PhoneQueueContext>
}
