import type { CSSProperties, ReactNode } from 'react'
import { Outlet, ScrollRestoration, useLoaderData } from 'react-router'
import { AppSidebar } from '@/components/app-sidebar'
import { CommentAlert } from '@/components/comment-alert'
import { ListOriginProvider, scrollKey } from '@/components/list-origin'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { SyncProvider } from '@/components/sync-provider'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { PanelScreen } from '@/server/screens'

const sidebarWidth = { '--sidebar-width': '16rem', '--sidebar-width-icon': '4.25rem' } as CSSProperties

/** O componente da barra grava no cookie se ela ficou aberta ou fechada. */
const wasSidebarClosed = (): boolean => document.cookie.split('; ').includes('sidebar_state=false')

export const AppLayout = (): ReactNode => {
  const { navigation, staleAccountIds } = useLoaderData<PanelScreen>()
  return (
    <TooltipProvider>
      <SyncProvider staleAccountIds={staleAccountIds}>
        <PhoneQueueProvider>
          <SidebarProvider defaultOpen={!wasSidebarClosed()} style={sidebarWidth} className="flex-col md:flex-row">
            <AppSidebar navigation={navigation} />
            <SidebarInset className="min-w-0"><ListOriginProvider><Outlet /></ListOriginProvider></SidebarInset>
          </SidebarProvider>
          <CommentAlert />
        </PhoneQueueProvider>
      </SyncProvider>
      <ScrollRestoration getKey={scrollKey} />
    </TooltipProvider>
  )
}
