import { ArrowUpDownIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { CountedOption, Option } from '@/lib/filters'

interface FilterProps {
  /** Nome do parâmetro no endereço, onde a escolha fica guardada. */
  name: string
  label: string
  value: string
  options: Option[]
}

const useParam = (name: string): ((value: string) => void) => {
  const [params, setParams] = useSearchParams()
  return (value) => {
    const next = new URLSearchParams(params)
    next.set(name, value)
    setParams(next, { replace: true, preventScrollReset: true })
  }
}

export const SegmentedFilter = ({ name, label, value, options }: FilterProps): ReactNode => {
  const setParam = useParam(name)
  return (
    <ToggleGroup aria-label={label} spacing={0} value={[value]} onValueChange={([next]) => next && setParam(next)} className="w-full rounded-[10px] bg-foreground/[0.055] p-1 @xl/main:w-fit">
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          size="sm"
          className="h-9 flex-1 rounded-md! px-2! text-[13px] font-semibold text-muted-foreground hover:text-foreground aria-pressed:bg-card dark:aria-pressed:bg-input aria-pressed:text-foreground aria-pressed:shadow-control @sm/main:px-3! md:h-8"
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

interface ChipFilterProps extends FilterProps {
  options: CountedOption[]
}

/** Filtro com muitas opções curtas: quebra de linha em vez de esconder. */
export const ChipFilter = ({ name, label, value, options }: ChipFilterProps): ReactNode => {
  const setParam = useParam(name)
  return (
    <ToggleGroup aria-label={label} value={[value]} onValueChange={([next]) => next && setParam(next)} className="w-full flex-wrap">
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="h-9 gap-1.5 rounded-full! border border-input bg-card px-3! text-[13px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
        >
          {option.label}<span className="tabular-nums opacity-80">{option.count}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export const SelectFilter = ({ name, label, value, options }: FilterProps): ReactNode => {
  const setParam = useParam(name)
  return (
    <Select items={options} value={value} onValueChange={(next) => next && setParam(next)}>
      <SelectTrigger aria-label={label}><ArrowUpDownIcon className="text-muted-foreground" /><SelectValue /></SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="w-auto">
        <SelectGroup>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
