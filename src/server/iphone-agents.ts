import type { AgentId } from '@/lib/agent'
import { type AgentLogEntry, type ClaudeEvent, claudeLogReader, codexLogEntry } from '@/lib/agent-log'

interface AgentRun {
  /** Comando que abre a ponte, a única ferramenta que a IA recebe. */
  bridge: { command: string; args: string[] }
  /** Formato do relatório final. */
  schema: object
  /** Conversa a continuar. */
  thread: string | null
}

interface AgentOutput {
  thread?: string
  entries: AgentLogEntry[]
  /** Por que a IA parou. */
  failure?: string
  /** O serviço da IA caiu; não é um problema da conta. */
  outage?: boolean
  /** Relatório final, para a IA que não grava `result.json` sozinha. */
  report?: object
}

interface AgentDriver {
  /** Termina com erro se a pessoa não entrou na conta. */
  status: string[]
  env: Record<string, string>
  args: (run: AgentRun) => string[]
  /** Uma leitura por execução: o Claude separa a chamada da ferramenta e a resposta dela. */
  reader: () => (line: string, at: number) => AgentOutput
}

/** A pasta da sessão já é a atual e tem `schema.json`. O prompt vai pela entrada padrão. */
export const agentDrivers: Record<AgentId, AgentDriver> = {
  codex: {
    status: ['login', 'status'],
    env: {},
    args: ({ bridge, thread }) => [
      'exec',
      ...(thread ? ['resume'] : []),
      '--ignore-user-config',
      '--disable', 'shell_tool',
      '--disable', 'unified_exec',
      '--disable', 'multi_agent',
      '--skip-git-repo-check',
      '--json',
      '-c',
      `mcp_servers.ugc={command=${JSON.stringify(bridge.command)},args=${JSON.stringify(bridge.args)}` +
        ',required=true,default_tools_approval_mode="approve",tool_timeout_sec=120}',
      '-c', 'sandbox_mode="read-only"',
      '--output-schema', 'schema.json',
      '-o', 'result.json',
      ...(thread ? [thread] : []),
      '-',
    ],
    reader: () => (line, at) => {
      const event = JSON.parse(line)
      const entry = codexLogEntry(event, at)
      return {
        thread: event.type === 'thread.started' ? event.thread_id : undefined,
        entries: entry ? [entry] : [],
        failure: event.type === 'error' || event.type === 'turn.failed' ? entry?.text : undefined,
      }
    },
  },
  claude: {
    status: ['auth', 'status'],
    env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_TOOL_SEARCH: 'false', MCP_TOOL_TIMEOUT: '120000' },
    args: ({ bridge, schema, thread }) => [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      // Sem terminal, sem arquivos e sem a configuração pessoal: só a ponte.
      '--tools', '',
      '--setting-sources', '',
      '--strict-mcp-config',
      '--mcp-config', JSON.stringify({ mcpServers: { ugc: { type: 'stdio', ...bridge } } }),
      '--allowedTools', 'mcp__ugc',
      '--permission-mode', 'dontAsk',
      '--disable-slash-commands',
      '--json-schema', JSON.stringify(schema),
      ...(thread ? ['--resume', thread] : []),
    ],
    reader: () => {
      const log = claudeLogReader()
      return (line, at) => {
        const event: ClaudeEvent = JSON.parse(line)
        const entries = log(event, at)
        const failed = event.type === 'result' && event.is_error === true
        return {
          thread: event.type === 'system' && event.subtype === 'init' ? event.session_id : undefined,
          entries,
          failure: failed ? entries[0]?.text : undefined,
          outage: failed && (event.api_error_status ?? 0) >= 500,
          report: event.type === 'result' ? event.structured_output : undefined,
        }
      }
    },
  },
}
