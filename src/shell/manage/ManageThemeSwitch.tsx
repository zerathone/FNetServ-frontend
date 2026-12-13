// task manage-shell — nút đổi giao diện ở góc phải topbar, giống `.theme-switcher` của MainLayout nhưng KHÔNG có giao diện Classic.
// Không dùng ThemeProvider (nó mặc định về `classic` và không có trong cây manage). Lưu lựa chọn qua cùng kho preferences của web;
// đã lưu `classic` / chưa lưu gì ⇒ dùng `light` (giá trị bootstrapShell đặt sẵn).

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Flame, MoonStars, Sun } from '@phosphor-icons/react'
import { getBrowserPreferences, updateBrowserPreferences } from '../../preferences/preferenceStore'
import { themes, type ThemeId } from '../../design-system/theme/themeRegistry'

type ManageThemeId = Exclude<ThemeId, 'classic'>

const MANAGE_THEMES = themes.filter((item) => item.id !== 'classic') as readonly (typeof themes[number] & { id: ManageThemeId })[]

const THEME_ICONS: Record<ManageThemeId, ReactNode> = {
  light: <Sun size={20} weight="duotone" />,
  dark: <MoonStars size={20} weight="duotone" />,
  warm: <Flame size={20} weight="duotone" />,
}

function initialTheme(): ManageThemeId {
  const saved = getBrowserPreferences().theme
  return saved === 'dark' || saved === 'warm' ? saved : 'light'
}

export function ManageThemeSwitch() {
  const [theme, setTheme] = useState<ManageThemeId>(initialTheme)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (!open) return
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const choose = (next: ManageThemeId) => {
    setTheme(next)
    try {
      updateBrowserPreferences({ theme: next })
    } catch {
      // localStorage bị khóa trong cửa sổ nhúng: vẫn đổi giao diện cho phiên này, chỉ không nhớ cho lần mở sau.
    }
    setOpen(false)
  }

  return (
    <div className="theme-switcher" ref={rootRef}>
      <button
        type="button"
        className="theme-switcher__trigger"
        aria-label="Giao diện"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">{THEME_ICONS[theme]}</span>
      </button>
      {open ? (
        <div className="theme-switcher__menu" role="menu" aria-label="Chọn giao diện">
          {MANAGE_THEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitemradio"
              aria-checked={item.id === theme}
              className={item.id === theme ? 'theme-switcher__option theme-switcher__option--active' : 'theme-switcher__option'}
              onClick={() => choose(item.id)}
            >
              <span aria-hidden="true">{THEME_ICONS[item.id]}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
