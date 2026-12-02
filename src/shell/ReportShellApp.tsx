// task report-shell — nhánh render của chế độ `report` (hợp đồng mục 9). App.tsx rẽ vào đây khi có `window.fnetShell`;
// không có vỏ thì file này không bao giờ chạy (App.tsx giữ nguyên cây provider cũ).
//
// So với app thường, chế độ này BỎ: ServerEventsProvider (WebSocket), MainLayout (sidebar, topbar tiền/điều khiển,
// ChatCenter, NotificationCenter, các poller license/ca/payment-online/promo-banner/badge menu, ShiftGate,
// ShiftBlockNotice), ChatToastHost, DebugMonitor, ThemeProvider (ghi localStorage), AuthGuard/LoginPage.
// GIỮ: ToastHost (thông báo 403 RBAC từ api/client.ts) và React Query (báo cáo tự tải khi mở trang / đổi bộ lọc, có burst guard ở ReportPage).

import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowClockwise, List, Warning, WarningCircle, X } from '@phosphor-icons/react'
import { AdminRoute } from '../components/AdminRoute'
import { ToastHost } from '../components/ToastHost'
import { Button, IconButton } from '../design-system/components'
import { useAuthStore } from '../store/auth'
import { bootstrapFnetShell } from './bootstrapShell'
import { getShellState, type FnetShell } from './fnetShell'
import { ReportShellNav } from './ReportShellNav'
import { useShellNavStore } from './shellNavStore'
import { getShellDefaultRoute, isShellRootPath, resolveShellRoute } from './reportRoutes'
import { runReadyProbe } from './shellReady'
import './reportShell.css'

const ReportRoutePage = lazy(() =>
  import('../features/reports/ReportRoutePage').then((module) => ({ default: module.ReportRoutePage })),
)
const ReportsPage = lazy(() =>
  import('../pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
)
const DynamicReportPage = lazy(() =>
  import('../pages/DynamicReportPage').then((module) => ({ default: module.DynamicReportPage })),
)

// Nhãn "Báo cáo nội bộ — dữ liệu của máy chủ này" (hợp đồng 9.3) đã BỎ theo user 2026-11-30 (hợp đồng mục 11c).

/**
 * Lưới an toàn cho chế độ report: g_MySQLConn là MỘT kết nối dùng chung, báo cáo nặng chặn mọi việc DB khác ⇒
 * không refetch khi quay lại cửa sổ/mạng, không retry tự động. Mặc định staleTime=0 để báo cáo ngày hiện tại
 * không ăn snapshot cũ; từng trang tự đặt staleTime 5 phút khi khoảng ngày hoàn toàn trong quá khứ.
 */
function createReportQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 0,
        retry: false,
      },
    },
  })
}

function RouteLoading() {
  return (
    <div className="route-loading" role="status" aria-label="Đang tải trang">
      <span className="route-loading__spinner" aria-hidden="true" />
    </div>
  )
}

function ShellErrorScreen({
  title,
  detail,
  technical,
  onRetry,
}: {
  title: string
  detail: string
  technical?: string
  onRetry?: () => void
}) {
  return (
    <section className="report-shell__error" role="alert">
      <span className="report-shell__error-icon" aria-hidden="true">
        <WarningCircle size={44} weight="duotone" />
      </span>
      <h1 className="report-shell__error-title">{title}</h1>
      <p className="report-shell__error-detail">{detail}</p>
      {technical ? <p className="report-shell__error-technical">Chi tiết: {technical}</p> : null}
      {onRetry ? (
        <Button variant="primary" icon={<ArrowClockwise size={18} weight="bold" aria-hidden="true" />} onClick={onRetry}>
          Thử lại
        </Button>
      ) : null}
    </section>
  )
}

/** Nghe `fnet-shell:navigate` (hợp đồng mục 4/9.5): kiểm allowlist rồi điều hướng; route lạ ⇒ trang báo cáo mặc định. */
function ShellNavigationBridge() {
  const navigate = useNavigate()
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const route = (event as CustomEvent<{ route?: unknown }>).detail?.route
      const allowed = resolveShellRoute(route)
      if (allowed === null) {
        console.warn('[fnet-shell] route không nằm trong allowlist, về trang mặc định:', typeof route === 'string' ? route.slice(0, 200) : typeof route)
      }
      navigate(allowed ?? getShellDefaultRoute())
    }
    window.addEventListener('fnet-shell:navigate', onNavigate)
    return () => window.removeEventListener('fnet-shell:navigate', onNavigate)
  }, [navigate])
  return null
}

function ReportShellRoutes({ initialRoute }: { initialRoute: string }) {
  // Shell luôn nạp /index.html rồi để web tự điều hướng tới initialRoute (BrowserRouter, không có rewrite).
  // initialRoute không hợp lệ / ngoài allowlist ⇒ trang báo cáo mặc định.
  const initial = resolveShellRoute(initialRoute) ?? getShellDefaultRoute()
  return (
    <Routes>
      <Route path="/" element={<Navigate to={initial} replace />} />
      <Route path="/index.html" element={<Navigate to={initial} replace />} />
      <Route path="/analysis/:slug" element={<ReportRoutePage />} />
      {/* Hai trang này vốn nằm trong AdminRoute ở app thường — giữ nguyên (không admin ⇒ về trang mặc định). */}
      <Route element={<AdminRoute />}>
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/dynamic-reports" element={<DynamicReportPage />} />
      </Route>
      {/* `/analysis/dashboard/:slug` TẠM TẮT và mọi route khác (kể cả /workstations, /login) rơi vào đây. */}
      <Route path="*" element={<Navigate to={getShellDefaultRoute()} replace />} />
    </Routes>
  )
}

type ProbeState =
  | { status: 'checking' }
  | { status: 'ok' }
  | { status: 'error'; reason: 'session' | 'network'; message: string }

function ReportShellSession({ shell }: { shell: FnetShell }) {
  const { pathname } = useLocation()
  const token = useAuthStore((state) => state.token)
  const [probe, setProbe] = useState<ProbeState>({ status: 'checking' })
  // Chỉ kiểm kết nối sau khi đã điều hướng khỏi `/`/`/index.html` (thứ tự hợp đồng: render → initialRoute → REST → ready).
  const navigated = !isShellRootPath(pathname)

  const check = useCallback(() => {
    setProbe({ status: 'checking' })
    void runReadyProbe(shell).then((result) => {
      setProbe(result.ok ? { status: 'ok' } : { status: 'error', reason: result.reason, message: result.message })
    })
  }, [shell])

  useEffect(() => {
    if (navigated) check()
  }, [navigated, check])

  const retry = useCallback(() => {
    // 401 ở lần gọi trước đã logout() store ⇒ dựng lại phiên từ vỏ trước khi gọi lại.
    bootstrapFnetShell()
    check()
  }, [check])

  // Phiên mất giữa chừng (một báo cáo nhận 401 ⇒ api/client.ts logout()): không đẩy về /login (không có ở chế độ này).
  if (token === null || (probe.status === 'error' && probe.reason === 'session')) {
    return (
      <ShellErrorScreen
        title="Phiên làm việc đã hết hạn"
        detail="Hãy đóng cửa sổ báo cáo rồi mở lại từ phần mềm quản lý để đăng nhập lại."
      />
    )
  }
  if (probe.status === 'error') {
    return (
      <ShellErrorScreen
        title="Không kết nối được máy chủ dữ liệu"
        detail="Kiểm tra phần mềm quản lý (Server) đang chạy bình thường, rồi bấm Thử lại."
        technical={probe.message}
        onRetry={retry}
      />
    )
  }
  // Báo cáo có thể tự tải khi mở trang (nặng, chạy trên g_MySQLConn dùng chung) ⇒ KHÔNG dựng route trang báo cáo
  // trước khi probe REST rẻ xong và `ready()` đã báo (vỏ có watchdog 5 giây). Ở `/`/`/index.html` (chưa điều hướng)
  // route chỉ là `<Navigate>` nên vẫn dựng để chạy bước điều hướng initialRoute trước khi probe.
  if (navigated && probe.status !== 'ok') {
    return <RouteLoading />
  }
  return (
    <Suspense fallback={<RouteLoading />}>
      <ReportShellRoutes initialRoute={shell.initialRoute} />
    </Suspense>
  )
}

/** Sidebar chỉ hiện khi còn phiên (401 ⇒ token null ⇒ màn "hết hạn" không kèm menu). */
function ReportShellSidebarGate() {
  const token = useAuthStore((state) => state.token)
  return token === null ? null : <ReportShellNav />
}

function formatIntegrityReason(reason?: string): string {
  switch (reason) {
    case 'no-current-idx':
      return 'Thiếu tệp chỉ mục current.idx'
    case 'idx-parse-err':
    case 'idx-version':
    case 'bad-build-id':
    case 'idx-no-files':
    case 'idx-header-mismatch':
    case 'idx-entry-invalid':
    case 'idx-entry-unsafe':
      return 'Chỉ mục current.idx không hợp lệ'
    case 'missing-file':
      return 'Thiếu tệp trong thư mục WebUI'
    case 'hash-mismatch':
    case 'size-sum-mismatch':
    case 'root-hash-mismatch':
      return 'Mã kiểm tra SHA-256 không khớp'
    case 'extra-or-missing-file':
      return 'Phát hiện tệp thừa hoặc thiếu trong thư mục WebUI'
    default:
      return reason ? `Mã lỗi: ${reason}` : 'Không xác minh được chữ ký thư mục'
  }
}

export function ReportShellApp() {
  const state = getShellState()
  const [queryClient] = useState(createReportQueryClient)
  const collapsed = useShellNavStore((s) => s.collapsed)
  const mobileOpen = useShellNavStore((s) => s.mobileOpen)
  const toggleMobile = useShellNavStore((s) => s.toggleMobile)
  const buildInfo = state.kind === 'report' ? state.shell.build : undefined
  // So sánh chặt `=== false`: vỏ cũ/thiếu trường `integrityOk` không được coi là vi phạm toàn vẹn.
  const showIntegrityWarn = buildInfo != null && buildInfo.integrityOk === false
  const hasNav = state.kind === 'report'
  // Đặt TRONG vùng nội dung (không phải con trực tiếp của lưới `app-shell`): hàng topbar cao 0 / ẩn ở cửa sổ rộng
  // nên một con lưới không có grid-area sẽ bị ẩn hoặc đẩy xuống hàng ngầm định.
  const integrityBanner =
    showIntegrityWarn && buildInfo ? (
      <div className="report-shell__integrity-warn" role="alert">
        <Warning size={16} weight="fill" aria-hidden="true" />
        <span className="report-shell__integrity-text">
          Cảnh báo: Mã nguồn WebUI không toàn vẹn ({formatIntegrityReason(buildInfo.reason)}).
        </span>
        <span className="report-shell__integrity-build">build:{buildInfo.id || 'unknown'}</span>
      </div>
    ) : null

  // Khung lưới `app-shell` của web (topbar / sidebar / content) — kích thước topbar + cột chỉnh ở reportShell.css.
  return (
    <div
      className={`report-shell app-shell${hasNav ? '' : ' report-shell--no-nav'}${hasNav && collapsed ? ' app-shell--collapsed' : ''}${
        hasNav && mobileOpen ? ' app-shell--nav-open' : ''
      }`}
    >
      <header className="report-shell__source">
        {hasNav ? (
          <IconButton
            className="app-mobile-menu"
            label={mobileOpen ? 'Đóng điều hướng' : 'Mở điều hướng'}
            icon={mobileOpen ? <X size={22} /> : <List size={22} />}
            onClick={toggleMobile}
          />
        ) : null}
      </header>
      {state.kind === 'report' ? (
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <ShellNavigationBridge />
            <ReportShellSidebarGate />
            <main id="main-content" className="report-shell__content" tabIndex={-1}>
              {integrityBanner}
              <ReportShellSession shell={state.shell} />
            </main>
          </BrowserRouter>
        </QueryClientProvider>
      ) : (
        <main id="main-content" className="report-shell__content" tabIndex={-1}>
          {integrityBanner}
          {state.kind === 'error' ? <ShellErrorScreen title={state.message} detail={state.detail} /> : null}
        </main>
      )}
      <ToastHost />
    </div>
  )
}
