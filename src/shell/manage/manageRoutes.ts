// task manage-shell — allowlist route của chế độ `manage` (hợp đồng §14 mục 2; design §5.6). RIÊNG, không dùng chung
// `reportRoutes.ts`: Phân tích = các route báo cáo (cùng tập với `report` nhưng khai báo lại ở đây), Quản lý = các route mở/khóa
// ở bảng dưới. Trạng thái khóa/tắt do `manageShellPolicy.gateOf` quyết định (một nguồn sự thật).

import { findReportPage } from '../../features/reports/reportCatalog'
import { getShellDefaultRoute } from '../reportRoutes'
import { gateOf } from './manageShellPolicy'

export type ManageRole = 'analysis' | 'management'

/** Mọi route Quản lý TỒN TẠI (kể cả route sẽ bị khóa/tắt bởi manifest) — thứ tự = thứ tự menu. */
export const MANAGE_PATHS = [
  '/users/legacy',
  '/cards',
  '/anonyms',
  '/user-groups',
  '/staff-rights',
  '/staff-roles',
  '/services',
  '/inventory',
  '/combos',
  '/promotions',
  '/online-booking/settings',
  '/shifts',
  '/workstations',
  '/machine-groups',
  '/health_monitor',
  '/apps',
  '/webblock',
  '/logs/voucher',
  '/logs/system',
  '/logs/server',
  '/logs/webhistory',
  '/settings',
  '/printers',
  '/notification-settings',
  '/ui-catalog',
] as const

export type ManagePath = (typeof MANAGE_PATHS)[number]

const MANAGE_PATH_SET: ReadonlySet<string> = new Set(MANAGE_PATHS)

export const MANAGE_LANDING = '/users/legacy'

export type ManageRouteKind = 'open' | 'locked' | 'hidden' | 'unknown'

export type ManageRouteResult = {
  kind: ManageRouteKind
  /** `pathname + search` đã chuẩn hoá; rỗng khi `unknown`/`hidden`. */
  path: string
  /** Vai trò sở hữu route (chỉ có khi `open`/`locked`). */
  role?: ManageRole
}

const PROBE_ORIGIN = 'https://fnet-display.invalid'

/**
 * Chuẩn hoá + phân loại. `ignoreMode` = true: phân loại như thể đang ở mode `manage` (xem `gateOf`). Chỉ nhận đường dẫn tương đối cùng origin (`//host`, `https://…`, `\`, > 512 ký tự ⇒ unknown).
 * `/` và `/index.html` ⇒ `unknown` (nơi gọi tự quyết đích). `hidden` trả `path: ''` để không ai điều hướng tới được.
 */
export function resolveManageRoute(raw: unknown, ignoreMode = false): ManageRouteResult {
  const unknown: ManageRouteResult = { kind: 'unknown', path: '' }
  if (typeof raw !== 'string' || raw === '' || raw.length > 512) return unknown
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return unknown

  let url: URL
  try {
    url = new URL(raw, PROBE_ORIGIN)
  } catch {
    return unknown
  }
  if (url.origin !== PROBE_ORIGIN) return unknown

  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname
  const full = pathname + url.search

  // Phân tích: tập route báo cáo (dashboard `/analysis/dashboard/:slug` vẫn TẮT — user 2026-11-29 ⇒ không khớp mẫu một đoạn).
  if (pathname === '/reports' || pathname === '/dynamic-reports') return { kind: 'open', path: full, role: 'analysis' }
  const analysis = /^\/analysis\/([^/]+)$/.exec(pathname)
  if (analysis && findReportPage(analysis[1], false)) return { kind: 'open', path: full, role: 'analysis' }

  // Quản lý: so khớp không phân biệt hoa/thường (BrowserRouter cũng vậy) để không có đường vòng qua `/Logs/System`.
  const lower = pathname.toLowerCase()
  const gate = gateOf('route', lower, ignoreMode)
  if (gate === 'hidden') return { kind: 'hidden', path: '' }
  if (MANAGE_PATH_SET.has(lower)) return { kind: gate, path: full, role: 'management' }
  return unknown
}

/** Đích mặc định của một vai trò: Phân tích → báo cáo mặc định theo quyền (đọc quyền tươi), Quản lý → `/users/legacy`. */
export function landingOf(role: ManageRole): string {
  return role === 'analysis' ? getShellDefaultRoute() : MANAGE_LANDING
}

/** `/` hoặc `/index.html` (shell luôn nạp index.html rồi để web điều hướng tới `initialRoute`). */
export function isManageRootPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/index.html'
}
