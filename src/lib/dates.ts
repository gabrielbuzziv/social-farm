const DAY_MS = 24 * 60 * 60 * 1000

export const nowInSeconds = (): number => Math.floor(Date.now() / 1000)

export const toDay = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** O contrário de `toDay`. Meio-dia fica longe da virada do dia e do horário de verão. */
export const fromDay = (day: string): Date => new Date(`${day}T12:00`)

/** Formato do campo datetime-local, no horário deste computador. */
export const toDateTimeInput = (date: Date): string =>
  `${toDay(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

export const startOfDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate())

export const addDays = (date: Date, amount: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount)

/** O domingo que abre a semana, como nos calendários brasileiros. */
export const startOfWeek = (date: Date): Date => addDays(startOfDay(date), -date.getDay())

export const daysBetween = (from: Date, to: Date): number =>
  Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS)
