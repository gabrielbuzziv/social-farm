import { MoonIcon, SunIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { isDark, setDark } from '@/lib/theme'

export const ThemeButton = (): ReactNode => {
  const [dark, setDarkState] = useState(isDark)
  const label = dark ? 'Modo claro' : 'Modo noturno'
  const Icon = dark ? SunIcon : MoonIcon
  const toggle = (): void => {
    setDark(!dark)
    setDarkState(!dark)
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton tooltip={label} className="font-medium text-muted-foreground" onClick={toggle}>
          <Icon aria-hidden />
          <span>{label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
