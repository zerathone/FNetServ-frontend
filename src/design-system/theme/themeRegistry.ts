// Giao diện = 2 trục ĐỘC LẬP (trước đây "Classic" gộp cả hai):
//  - theme  : bảng màu (Sáng / Tối / Ấm)        → thuộc tính `data-theme` trên <html>
//  - layout : bố cục điều hướng (Ngang / Dọc)  → thuộc tính `data-layout` trên <html>
// Mọi tổ hợp theme × layout đều hợp lệ.

export const themeIds = ['light', 'dark', 'warm'] as const

export type ThemeId = (typeof themeIds)[number]

export type ThemeDefinition = {
  id: ThemeId
  label: string
  colorScheme: 'light' | 'dark'
}

export const themes: readonly ThemeDefinition[] = [
  { id: 'light', label: 'Sáng', colorScheme: 'light' },
  { id: 'dark', label: 'Tối', colorScheme: 'dark' },
  { id: 'warm', label: 'Ấm', colorScheme: 'light' },
]

export const layoutIds = ['horizontal', 'vertical'] as const

export type LayoutId = (typeof layoutIds)[number]

export type LayoutDefinition = {
  id: LayoutId
  label: string
  hint: string
}

export const layouts: readonly LayoutDefinition[] = [
  { id: 'horizontal', label: 'Ngang', hint: 'Truyền thống, menu dạng tab phía trên' },
  { id: 'vertical', label: 'Dọc', hint: 'Menu bên trái' },
]

/** Chưa chọn bố cục (người dùng mới, xoá cache, hoặc bản lưu trước khi có trục bố cục) ⇒ luôn Dọc (sidebar trái). */
export const DEFAULT_THEME: ThemeId = 'light'
export const DEFAULT_LAYOUT: LayoutId = 'vertical'

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && themeIds.includes(value as ThemeId)
}

export function isLayoutId(value: unknown): value is LayoutId {
  return typeof value === 'string' && layoutIds.includes(value as LayoutId)
}

export function normalizeTheme(value: unknown): ThemeId {
  if (isThemeId(value)) return value
  if (value === 'swarm') return 'warm'
  return DEFAULT_THEME // gồm cả 'classic' cũ: nền sáng
}

export function normalizeLayout(value: unknown): LayoutId {
  return isLayoutId(value) ? value : DEFAULT_LAYOUT
}
