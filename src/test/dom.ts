import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Preparo dos testes de tela. Quem importa também precisa de `// @vitest-environment jsdom` na primeira linha.

// As janelas esperam o fim da animação para sair da tela, e o jsdom não anima.
Object.assign(globalThis, { BASE_UI_ANIMATIONS_DISABLED: true })

// O jsdom não desenha imagens, então a prévia de uma foto só precisa de um endereço.
Object.assign(URL, { createObjectURL: () => 'blob:previa', revokeObjectURL: () => undefined })

// O jsdom não rola a página.
Element.prototype.scrollIntoView = () => undefined

// Com o Mac ocupado, uma tela pode levar mais que 1 segundo, o padrão, para aparecer.
configure({ asyncUtilTimeout: 3_000 })

afterEach(cleanup)
