// task report-shell — khởi động TRƯỚC khi render: nạp phiên của vỏ vào auth store (hợp đồng mục 9.1).
// Dùng đúng `useAuthStore.setCredentials` (KHÔNG ghi tay sessionStorage['fnet-auth']: khoá/dạng persist
// của zustand có thể đổi). Gọi lại an toàn (idempotent) — nút "Thử lại" gọi lại để dựng lại phiên sau 401.

import { useAuthStore } from '../store/auth'
// import { getFnetShell, hasFnetShell } from './fnetShell'
import { getFnetShell, hasFnetShell, isFullShell } from './fnetShell'

/** Theme cố định cho vỏ báo cáo: không đọc/ghi localStorage (ThemeProvider thường có), không có nút đổi theme. */
const REPORT_SHELL_THEME = 'light'

export function bootstrapFnetShell(): void {
  if (!hasFnetShell()) return // không có vỏ ⇒ không đụng gì (hành vi cũ)
  // task electron-full-web: vỏ Electron `full` ⇒ không ép theme, không nạp phiên (thu ngân tự đăng nhập trong web).
  if (isFullShell()) return

  document.documentElement.dataset.theme = REPORT_SHELL_THEME

  const shell = getFnetShell()
  if (!shell) return // vỏ hỏng: ReportShellApp hiện lỗi, không nạp phiên

  const { token, sessionId, staffId, staffName, isAdmin, rights } = shell.session
  useAuthStore.getState().setCredentials({
    token,
    sessionId: sessionId ?? '',
    staffId,
    staffName: staffName ?? '',
    isAdmin: isAdmin === true,
    rights: Array.isArray(rights) ? rights.map((code) => ({ code: Number(code), name: '' })) : [],
  })
}
