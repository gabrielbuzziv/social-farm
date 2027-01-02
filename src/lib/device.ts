// A ponte também importa este arquivo diretamente pelo Node.
export const systems = {
  ios: { name: 'iPhone' },
  android: { name: 'Android' },
} as const

export type DeviceSystem = keyof typeof systems

export interface Device {
  id: number
  name: string
  system: DeviceSystem
  /** Número que o cabo informa. Vazio usa o iPhone padrão do `iph`. */
  serial: string | null
}

/** Aparelho ligado ao computador agora. */
export interface ConnectedDevice {
  system: DeviceSystem
  serial: string
  model: string
  /** O que falta fazer no aparelho para usar. */
  problem: string | null
}
