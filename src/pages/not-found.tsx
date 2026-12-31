import { SearchXIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { LinkButton } from '@/components/link-button'
import { Page } from '@/components/page'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'

export const NotFoundPage = (): ReactNode => (
  <Page title="Página não encontrada">
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><SearchXIcon /></EmptyMedia>
        <EmptyTitle>Essa página não existe ou foi excluída.</EmptyTitle>
      </EmptyHeader>
      <EmptyContent><LinkButton to="/">Voltar para Hoje</LinkButton></EmptyContent>
    </Empty>
  </Page>
)
