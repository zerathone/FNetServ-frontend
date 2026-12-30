import { createContext, useContext } from 'react'
import { layouts, themes, type LayoutId, type ThemeId } from './themeRegistry'

export type ThemeContextValue = {
  theme: ThemeId
  setTheme: (theme: ThemeId) => void
  themes: typeof themes
  layout: LayoutId
  setLayout: (layout: LayoutId) => void
  layouts: typeof layouts
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}
