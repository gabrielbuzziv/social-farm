/** As IAs que podem conduzir uma sessão. `setup` é a palavra que `pnpm configurar` aceita. */
export const agents = {
  codex: { name: 'GPT', setup: 'gpt' },
  claude: { name: 'Claude', setup: 'claude' },
  grok: { name: 'Grok', setup: 'grok' },
} as const

export type AgentId = keyof typeof agents

export const agentIds = Object.keys(agents) as AgentId[]

/** O que falta para usar cada IA neste Mac. Vazio quando ela está pronta. */
export type AgentProblems = Record<AgentId, string>
