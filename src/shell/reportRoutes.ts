// task report-shell — allowlist route của chế độ `report` (hợp đồng mục 9.4).
// Cho phép: `/analysis/:slug` (báo cáo thường, slug phải có trong catalog), `/reports`, `/dynamic-reports`.
// KHÔNG cho: `/analysis/dashboard/:slug` (TẠM TẮT — user 2026-11-29) và mọi route khác.

import { findReportPage, REPORT_PAGES, reportPath } from '../features/reports/reportCatalog'
import { useAuthStore } from '../store/auth'

const firstNormalReport = REPORT_PAGES.find((page) => !page.dashboard)

// User chốt 2026-11-30: mặc định `income-summary`; người xem KHÔNG có quyền xem trang này (931041) thì qua `revenue-stats`
// (931 — cùng mã khoá menu MFC). Đọc quyền TƯƠI mỗi lần gọi (không tính một lần lúc nạp module: lúc đó phiên chưa được dựng).
const PREFERRED_DEFAULT_SLUG = 'income-summary'
const FALLBACK_DEFAULT_SLUG = 'revenue-stats'

/** Trang báo cáo mặc định (đích của mọi route bị chặn, `/`, `/index.html`). Tính theo quyền của phiên hiện tại. */
export function getShellDefaultRoute(): string {
  const { hasRight } = useAuthStore.getState()
  const preferred = findReportPage(PREFERRED_DEFAULT_SLUG, false)
  if (preferred && (preferred.viewRight === undefined || hasRight(preferred.viewRight))) return reportPath(preferred)
  const fallback = findReportPage(FALLBACK_DEFAULT_SLUG, false)
  if (fallback) return reportPath(fallback)
  return firstNormalReport ? reportPath(firstNormalReport) : '/reports'
}

const PROBE_ORIGIN = 'https://fnet-display.invalid'

/**
 * Chuẩn hoá + kiểm allowlist. Trả về `pathname + search` đã chuẩn hoá nếu được phép, `null` nếu không
 * (kể cả `/` và `/index.html` — nơi gọi tự quyết đích cho hai route này).
 * Chỉ nhận đường dẫn tương đối cùng origin: `//host/..`, `https://...` đều bị từ chối.
 */
export function resolveShellRoute(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '' || raw.length > 512) return null
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null

  let url: URL
  try {
    url = new URL(raw, PROBE_ORIGIN)
  } catch {
    return null
  }
  if (url.origin !== PROBE_ORIGIN) return null

  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
  const search = url.search

  if (pathname === '/reports' || pathname === '/dynamic-reports') return pathname + search

  const match = /^\/analysis\/([^/]+)$/.exec(pathname)
  if (match && findReportPage(match[1], false)) return pathname + search

  return null
}

/** `/` hoặc `/index.html` (shell luôn nạp index.html rồi để web điều hướng tới `initialRoute`). */
export function isShellRootPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/index.html'
}
