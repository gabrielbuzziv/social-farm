// Nos testes, `iph`, `adb`, `codex` e `claude` são sempre programas falsos: nenhum teste chega ao celular ou à IA de verdade.
// Vale o arquivo com esse nome na pasta temporária que o teste põe no PATH. Sem ele, o programa "não está instalado".
// O Vitest carrega este arquivo, e o NODE_OPTIONS o leva aos processos que os testes abrem, como a fila e a ponte.
import childProcess from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const PROGRAMS = ['iph', 'adb', 'codex', 'claude']
const windows = process.platform === 'win32'
const { execFileSync } = childProcess

/** Nome do programa controlado, mesmo quando o painel já achou o caminho dele ou o abre pelo Node. */
const controlled = (file, args) => {
  const name = path.basename(String(file)).replace(/\.exe$/i, '')
  if (PROGRAMS.includes(name)) return { name, args }
  const [, agent] = /node_modules[\\/]@(openai[\\/]codex|anthropic-ai[\\/]claude-code)[\\/]/.exec(String(args[0])) ?? []
  return agent && { name: agent.startsWith('openai') ? 'codex' : 'claude', args: args.slice(1) }
}

let shell
/** O Git para Windows traz um `sh`, mas só o próprio Git costuma estar no PATH. */
const findShell = () => shell ??= path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/sh.exe')

/** O Windows não lê a primeira linha do arquivo (`#!`), então quem abre o programa falso é este código. */
const open = (script, args) => {
  if (!windows) return [script, args]
  const [interpreter] = readFileSync(script, 'utf8').split('\n')
  if (interpreter.startsWith('#!/usr/bin/env node')) return [process.execPath, [script, ...args]]
  if (interpreter.startsWith('#!/bin/sh')) return [findShell(), [script.replaceAll('\\', '/'), ...args]]
  return [path.join(tmpdir(), 'programa-ausente'), args]
}

const redirect = (file, args, options) => {
  const program = controlled(file, args)
  if (!program) return [file, args]
  const folders = String(options?.env?.PATH ?? process.env.PATH ?? '').split(path.delimiter)
  const script = folders.filter((folder) => folder.startsWith(tmpdir())).map((folder) => path.join(folder, program.name)).find((name) => existsSync(name))
  return script ? open(script, program.args) : [path.join(tmpdir(), 'programa-ausente', program.name), program.args]
}

const wrap = (original) => (file, ...rest) => {
  const args = Array.isArray(rest[0]) ? rest.shift() : []
  return original(...redirect(file, args, rest[0]), ...rest)
}

const { execFile } = childProcess
for (const name of ['execFile', 'execFileSync', 'spawn', 'spawnSync']) childProcess[name] = wrap(childProcess[name])
childProcess.execFile[promisify.custom] = wrap(execFile[promisify.custom])
syncBuiltinESMExports()

const option = `--import=${import.meta.url}`
if (!process.env.NODE_OPTIONS?.includes(option)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} ${option}`.trim()
