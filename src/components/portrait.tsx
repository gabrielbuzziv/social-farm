import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const backdrops = [
  'bg-[#f5eae5] text-[#84563f] dark:bg-[#3a2a22] dark:text-[#e8bda4]',
  'bg-[#e6edfa] text-[#395e99] dark:bg-[#1f2d49] dark:text-[#a9c4f5]',
  'bg-[#e1f1ed] text-[#246b61] dark:bg-[#1a3431] dark:text-[#8fd3c6]',
  'bg-[#f6e8ef] text-[#944964] dark:bg-[#3a2433] dark:text-[#eeadc8]',
  'bg-[#f6efdf] text-[#846124] dark:bg-[#352c1a] dark:text-[#e3c583]',
  'bg-[#edeafa] text-[#655498] dark:bg-[#2c2647] dark:text-[#c5b8f2]',
]

interface PortraitProps {
  personaId: number
  name: string
  file: string | null
  className?: string
}

/** Ocupa todo o espaço de quem chama. A letra acompanha o tamanho, do avatar ao retrato. */
export const Portrait = ({ personaId, name, file, className }: PortraitProps): ReactNode =>
  file ? (
    <img src={`/media/${file}`} alt={name} className={cn('photo-edge size-full object-cover', className)} />
  ) : (
    <div
      role="img"
      aria-label={`${name}, sem foto`}
      className={cn(
        'flex size-full items-center justify-center overflow-hidden [container-type:size]',
        backdrops[personaId % backdrops.length],
        className,
      )}
    >
      <span aria-hidden className="font-heading text-[41cqmin] leading-none font-semibold uppercase">{name.trim().charAt(0)}</span>
    </div>
  )
