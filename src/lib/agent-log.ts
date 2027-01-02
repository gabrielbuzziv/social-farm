export interface AgentLogEntry {
  at: number
  kind: 'message' | 'tool' | 'error'
  text: string
}

const MAX_TEXT = 1500
const shorten = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text)

interface CodexItem {
  type?: string
  text?: string
  tool?: string
  arguments?: object
  message?: string
  status?: string
  error?: { message?: string } | null
  result?: { content?: { type: string; text?: string }[] } | null
}

interface CodexEvent {
  type?: string
  message?: string
  error?: { message?: string }
  item?: CodexItem
}

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    // Nem todo texto do agente é JSON; quem chama usa o original.
    return text
  }
}

/** A resposta final vem no formato do relatório; para ler, só as notas interessam. */
const messageText = (text: string): string => {
  const value = readJson(text)
  return typeof value === 'object' && value !== null && 'notes' in value ? `Relatório: ${String(value.notes)}` : text
}

interface BridgeOutput {
  /** Papel, texto, valor e posição de cada item da tela. */
  tela?: [string, string | null, ...unknown[]][]
  autor?: string
  segundosRestantes?: number | null
}

/** A ponte repete a conta e a rede em toda resposta; aqui fica só o que muda. */
const outputText = (value: unknown): string => {
  if (typeof value !== 'object' || value === null) return String(value)
  // O Codex às vezes entrega a captura embrulhada em texto.
  if ('content' in value) return 'imagem'
  const { tela, autor, segundosRestantes }: BridgeOutput = value
  if (segundosRestantes === null && !tela) return 'cronômetro não iniciado'
  const labels = tela?.map(([, label, value]) => label && value === 'selecionado' ? `${label} (selecionado)` : label)
    .filter(Boolean).join(' | ')
  return [autor, typeof segundosRestantes === 'number' && `faltam ${segundosRestantes} s`, labels].filter(Boolean).join(' · ')
}

/** As imagens ficam de fora: cada captura tem mais de 1 MB. */
const toolText = ({ tool, arguments: args = {}, result, error }: CodexItem): string => {
  const values = Object.values(args).map(String).join(', ')
  const output = error?.message ?? (result?.content ?? []).map(({ type, text }) => {
    return type === 'image' ? 'imagem' : outputText(readJson(text ?? ''))
  }).join(' ')
  return `${tool}(${values})${output ? ` → ${output}` : ''}`
}

const entryOf = ({ type, message, error, item }: CodexEvent): Omit<AgentLogEntry, 'at'> | null => {
  if (type === 'error' || type === 'turn.failed') return { kind: 'error', text: error?.message ?? message ?? 'Falha no GPT.' }
  if (type !== 'item.completed' || !item) return null
  if (item.type === 'agent_message') return { kind: 'message', text: messageText(item.text ?? '') }
  if (item.type === 'mcp_tool_call') return { kind: item.status === 'failed' ? 'error' : 'tool', text: toolText(item) }
  if (item.type === 'error') return { kind: 'error', text: item.message ?? 'Falha no GPT.' }
  return null
}

/** Traduz uma linha de `codex exec --json`. Devolve nulo para as que não dizem nada a quem lê. */
export const codexLogEntry = (event: object, at: number): AgentLogEntry | null => {
  const entry = entryOf(event)
  if (!entry?.text) return null
  return { at, kind: entry.kind, text: shorten(entry.text) }
}

interface ClaudeBlock {
  type: string
  text?: string
  id?: string
  name?: string
  input?: object
  tool_use_id?: string
  is_error?: boolean
  content?: string | { type: string; text?: string }[]
}

export interface ClaudeEvent {
  type?: string
  subtype?: string
  session_id?: string
  message?: { model?: string; content?: string | ClaudeBlock[] }
  is_error?: boolean
  api_error_status?: number | null
  result?: string
  errors?: string[]
  structured_output?: object
}

const BRIDGE_PREFIX = 'mcp__ugc__'
/** O Claude entrega o relatório final chamando esta ferramenta. */
const REPORT_TOOL = 'StructuredOutput'

/**
 * Traduz as linhas de `claude -p --output-format stream-json`.
 * A chamada da ferramenta e a resposta chegam em linhas separadas e viram uma só no log.
 */
export const claudeLogReader = (name = 'Claude'): ((event: ClaudeEvent, at: number) => AgentLogEntry[]) => {
  const calls = new Map<string, ClaudeBlock>()

  const blockEntry = (block: ClaudeBlock): Omit<AgentLogEntry, 'at'> | null => {
    if (block.type === 'text') return { kind: 'message', text: messageText(block.text ?? '') }
    if (block.type === 'tool_use') {
      calls.set(block.id ?? '', block)
      return block.name === REPORT_TOOL ? { kind: 'message', text: messageText(JSON.stringify(block.input)) } : null
    }
    if (block.type !== 'tool_result') return null
    const call = calls.get(block.tool_use_id ?? '')
    calls.delete(block.tool_use_id ?? '')
    if (call?.name === REPORT_TOOL && !block.is_error) return null
    const parts = typeof block.content === 'string' ? [{ type: 'text', text: block.content }] : block.content
    // Junto de cada captura, o Claude Code informa onde guardou o arquivo.
    const content = parts?.filter(({ text }) => !text?.startsWith('[Image: source:'))
    const tool = call?.name?.replace(BRIDGE_PREFIX, '') ?? 'ferramenta'
    return { kind: block.is_error ? 'error' : 'tool', text: toolText({ tool, arguments: call?.input, result: { content } }) }
  }

  return ({ type, message, is_error, result, errors }, at) => {
    if (type === 'result') {
      if (!is_error) return []
      return [{ at, kind: 'error', text: shorten(result || errors?.join(' ') || `Falha no ${name}.`) }]
    }
    // Uma falha do serviço também vem como fala; o resultado já a registra.
    if ((type !== 'assistant' && type !== 'user') || message?.model === '<synthetic>' || !Array.isArray(message?.content)) return []
    return message.content.map(blockEntry)
      .filter((entry) => entry !== null)
      .filter(({ text }) => text !== '')
      .map(({ kind, text }) => ({ at, kind, text: shorten(text) }))
  }
}

interface GrokCall {
  tool_name?: string
  tool_input?: object
}

/** O Grok embrulha a resposta da ponte em `{"output":{"OkayOutput":"..."}}`, ou `Error`, e manda a captura como endereço `data:` ou avisa que ela vai em separado. */
const grokContent = (content: ClaudeBlock['content']): ClaudeBlock['content'] => {
  if (typeof content !== 'string') return content
  const value = readJson(content)
  if (typeof value !== 'object' || value === null || !('output' in value)) return content
  const [text]: unknown[] = Object.values(value.output ?? {})
  if (typeof text !== 'string') return content
  return /^(?:data:image\/|\[image content )/.test(text) ? [{ type: 'image' }] : text
}

/** O Grok chama a ponte por `use_tool`, com o nome `ugc__ler` dentro. */
const grokBlock = (block: ClaudeBlock): ClaudeBlock => {
  if (block.type === 'tool_result') return { ...block, content: grokContent(block.content) }
  if (block.type !== 'tool_use' || block.name !== 'use_tool') return block
  const { tool_name: name = block.name, tool_input: input }: GrokCall = block.input ?? {}
  return { ...block, name: name.replace(/^ugc__/, ''), input }
}

/** O erro do serviço vem como um JSON depois de `Internal error:`; só a primeira linha da mensagem interessa. */
const grokError = (text: string): string => {
  const value = readJson(text.replace(/^Internal error:\s*/, ''))
  const message = typeof value === 'object' && value !== null && 'message' in value ? String(value.message) : text
  return message.split('\n')[0] ?? message
}

/** Traduz as linhas de `grok --output-format streaming-messages-json`, quase iguais às do Claude. */
export const grokLogReader = (): ((event: ClaudeEvent, at: number) => AgentLogEntry[]) => {
  const read = claudeLogReader('Grok')
  return (event, at) => {
    const { message, errors } = event
    const content = Array.isArray(message?.content) ? message.content.map(grokBlock) : message?.content
    return read({ ...event, message: message && { ...message, content }, errors: errors?.map(grokError) }, at)
      // Com o formato do relatório exigido, ele preenche um relatório vazio antes de cada chamada. A busca só lista as ferramentas da ponte.
      .filter(({ kind, text }) => kind === 'error' || (text !== 'Relatório: ' && !text.startsWith('search_tool(')))
  }
}
