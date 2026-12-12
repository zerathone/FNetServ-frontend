// task manage-shell — cây render của chế độ `manage` (hợp đồng §14; design DESIGN_DISPLAY_SHELL_MANAGE.md §5). App.tsx rẽ vào đây
// khi `window.fnetShell.mode === 'manage'`; mode `report` / không có vỏ thì file này không chạy.
//
// KHÔNG mount (so với app thường): ServerEventsProvider (WebSocket), MainLayout, ChatCenter, NotificationCenter, LicenseButton,
// PaymentOnlineButton, PromoBannerCluster, trạng thái WS, đổi theme, ShiftTopbarChip, OrderPauseTopbar, ShiftGate, ShiftBlockNotice,
// ChatToastHost, DebugMonitor, các poller badge menu. Theme cố định `light` (bootstrapShell), không localStorage.
// GIỮ: ToastHost (thông báo 403 RBAC từ api/client.ts) + React Query không refetch ngầm (g_MySQLConn là MỘT kết nối dùng chung).
// Khóa/ẩn: xem manageShellPolicy.ts (khóa = giao diện, KHÔNG phải bảo mật).

import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowClockwise, ChartLineUp, List, Warning, WarningCircle, X, UsersThree } from '@phosphor-icons/react'
import { getLicenseInfo, getServerInfo } from '../../api/system'
import { ToastHost } from '../../components/ToastHost'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { Button, IconButton, Segmented, type SegmentedOption } from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { bootstrapFnetShell } from '../bootstrapShell'
import { getShellState, type FnetShell } from '../fnetShell'
import { getShellDefaultRoute } from '../reportRoutes'
import { runReadyProbe } from '../shellReady'
import { useShellNavStore } from '../shellNavStore'
import { LockedFeature } from './LockedFeature'
import { ManageNav } from './ManageNav'
import { useAnalysisPages } from './useAnalysisPages'
import { MANAGE_PAGE_LIST } from './managePages'
import { isManageRootPath, landingOf, MANAGE_LANDING, resolveManageRoute, type ManageRole } from './manageRoutes'
import { gateOf } from './manageShellPolicy'
import './manageShell.css'

const ReportRoutePage = lazy(() =>
  import('../../features/reports/ReportRoutePage').then((module) => ({ default: module.ReportRoutePage })),
)
const ReportsPage = lazy(() =>
  import('../../pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
)
const DynamicReportPage = lazy(() =>
  import('../../pages/DynamicReportPage').then((module) => ({ default: module.DynamicReportPage })),
)

/** Giống `report`: không refetch khi quay lại cửa sổ/mạng, không retry tự động, staleTime 0 (xem ReportShellApp). */
function createManageQueryClient() {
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

function ManageErrorScreen({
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
    <section className="manage-shell__error" role="alert">
      <span className="manage-shell__error-icon" aria-hidden="true">
        <WarningCircle size={44} weight="duotone" />
      </span>
      <h1 className="manage-shell__error-title">{title}</h1>
      <p className="manage-shell__error-detail">{detail}</p>
      {technical ? <p className="manage-shell__error-technical">Chi tiết: {technical}</p> : null}
      {onRetry ? (
        <Button variant="primary" icon={<ArrowClockwise size={18} weight="bold" aria-hidden="true" />} onClick={onRetry}>
          Thử lại
        </Button>
      ) : null}
    </section>
  )
}

/** Đích mặc định khi không rõ vai trò: admin → landing Quản lý, còn lại → báo cáo mặc định. Đọc quyền TƯƠI mỗi lần gọi. */
function defaultRoute(): string {
  return useAuthStore.getState().isAdmin ? MANAGE_LANDING : getShellDefaultRoute()
}

/** Nghe `fnet-shell:navigate` (hợp đồng mục 4/§14): kiểm allowlist riêng của `manage`; hidden/lạ ⇒ landing + warn. */
function ManageNavigationBridge() {
  const navigate = useNavigate()
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const route = (event as CustomEvent<{ route?: unknown }>).detail?.route
      const result = resolveManageRoute(route)
      if (result.kind === 'open' || result.kind === 'locked') {
        navigate(result.path)
        return
      }
      console.warn(
        `[fnet-shell] route ${result.kind === 'hidden' ? 'bị tắt' : 'không nằm trong allowlist'} ở chế độ manage, về trang mặc định:`,
        typeof route === 'string' ? route.slice(0, 200) : typeof route,
      )
      navigate(defaultRoute())
    }
    window.addEventListener('fnet-shell:navigate', onNavigate)
    return () => window.removeEventListener('fnet-shell:navigate', onNavigate)
  }, [navigate])
  return null
}

/** Route Quản lý + `/reports` `/dynamic-reports` vốn thuộc AdminRoute ở app thường: không phải admin ⇒ về báo cáo mặc định. */
function RequireAdmin() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  return isAdmin ? <Outlet /> : <Navigate to={getShellDefaultRoute()} replace />
}

/** Route ngoài allowlist hoặc `hidden` (nhóm Nhật ký, `/analysis/dashboard/:slug`, `/login`, route Thu ngân…): về landing của vai trò. */
function ManageFallback({ role }: { role: ManageRole }) {
  const { pathname } = useLocation()
  useEffect(() => {
    const kind = resolveManageRoute(pathname).kind
    console.warn(`[fnet-shell] route ${kind === 'hidden' ? 'bị tắt' : 'không nằm trong allowlist'} ở chế độ manage, về landing:`, pathname.slice(0, 200))
  }, [pathname])
  return <Navigate to={landingOf(role)} replace />
}

function ManageRoutes({ initialRoute, role }: { initialRoute: string; role: ManageRole }) {
  // Shell luôn nạp /index.html rồi để web tự điều hướng tới initialRoute (BrowserRouter, không có rewrite).
  const initial = (() => {
    const result = resolveManageRoute(initialRoute)
    return result.kind === 'open' || result.kind === 'locked' ? result.path : defaultRoute()
  })()
  return (
    <Routes>
      <Route path="/" element={<Navigate to={initial} replace />} />
      <Route path="/index.html" element={<Navigate to={initial} replace />} />
      {/* Phân tích — nhân viên có quyền xem báo cáo vẫn vào được (trang tự kiểm quyền); dashboard vẫn TẮT. */}
      <Route path="/analysis/:slug" element={<ReportRoutePage />} />
      <Route element={<RequireAdmin />}>
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/dynamic-reports" element={<DynamicReportPage />} />
        {/* Quản lý — trạng thái do manifest: locked ⇒ màn LockedFeature (KHÔNG mount trang ⇒ không gọi API của trang); hidden ⇒ không có route. */}
        {MANAGE_PAGE_LIST.map((page) => {
          const gate = gateOf('route', page.to)
          if (gate === 'hidden') return null
          const element = gate === 'locked' ? <LockedFeature title={page.label} /> : <page.Component />
          return <Route key={page.to} path={page.to} element={element} />
        })}
      </Route>
      <Route path="*" element={<ManageFallback role={role} />} />
    </Routes>
  )
}

type ProbeState =
  | { status: 'checking' }
  | { status: 'ok' }
  | { status: 'error'; reason: 'session' | 'network'; message: string }

function ManageTopbar({
  role,
  roles,
  onRoleChange,
  queriesEnabled,
}: {
  role: ManageRole
  roles: ManageRole[]
  onRoleChange: (role: ManageRole) => void
  queriesEnabled: boolean
}) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const staffName = useAuthStore((state) => state.staffName)
  const mobileOpen = useShellNavStore((state) => state.mobileOpen)
  const toggleMobile = useShellNavStore((state) => state.toggleMobile)

  // Hai query rẻ, MỘT lần, không poll. `enabled` chờ probe xong để không bắn thêm request trước `ready()`.
  const serverInfoQuery = useQuery({
    queryKey: ['server-info'],
    queryFn: getServerInfo,
    staleTime: Infinity,
    retry: false,
    enabled: queriesEnabled,
  })
  // Cùng queryKey với useLicenseInfo (dedupe cache) nhưng KHÔNG đặt refetchInterval 5 phút của hook đó — topbar không được poll.
  const licenseQuery = useQuery({
    queryKey: ['license-info'],
    queryFn: getLicenseInfo,
    staleTime: Infinity,
    retry: false,
    enabled: queriesEnabled,
  })
  const shopName = licenseQuery.data?.shopName || ''

  const options: SegmentedOption<ManageRole>[] = roles.map((item) =>
    item === 'analysis'
      ? { value: item, label: 'Phân tích', icon: <ChartLineUp size={16} weight="duotone" aria-hidden="true" /> }
      : { value: item, label: 'Quản lý', icon: <UsersThree size={16} weight="duotone" aria-hidden="true" /> },
  )

  return (
    <header className="app-topbar">
      <div className="app-topbar__start">
        <IconButton
          className="app-mobile-menu"
          label={mobileOpen ? 'Đóng điều hướng' : 'Mở điều hướng'}
          icon={mobileOpen ? <X size={24} /> : <List size={24} />}
          onClick={toggleMobile}
        />
        <div className="brand-mark-group">
          <Link className="brand-mark" to={landingOf(role)} aria-label="FNet - về trang chính">
            <img className="brand-mark__full brand-mark__full--color" src="/brand/logo_fnet-web_wordmark_20260813_color.png" alt="FNet" />
            <img className="brand-mark__full brand-mark__full--reversed" src="/brand/logo_fnet-web_wordmark_20260813_reversed.png" alt="FNet" />
            <img className="brand-mark__icon" src="/brand/logo_fnet-web_mark_20260813_square.png" alt="FNet" />
          </Link>
          {serverInfoQuery.data?.ver ? (
            <div className="brand-mark-group__meta">
              <span className="brand-mark-group__version">v{serverInfoQuery.data.ver}</span>
              {serverInfoQuery.data.rd ? <span className="brand-mark-group__release">{serverInfoQuery.data.rd}</span> : null}
            </div>
          ) : null}
        </div>
        {shopName ? (
          <div className="staff-summary manage-topbar__shop">
            <span>Phòng máy</span>
            <strong title={shopName}>{shopName}</strong>
          </div>
        ) : null}
        <div className="staff-summary">
          <span>{isAdmin ? 'Người dùng' : 'Nhân viên'}</span>
          <strong>{staffName || 'Phiên cục bộ'}</strong>
        </div>
      </div>
      <div className="app-topbar__end">
        {/* Chỉ còn một vai trò khả dụng ⇒ ẩn bộ chuyển. */}
        {roles.length > 1 ? (
          <Segmented ariaLabel="Vai trò" value={role} options={options} onChange={onRoleChange} />
        ) : null}
      </div>
    </header>
  )
}

function ManageShellSession({ shell }: { shell: FnetShell }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const token = useAuthStore((state) => state.token)
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const collapsed = useShellNavStore((state) => state.collapsed)
  const mobileOpen = useShellNavStore((state) => state.mobileOpen)
  const analysisPages = useAnalysisPages()
  const [probe, setProbe] = useState<ProbeState>({ status: 'checking' })
  // Chỉ kiểm kết nối sau khi đã điều hướng khỏi `/`/`/index.html` (thứ tự hợp đồng: render → initialRoute → REST → ready).
  const navigated = !isManageRootPath(pathname)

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

  // Vai trò đang chọn: suy từ đường dẫn hiện tại; route không thuộc vai trò nào (khóa/tắt/lạ) giữ vai trò gần nhất.
  const resolved = resolveManageRoute(pathname + search)
  const [lastRole, setLastRole] = useState<ManageRole>(
    () => resolveManageRoute(shell.initialRoute).role ?? (isAdmin ? 'management' : 'analysis'),
  )
  if (resolved.role && resolved.role !== lastRole) setLastRole(resolved.role)
  let role: ManageRole = resolved.role ?? lastRole
  if (role === 'management' && !isAdmin) role = 'analysis'

  const roles: ManageRole[] = []
  if (analysisPages.length > 0) roles.push('analysis')
  if (isAdmin) roles.push('management')

  // Phiên mất giữa chừng (một trang nhận 401 ⇒ api/client.ts logout()): không đẩy về /login (không có ở chế độ này).
  if (token === null || (probe.status === 'error' && probe.reason === 'session')) {
    return (
      <div className="manage-shell manage-shell--bare">
        <ManageErrorScreen
          title="Phiên làm việc đã hết hạn"
          detail="Hãy đóng cửa sổ Quản lý rồi mở lại từ phần mềm quản lý để đăng nhập lại."
        />
      </div>
    )
  }

  const probeOk = probe.status === 'ok'
  const buildInfo = shell.build
  // So sánh chặt `=== false`: vỏ cũ/thiếu trường `integrityOk` không được coi là vi phạm toàn vẹn.
  const showIntegrityWarn = buildInfo != null && buildInfo.integrityOk === false

  let content
  if (probe.status === 'error') {
    content = (
      <ManageErrorScreen
        title="Không kết nối được máy chủ dữ liệu"
        detail="Kiểm tra phần mềm quản lý (Server) đang chạy bình thường, rồi bấm Thử lại."
        technical={probe.message}
        onRetry={retry}
      />
    )
  } else if (navigated && !probeOk) {
    // Các trang có thể tự tải khi mở ⇒ KHÔNG dựng trang trước khi probe REST rẻ xong và `ready()` đã báo (vỏ có watchdog 5 giây).
    content = <RouteLoading />
  } else {
    content = <ManageRoutes initialRoute={shell.initialRoute} role={role} />
  }

  return (
    <div className={`manage-shell app-shell${collapsed ? ' app-shell--collapsed' : ''}${mobileOpen ? ' app-shell--nav-open' : ''}`}>
      <a className="skip-link" href="#main-content">
        Bỏ qua điều hướng
      </a>
      <ManageTopbar role={role} roles={roles} onRoleChange={(next) => navigate(landingOf(next))} queriesEnabled={probeOk} />
      <ManageNav role={role} flagsEnabled={probeOk} />
      <main id="main-content" className="app-content" tabIndex={-1}>
        {showIntegrityWarn ? (
          <div className="manage-shell__integrity-warn" role="alert">
            <Warning size={16} weight="fill" aria-hidden="true" />
            <span>Cảnh báo: WebUI không toàn vẹn.</span>
          </div>
        ) : null}
        {/* Reset theo pathname (không theo search: đổi tab Cài đặt chỉ đổi ?section= nên không remount trang). */}
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<RouteLoading />}>{content}</Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}

export function ManageShellApp() {
  const state = getShellState()
  const [queryClient] = useState(createManageQueryClient)
  if (state.kind !== 'manage') return null
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ManageNavigationBridge />
        <ManageShellSession shell={state.shell} />
      </BrowserRouter>
      <ToastHost />
    </QueryClientProvider>
  )
}
