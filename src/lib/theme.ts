const PAGE_COLORS = { light: '#f8f9fb', dark: '#0e121a' }

/** O tema inicial é escolhido em `index.html`, antes de a tela aparecer. */
export const isDark = (): boolean => document.documentElement.classList.contains('dark')

/** Troca o tema e guarda a escolha neste navegador. */
export const setDark = (dark: boolean): void => {
  document.documentElement.classList.toggle('dark', dark)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? PAGE_COLORS.dark : PAGE_COLORS.light)
  try {
    localStorage.setItem('tema', dark ? 'escuro' : 'claro')
  } catch (error) {
    console.warn('O navegador não guardou o tema', error)
  }
}
