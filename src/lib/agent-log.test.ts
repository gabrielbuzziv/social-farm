import { describe, expect, it } from 'vitest'
import { claudeLogReader, codexLogEntry } from '@/lib/agent-log'

const tool = (values: object): object => ({ type: 'item.completed', item: { type: 'mcp_tool_call', tool: 'tocar', arguments: { alvo: 'Perfil' }, status: 'completed', ...values } })

describe('log do GPT', () => {
  it('mostra o que o agente disse e só as notas do relatório final', () => {
    const say = (text: string): object => ({ type: 'item.completed', item: { type: 'agent_message', text } })
    expect(codexLogEntry(say('Vou abrir o perfil.'), 5)).toEqual({ at: 5, kind: 'message', text: 'Vou abrir o perfil.' })
    expect(codexLogEntry(say('{"handle":"bia","notes":"Tudo certo"}'), 5)?.text).toBe('Relatório: Tudo certo')
  })

  it('resume as ferramentas, sem guardar a imagem, e destaca as que falharam', () => {
    const image = { content: [{ type: 'image', data: 'x'.repeat(5000) }] }
    expect(codexLogEntry(tool({ tool: 'ver', arguments: {}, result: image }), 5)).toEqual({ at: 5, kind: 'tool', text: 'ver() → imagem' })
    const wrapped = { content: [{ type: 'text', text: JSON.stringify(image) }] }
    expect(codexLogEntry(tool({ tool: 'ver', arguments: {}, result: wrapped }), 5)?.text).toBe('ver() → imagem')
    const read = { conta: 'bia', rede: 'TikTok', segundosRestantes: 99, tela: [['button', '@nina', null, {}], ['image', null, null, {}], ['text', 'Mala pronta', null, {}]] }
    expect(codexLogEntry(tool({ tool: 'ler', arguments: {}, result: { content: [{ type: 'text', text: JSON.stringify(read) }] } }), 5)?.text).toBe('ler() → faltam 99 s · @nina | Mala pronta')
    const refused = { content: [{ type: 'text', text: '"Toque indisponível."' }] }
    expect(codexLogEntry(tool({ status: 'failed', result: refused }), 5)).toEqual({ at: 5, kind: 'error', text: 'tocar(Perfil) → Toque indisponível.' })
  })

  it('marca o perfil selecionado no Instagram sem exibir os valores dos outros campos', () => {
    const tela = [['button', 'Perfil do Instagram, bia', 'selecionado'], ['button', 'Perfil do Instagram, ana', null], ['text_field', 'Campo', 'rascunho']]
    const result = { content: [{ type: 'text', text: JSON.stringify({ tela }) }] }
    const entry = codexLogEntry(tool({ tool: 'ler', arguments: {}, result }), 5)
    expect(entry?.text).toBe('ler() → Perfil do Instagram, bia (selecionado) | Perfil do Instagram, ana | Campo')
  })

  it('explica o tempo nulo antes de confirmar o perfil', () => {
    const result = { content: [{ type: 'text', text: JSON.stringify({ segundosRestantes: null }) }] }
    expect(codexLogEntry(tool({ tool: 'tempo', arguments: {}, result }), 5)?.text).toBe('tempo() → cronômetro não iniciado')
    const notice = { content: [{ type: 'text', text: JSON.stringify({ segundosRestantes: null, aviso: 'A lista de contas só aparece em ver.' }) }] }
    expect(codexLogEntry(tool({ tool: 'tocar', arguments: { alvo: 'Mudar de conta' }, result: notice }), 5)?.text)
      .toBe('tocar(Mudar de conta) → cronômetro não iniciado · A lista de contas só aparece em ver.')
  })

  it('registra a falha do turno, corta textos longos e ignora o resto', () => {
    expect(codexLogEntry({ type: 'turn.failed', error: { message: 'sem limite' } }, 5)).toEqual({ at: 5, kind: 'error', text: 'sem limite' })
    expect(codexLogEntry(tool({ result: { content: [{ type: 'text', text: 'a'.repeat(9000) }] } }), 5)?.text).toHaveLength(1501)
    expect(codexLogEntry({ type: 'turn.started' }, 5)).toBeNull()
    expect(codexLogEntry({ type: 'item.started', item: { type: 'agent_message', text: 'oi' } }, 5)).toBeNull()
  })
})

describe('log do Claude', () => {
  const say = (...content: object[]): object => ({ type: 'assistant', message: { model: 'claude', content } })
  const answer = (id: string, content: unknown, is_error?: boolean): object =>
    ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } })
  const call = (id: string, name: string, input: object): object => ({ type: 'tool_use', id, name, input })

  it('junta cada chamada com a própria resposta, mesmo fora de ordem', () => {
    const read = claudeLogReader()
    expect(read(say({ type: 'text', text: 'Vou olhar.' }, call('a', 'mcp__ugc__ver', {}), call('b', 'mcp__ugc__tocar', { alvo: 'Perfil' })), 5))
      .toEqual([{ at: 5, kind: 'message', text: 'Vou olhar.' }])
    expect(read(answer('b', '"Toque indisponível."', true), 6)).toEqual([{ at: 6, kind: 'error', text: 'tocar(Perfil) → Toque indisponível.' }])
    expect(read(answer('a', [{ type: 'image', source: { data: 'x'.repeat(5000) } }, { type: 'text', text: '[Image: source: /tmp/a.png]' }]), 7)).toEqual([{ at: 7, kind: 'tool', text: 'ver() → imagem' }])
  })

  it('mostra só as notas do relatório final e a recusa do formato', () => {
    const read = claudeLogReader()
    expect(read(say(call('r', 'StructuredOutput', { handle: 'bia', notes: 'Tudo certo' })), 5)).toEqual([{ at: 5, kind: 'message', text: 'Relatório: Tudo certo' }])
    expect(read(answer('r', 'Structured output provided successfully'), 5)).toEqual([])
    read(say(call('s', 'StructuredOutput', {})), 5)
    expect(read(answer('s', 'faltou handle', true), 5)[0]).toMatchObject({ kind: 'error' })
  })

  it('registra a falha uma vez só, corta textos longos e ignora o resto', () => {
    const read = claudeLogReader()
    const text = 'API Error: Connection refused'
    expect(read({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text }] } }, 5)).toEqual([])
    expect(read({ type: 'result', is_error: true, result: text }, 5)).toEqual([{ at: 5, kind: 'error', text }])
    expect(read({ type: 'result', is_error: true, errors: ['No conversation found'] }, 5)[0]?.text).toBe('No conversation found')
    expect(read(say({ type: 'text', text: 'a'.repeat(9000) }), 5)[0]?.text).toHaveLength(1501)
    expect(read({ type: 'result', is_error: false, result: '{}' }, 5)).toEqual([])
    expect(read(say({ type: 'thinking', thinking: 'hum' }), 5)).toEqual([])
    expect(read({ type: 'system', subtype: 'init' }, 5)).toEqual([])
  })
})
