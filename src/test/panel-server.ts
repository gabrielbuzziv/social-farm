import { vi } from 'vitest'
import { app } from '@/server/app'

/** Liga o `fetch` da tela ao servidor de verdade, sem abrir porta. Importe depois de definir `UGC_DATA_DIR`. */
export const connectPanelServer = (): void => {
  vi.stubGlobal('fetch', async (path: string, { body, ...init }: RequestInit = {}): Promise<Response> => {
    const form = body instanceof FormData ? body : null
    const request = new Request(new URL(path, 'http://127.0.0.1:4477'), { ...init, body: form ? null : body })
    // Quem põe estes cabeçalhos é o navegador.
    request.headers.set('host', '127.0.0.1:4477')
    request.headers.set('sec-fetch-site', 'same-origin')
    // O Vitest não consegue ler os arquivos do jsdom para montar o envio, então o formulário vai pronto.
    if (form) Object.defineProperty(request, 'formData', { value: async () => form })
    return app.fetch(request)
  })
}
