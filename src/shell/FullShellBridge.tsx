// task electron-full-web — nối fnet-web với vỏ Electron ở chế độ `full` (ARCHITECT/CONTRACT_ELECTRON_SHELL.md mục 3, 4).
// Chỉ được render khi `isFullShell()` (App.tsx). Không render gì ra DOM. Hai việc:
//   1. `ready()` đúng MỘT lần sau lần dựng đầu của cây đầy đủ — KHÔNG chờ REST (màn đăng nhập chưa có token).
//   2. (tuỳ chọn) `setTheme` — báo màu dải tiêu đề của vỏ khi chủ đề sáng/tối đổi. Không đọc/ghi localStorage.

import { useEffect } from 'react'
import { useTheme } from '../design-system/theme/themeContext'
import { getElectronShell } from './fnetShell'

// Cờ mức module: StrictMode (dev) chạy effect hai lần — vẫn chỉ signal một lần.
let readySignalled = false

function signalReadyOnce() {
  if (readySignalled) return
  const shell = getElectronShell()
  if (!shell || typeof shell.ready !== 'function') return // vỏ thiếu `ready` ⇒ bỏ qua, không văng lỗi
  readySignalled = true
  try {
    shell.ready()
  } catch (error) {
    console.error('[fnet-shell] ready() ném lỗi', error)
  }
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
// Bản build (minify CSS) rút `#ffffff` thành `#fff` (vd chủ đề classic) ⇒ phải nhận cả dạng 3 ký tự rồi nở ra `#rrggbb`.
const HEX_COLOR_SHORT = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/

function readCssColor(name: string): string | null {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  if (HEX_COLOR.test(value)) return value
  const short = HEX_COLOR_SHORT.exec(value)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  return null
}

export function FullShellBridge() {
  const { theme } = useTheme()

  useEffect(() => {
    signalReadyOnce()
  }, [])

  useEffect(() => {
    const shell = getElectronShell()
    if (!shell || typeof shell.setTheme !== 'function') return
    // ThemeProvider (cha) gắn `data-theme` trong effect của nó — chạy SAU effect của con — nên đọc biến CSS ở khung hình kế.
    const frame = requestAnimationFrame(() => {
      const color = readCssColor('--color-surface-default')
      const symbolColor = readCssColor('--color-text-primary')
      if (color === null || symbolColor === null) return
      try {
        shell.setTheme?.({ color, symbolColor })
      } catch (error) {
        console.warn('[fnet-shell] setTheme', error)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [theme])

  return null
}
