import { execFile } from 'node:child_process'

/** Aviso na Central de Notificações do Mac. Em outros sistemas, não faz nada. */
export const notifyMac = (text: string): void => {
  if (process.platform !== 'darwin') return
  // O texto vai como argumento, nunca dentro do script: nome de aparelho ou de conta não vira comando.
  const script = ['on run argv', 'display notification (item 1 of argv) with title "Social Farm"', 'end run']
  execFile('osascript', [...script.flatMap((line) => ['-e', line]), text], { timeout: 5000 }, (error) => {
    if (error) console.warn('Não foi possível avisar no Mac', error.message)
  })
}
