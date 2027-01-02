// Executa uma fila do celular fora do painel, para ela continuar se o painel fechar ou reiniciar.
import './alias.mjs'

const { runBatch } = await import('../src/server/iphone-runner.ts')
const { keepAwake } = await import('../src/server/host.ts')
keepAwake()
await runBatch(process.argv[2])
