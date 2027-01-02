// Entra na conta do Grok usada pelo painel, guardada fora de `~/.grok`.
import './alias.mjs'
import { spawnSync } from 'node:child_process'

const { env } = await import('../src/server/iphone-runner.ts')
const { agentDrivers } = await import('../src/server/iphone-agents.ts')

const { command, env: own } = agentDrivers.grok
const { status, error } = spawnSync(command, ['login'], { env: { ...env(), ...own }, stdio: 'inherit' })
if (error) console.error('✗ O Grok não abriu.', error.message)
process.exitCode = status ?? 1
