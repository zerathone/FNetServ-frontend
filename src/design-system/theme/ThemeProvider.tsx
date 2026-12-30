import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  getBrowserPreferences,
  updateBrowserPreferences,
} from '../../preferences/preferenceStore'
import { ThemeContext, type ThemeContextValue } from './themeContext'
import { layouts, normalizeLayout, normalizeTheme, themes, type LayoutId, type ThemeId } from './themeRegistry'

function applyAppearance(theme: ThemeId, layout: LayoutId) {
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.layout = layout
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => {
    const prefs = getBrowserPreferences()
    const value = { theme: normalizeTheme(prefs.theme), layout: normalizeLayout(prefs.layout) }
    applyAppearance(value.theme, value.layout)
    return value
  })
  const [theme, setThemeState] = useState<ThemeId>(initial.theme)
  const [layout, setLayoutState] = useState<LayoutId>(initial.layout)

  useEffect(() => {
    applyAppearance(theme, layout)
    updateBrowserPreferences({ theme, layout })
  }, [theme, layout])

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme: setThemeState,
      themes,
      layout,
      setLayout: setLayoutState,
      layouts,
    }),
    [theme, layout],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
