// task manage-shell — cây render của chế độ `manage` (hợp đồng §14; design DESIGN_DISPLAY_SHELL_MANAGE.md §5). App.tsx rẽ vào đây
// khi `window.fnetShell.mode === 'manage'`; mode `report` / không có vỏ thì file này không chạy.
//
// KHÔNG mount (so với app thường): MainLayout, PromoBannerCluster, trạng thái WS, ShiftTopbarChip,
// OrderPauseTopbar, ShiftGate, ShiftBlockNotice, ChatToastHost, DebugMonitor, các poller badge menu.
// user chốt 2026-12-13 (đảo lại thiết kế ban đầu): topbar có lại nút Thông tin (LicenseButton), góc phải có Tin nhắn + Thông báo + đổi
// giao diện (không có Classic); user chốt 2026-12-16: thêm lại PaymentOnlineButton (Giao dịch online + chấm FB/SSE) nhưng CHỈ vai trò
// Quản lý; vai trò Phân tích/Quản lý nằm ở ô "Vai trò" của sidebar như web (không còn tab ở topbar); tên phòng máy
// ở sidebar cạnh đồng hồ. Để Tin nhắn/Thông báo chạy realtime, `ServerEventsProvider` (WebSocket) được mount SAU khi probe REST xong.
// GIỮ: ToastHost (thông báo 403 RBAC từ api/client.ts) + React Query không refetch ngầm (g_MySQLConn là MỘT kết nối dùng chung).
// Khóa/ẩn: xem manageShellPolicy.ts (khóa = giao diện, KHÔNG phải bảo mật).

import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowClockwise, List, Warning, WarningCircle, X } from '@phosphor-icons/react'
import { getServerInfo } from '../../api/system'
import { ToastHost } from '../../components/ToastHost'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { Button, IconButton } from '../../design-system/components'
import { ChatCenter } from '../../features/chat/ChatCenter'
import { LicenseButton } from '../../features/license/LicenseButton'
import { NotificationCenter } from '../../features/notifications/NotificationCenter'
import { PaymentOnlineButton } from '../../features/payment-online/PaymentOnlineButton'
import { useAuthStore } from '../../store/auth'
import { ServerEventsProvider } from '../../ws/ServerEventsProvider'
import { bootstrapFnetShell } from '../bootstrapShell'
import { getShellState, type FnetShell } from '../fnetShell'
import { getShellDefaultRoute } from '../reportRoutes'
import { runReadyProbe } from '../shellReady'
import { useShellNavStore } from '../shellNavStore'
import { LockedFeature } from './LockedFeature'
import { ManageNav } from './ManageNav'
import { ManageThemeSwitch } from './ManageThemeSwitch'
import { useAnalysisPages } from './useAnalysisPages'
import { MANAGE_PAGE_LIST } from './managePages'
import { isManageRootPath, landingOf, MANAGE_LANDING, resolveManageRoute, type ManageRole } from './manageRoutes'
import { gateOf, isAdminOnlyRoute } from './manageShellPolicy'
import { NoRightPage } from '../../components/NoRight'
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
  // [control-panel 2026-12-17] cu: isAdmin ? MANAGE_LANDING : getShellDefaultRoute(). Thu ngân cũng vào Bảng điều khiển ⇒ cùng landing.
  return MANAGE_LANDING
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

/** Trang chỉ-admin (xem ROUTE_ADMIN_ONLY): không phải admin ⇒ màn khiên, trang gốc KHÔNG mount (không gọi API, không sửa được). */
function AdminOnlyPage({ path, title, children }: { path: string; title: string; children: ReactNode }) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  if (isAdmin || !isAdminOnlyRoute(path)) return <>{children}</>
  return <NoRightPage title={title} />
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
      </Route>
      {/* Quản lý — [control-panel 2026-12-17] mở cho cả thu ngân (cu: nằm trong RequireAdmin). Quyền từng trang do trang tự kiểm; server
          chặn thật bằng token strictRbac. Trạng thái do manifest: locked ⇒ màn LockedFeature (KHÔNG mount trang ⇒ không gọi API của trang);
          hidden ⇒ không có route; trang chỉ-admin (theo server) ⇒ NoRightPage (không mount trang). */}
      {MANAGE_PAGE_LIST.map((page) => {
        const gate = gateOf('route', page.to)
        if (gate === 'hidden') return null
        const element =
          gate === 'locked' ? (
            <LockedFeature title={page.label} />
          ) : (
            <AdminOnlyPage path={page.to} title={page.label}>
              <page.Component />
            </AdminOnlyPage>
          )
        return <Route key={page.to} path={page.to} element={element} />
      })}
      <Route path="*" element={<ManageFallback role={role} />} />
    </Routes>
  )
}

type ProbeState =
  | { status: 'checking' }
  | { status: 'ok' }
  | { status: 'error'; reason: 'session' | 'network'; message: string }

function ManageTopbar({ role, queriesEnabled }: { role: ManageRole; queriesEnabled: boolean }) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const staffName = useAuthStore((state) => state.staffName)
  const mobileOpen = useShellNavStore((state) => state.mobileOpen)
  const toggleMobile = useShellNavStore((state) => state.toggleMobile)

  // MỘT lần, không poll. `enabled` chờ probe xong để không bắn thêm request trước `ready()`.
  const serverInfoQuery = useQuery({
    queryKey: ['server-info'],
    queryFn: getServerInfo,
    staleTime: Infinity,
    retry: false,
    enabled: queriesEnabled,
  })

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
        <div className="staff-summary">
          <span>{isAdmin ? 'Người dùng' : 'Nhân viên'}</span>
          <strong>{staffName || 'Phiên cục bộ'}</strong>
        </div>
        {/* Các thành phần có request chỉ mount sau khi probe REST xong (không bắn gì trước `ready()`). */}
        {queriesEnabled ? <LicenseButton /> : null}
        {/* user chốt 2026-12-16: nút "Giao dịch online" (kèm chấm FB/SSE) CHỈ ở vai trò Quản lý. Chấm FB/SSE lấy từ
            `listenerStatus` do ServerEventsProvider (mount sau probe) đẩy vào store ⇒ cùng điều kiện queriesEnabled. */}
        {queriesEnabled && role === 'management' ? <PaymentOnlineButton /> : null}
      </div>
      <div className="app-topbar__end">
        {queriesEnabled ? (
          <>
            <ChatCenter />
            <NotificationCenter />
          </>
        ) : null}
        <ManageThemeSwitch />
      </div>
    </header>
  )
}

function ManageShellSession({ shell }: { shell: FnetShell }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const token = useAuthStore((state) => state.token)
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
    () => resolveManageRoute(shell.initialRoute).role ?? 'management',
  )
  if (resolved.role && resolved.role !== lastRole) setLastRole(resolved.role)
  // [control-panel 2026-12-17] cu: `if (role === 'management' && !isAdmin) role = 'analysis'` và roles.push('management') chỉ khi isAdmin.
  const role: ManageRole = resolved.role ?? lastRole

  const roles: ManageRole[] = []
  if (analysisPages.length > 0) roles.push('analysis')
  roles.push('management')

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
      {/* Realtime cho Tin nhắn/Thông báo: chỉ nối WebSocket sau khi probe xong; không render gì. */}
      {probeOk ? <ServerEventsProvider>{null}</ServerEventsProvider> : null}
      <ManageTopbar role={role} queriesEnabled={probeOk} />
      <ManageNav role={role} roles={roles} onRoleChange={(next) => navigate(landingOf(next))} flagsEnabled={probeOk} />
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
