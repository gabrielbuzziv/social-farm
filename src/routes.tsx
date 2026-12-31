import { type LoaderFunction, type LoaderFunctionArgs, type RouteObject, redirect } from 'react-router'
import { loadScreen } from '@/lib/load-screen'
import { AccountsPage } from '@/pages/accounts'
import { AgendaPage } from '@/pages/agenda'
import { DevicesPage } from '@/pages/devices'
import { PageError, PanelError } from '@/pages/error'
import { AppLayout } from '@/pages/layout'
import { NotFoundPage } from '@/pages/not-found'
import { PerformancePage } from '@/pages/performance'
import { PersonaPage } from '@/pages/persona'
import { PersonaPerformancePage } from '@/pages/persona-performance'
import { TodayPage } from '@/pages/today'
import type {
  AccountsScreen, AgendaScreen, DevicesScreen, PanelScreen, PerformanceScreen, PersonaPerformanceScreen, PersonaScreen, TodayScreen,
} from '@/server/screens'

/** Busca os dados da tela com os mesmos filtros do endereço. */
const load = <Screen,>(pathOf: (params: LoaderFunctionArgs['params']) => string): LoaderFunction => ({ request, params }) =>
  loadScreen<Screen>(pathOf(params) + new URL(request.url).search, request.signal)

/** O aquecimento de cada conta tinha página própria. Quem guardou o endereço chega à conta, dentro da persona. */
const openAccount: LoaderFunction = async ({ request, params }) => {
  const { navigation } = await loadScreen<PanelScreen>('/painel', request.signal)
  const persona = navigation.personas.find(({ accountIds }) => accountIds.includes(Number(params.id)))
  return redirect(persona ? `/personas/${persona.id}?conta=${params.id}` : '/contas')
}

export const routes: RouteObject[] = [
  {
    loader: load<PanelScreen>(() => '/painel'),
    Component: AppLayout,
    ErrorBoundary: PanelError,
    HydrateFallback: () => null,
    children: [
      {
        // Sem caminho próprio: serve para o erro de uma página aparecer sem perder a barra lateral.
        ErrorBoundary: PageError,
        children: [
          { index: true, loader: load<TodayScreen>(() => '/hoje'), Component: TodayPage },
          { path: 'contas', loader: load<AccountsScreen>(() => '/contas'), Component: AccountsPage },
          { path: 'agenda', loader: load<AgendaScreen>(() => '/agenda'), Component: AgendaPage },
          { path: 'desempenho', loader: load<PerformanceScreen>(() => '/desempenho'), Component: PerformancePage },
          { path: 'personas/:id', loader: load<PersonaScreen>(({ id }) => `/personas/${id}`), Component: PersonaPage },
          {
            path: 'personas/:id/desempenho',
            loader: load<PersonaPerformanceScreen>(({ id }) => `/personas/${id}/desempenho`),
            Component: PersonaPerformancePage,
          },
          { path: 'aparelhos', loader: load<DevicesScreen>(() => '/aparelhos'), Component: DevicesPage },
          // Sem `element`, o React Router avisa no console que a rota não desenha nada.
          { path: 'aquecimento', loader: () => redirect('/'), element: null },
          { path: 'aquecimento/:id', loader: openAccount, element: null },
          { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
]
