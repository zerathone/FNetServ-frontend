import { useMutation, useQuery } from '@tanstack/react-query'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { logoutRequest } from '../api/auth'
import { getServerInfo } from '../api/system'
import { Button, IconButton, StatusBadge } from '../design-system/components'
import { useTheme } from '../design-system/theme/themeContext'
import type { ThemeId } from '../design-system/theme/themeRegistry'
import { useAuthStore } from '../store/auth'
import { useWsStatusStore } from '../store/wsStatus'
import { describeWsCloseCode } from '../lib/wsErrorText'
import { ChatCenter } from '../features/chat/ChatCenter'
import { NotificationCenter } from '../features/notifications/NotificationCenter'
import { LicenseButton } from '../features/license/LicenseButton'
import { useLicenseInfo } from '../features/license/useLicenseInfo'
import { LockScreen } from '../features/lock/LockScreen'
import { useSessionLock } from '../features/lock/useSessionLock'
import { PaymentOnlineButton } from '../features/payment-online/PaymentOnlineButton'
import { PromoBannerCluster } from '../features/promo-banner/PromoBannerCluster'
import { ShiftIncomeWidget } from '../features/shift-income/ShiftIncomeWidget'
import { OrderPauseTopbar } from '../features/shifts/OrderPauseTopbar'
import { ShiftBlockNotice } from '../features/shifts/ShiftBlockNotice'
import { ShiftGate } from '../features/shifts/ShiftGate'
import { ShiftTopbarChip, ShiftWidget } from '../features/shifts/ShiftWidget'
import { useShift } from '../features/shifts/useShift'
import { useMaterialFeature } from '../features/inventory/useMaterialFeature'
import { SHIFT_RIGHTS } from '../features/shifts/shiftManageModel'
import type { ShiftInfo } from '../api/shift'
import { NavItemBadges } from './NavItemBadges'
import { NavSearchBox, NavSearchResults } from './NavSearch'
import { SidebarClock } from './SidebarClock'
import { useNavSearch } from './useNavSearch'
import { buildNavSearchEntries, type NavSearchEntry, type NavSearchSource } from './navSearchIndex'
import {
  Desktop, Users, CallBell, ArrowsLeftRight, TerminalWindow,
  Detective, UsersThree,
  DesktopTower, SealPercent, AppWindow, ShieldWarning, ChartBar,
  ChartLineUp, FileText, Globe, Gear, Printer, ShieldCheck,
  Palette, SignOut, List, X, CaretRight, CaretLeft,
  Sun, MoonStars, Monitor, Flame, CaretDown, CashRegister, Ticket,
  CreditCard, Storefront,
  CurrencyCircleDollar, Coins, Clock, Gauge, HandCoins, Wallet, ChartPie, Timer, Notebook, Heartbeat,
  CalendarPlus, CalendarCheck, BellRinging, Warehouse, ClipboardText, UserGear,
  Lock, Tag,
} from '@phosphor-icons/react'
import { REPORT_PAGES, reportPath, reportViewCodes } from '../features/reports/reportCatalog'

const THEME_ICONS: Record<ThemeId, ReactNode> = {
  classic: <Monitor size={20} weight="duotone" />,
  light: <Sun size={20} weight="duotone" />,
  dark: <MoonStars size={20} weight="duotone" />,
  warm: <Flame size={20} weight="duotone" />,
}

type WorkspaceId = 'pos' | 'management' | 'analysis'

type NavigationItem = {
  to: string
  label: string
  shortLabel: string
  icon: ReactNode
  adminOnly?: boolean
  devOnly?: boolean
  /** Chỉ hiện khi chế độ ca đang bật (INT_SHIFT_MODE ≥ 1) — khách chưa dùng ca không thấy mục thừa. */
  shiftOnly?: boolean
  /** Ẩn khi cờ "Bán kèm + kho nguyên liệu" (option -2003) CHẮC CHẮN đang tắt; chưa biết (lỗi / máy chủ cũ) ⇒ vẫn hiện. */
  materialOnly?: boolean
  /** Hiện khi admin HOẶC có BẤT KỲ mã quyền nào trong danh sách (mã xem + mã xem tất cả). */
  rightAny?: number[]
  /** Nhóm hiển thị trong sidebar (Quản lý + Phân tích). Các mục cùng nhóm phải đứng liền nhau. */
  group?: string
  /** Mô tả thêm chỉ để tìm kiếm khớp (không hiển thị). */
  description?: string
}

type Workspace = {
  id: WorkspaceId
  label: string
  shortLabel: string
  icon: ReactNode
  landing: string
  adminOnly?: boolean
  /** Landing = mục đầu tiên user thấy được (nhóm có mục ẩn theo quyền, vd Phân tích). */
  dynamicLanding?: boolean
  items: NavigationItem[]
}

// Icon cho từng trang báo cáo (catalog là dữ liệu thuần, không chứa ReactNode).
const REPORT_ICONS: Record<string, ReactNode> = {
  'revenue-stats': <CurrencyCircleDollar size={24} weight="duotone" />,
  'service-revenue': <Storefront size={24} weight="duotone" />,
  'card-revenue': <CreditCard size={24} weight="duotone" />,
  'member-recharge': <Wallet size={24} weight="duotone" />,
  'machine-revenue': <Desktop size={24} weight="duotone" />,
  'free-time': <Clock size={24} weight="duotone" />,
  'free-money': <Coins size={24} weight="duotone" />,
  'member-debt': <HandCoins size={24} weight="duotone" />,
  'member-usage': <Timer size={24} weight="duotone" />,
  'income-summary': <ChartBar size={24} weight="duotone" />,
  'income-by-staff': <Users size={24} weight="duotone" />,
  'shift-report': <Notebook size={24} weight="duotone" />,
}
const DASHBOARD_ICON = <Gauge size={24} weight="duotone" />
const DEFAULT_REPORT_ICON = <ChartPie size={24} weight="duotone" />

// Toàn bộ trang báo cáo sau gộp (task web-report-params): thứ tự = thứ tự REPORT_PAGES.
const analysisItems: NavigationItem[] = REPORT_PAGES.map((def) => ({
  to: reportPath(def),
  label: def.title,
  shortLabel: def.shortLabel,
  icon: REPORT_ICONS[def.id] ?? (def.dashboard ? DASHBOARD_ICON : DEFAULT_REPORT_ICON),
  adminOnly: def.dashboard ? true : undefined,
  rightAny: def.dashboard ? undefined : reportViewCodes(def),
  group: def.group,
  description: def.description,
}))

const GROUP_LABELS: Record<string, string> = {
  new: 'Báo cáo V2',
  legacy: 'Thống kê',
  dashboard: 'Dashboard',
  // Vai trò Quản lý — gom theo chức năng (khoá riêng, không trùng nhóm báo cáo vì trạng thái thu gọn dùng chung).
  'mg-customer': 'Khách hàng & tài khoản',
  'mg-sales': 'Dịch vụ & bán hàng',
  'mg-machine': 'Máy trạm & ứng dụng',
  'mg-log': 'Nhật ký',
  'mg-config': 'Cấu hình hệ thống',
}

// Hiện ở sidebar thu gọn thay cho nhãn nhóm.
const GROUP_BADGES: Record<string, string> = {
  new: 'V2',
  legacy: 'Cũ',
  dashboard: 'DB',
  'mg-customer': 'KH',
  'mg-sales': 'DV',
  'mg-machine': 'MÁY',
  'mg-log': 'NK',
  'mg-config': 'CH',
}

function isItemVisible(
  item: NavigationItem,
  isAdmin: boolean,
  hasRight: (code: number) => boolean,
  shiftEnabled: boolean,
  materialEnabled = true,
) {
  if (item.adminOnly && !isAdmin) return false
  if (item.devOnly && !import.meta.env.DEV) return false
  if (item.shiftOnly && !shiftEnabled) return false
  if (item.materialOnly && !materialEnabled) return false
  if (item.rightAny && !isAdmin && !item.rightAny.some(hasRight)) return false
  return true
}

const workspaces: readonly Workspace[] = [
  {
    id: 'pos',
    label: 'Thu ngân',
    shortLabel: 'Thu ngân',
    icon: <CashRegister size={20} weight="duotone" />,
    landing: '/workstations',
    items: [
      { to: '/workstations', label: 'Máy trạm', shortLabel: 'Máy', icon: <Desktop size={24} weight="duotone" /> },
      { to: '/health_monitor', label: 'Theo dõi hoạt động', shortLabel: 'Theo dõi', icon: <Heartbeat size={24} weight="duotone" /> },
      {
        to: '/users',
        label: 'Tài khoản',
        shortLabel: 'Khách',
        icon: <Users size={24} weight="duotone" />,
      },
      { to: '/orders', label: 'Đơn dịch vụ', shortLabel: 'Đơn', icon: <CallBell size={24} weight="duotone" /> },
      { to: '/online-booking', label: 'Đặt máy trước', shortLabel: 'Đặt máy', icon: <CalendarPlus size={24} weight="duotone" /> },
      // Ca làm việc (S3/F2): admin hoặc nhân viên có quyền 9418 "Xem mọi ca làm việc" (rightAny).
      {
        to: '/shifts',
        label: 'Ca làm việc',
        shortLabel: 'Ca',
        icon: <ClipboardText size={24} weight="duotone" />,
        shiftOnly: true,
        rightAny: [SHIFT_RIGHTS.VIEW_ALL],
        description: 'doanh thu theo ca, đối soát, đóng ca',
      },
      { to: '/combo_sale', label: 'Bán COMBO', shortLabel: 'COMBO', icon: <Ticket size={24} weight="duotone" /> },
      { to: '/card-sale', label: 'Bán thẻ nạp', shortLabel: 'Thẻ nạp', icon: <CreditCard size={24} weight="duotone" /> },
      { to: '/logs/voucher', label: 'Giao dịch', shortLabel: 'GD', icon: <ArrowsLeftRight size={24} weight="duotone" /> },
      { to: '/logs/system', label: 'Nhật ký hệ thống', shortLabel: 'Log', icon: <TerminalWindow size={24} weight="duotone" /> },
    ],
  },
  {
    id: 'management',
    label: 'Quản lý',
    shortLabel: 'QL',
    icon: <UsersThree size={20} weight="duotone" />,
    landing: '/users/legacy',
    adminOnly: true,
    items: [
      // Nhóm 1 — Khách hàng & tài khoản
      { to: '/users/legacy', label: 'Tài khoản', shortLabel: 'HV', icon: <Users size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/cards', label: 'Thẻ nạp', shortLabel: 'Thẻ', icon: <CreditCard size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/anonyms', label: 'Khách vãng lai', shortLabel: 'Khách', icon: <Detective size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/user-groups', label: 'Nhóm người dùng', shortLabel: 'Nhóm', icon: <UsersThree size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/labels', label: 'Nhãn hội viên', shortLabel: 'Nhãn', icon: <Tag size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/staff-rights', label: 'Phân quyền nhân viên', shortLabel: 'Quyền', icon: <ShieldCheck size={24} weight="duotone" />, group: 'mg-customer' },
      { to: '/staff-roles', label: 'Vai trò nhân viên', shortLabel: 'Vai trò', icon: <UserGear size={24} weight="duotone" />, group: 'mg-customer' },
      // Nhóm 2 — Dịch vụ & bán hàng
      { to: '/services', label: 'Dịch vụ & hàng hóa', shortLabel: 'DV', icon: <Storefront size={24} weight="duotone" />, group: 'mg-sales' },
      { to: '/inventory', label: 'Nguyên liệu', shortLabel: 'Nguyên liệu', icon: <Warehouse size={24} weight="duotone" />, group: 'mg-sales', materialOnly: true },
      { to: '/combos', label: 'COMBO', shortLabel: 'CB', icon: <Ticket size={24} weight="duotone" />, group: 'mg-sales' },
      { to: '/promotions', label: 'Khuyến mãi', shortLabel: 'KM', icon: <SealPercent size={24} weight="duotone" />, group: 'mg-sales' },
      { to: '/online-booking/settings', label: 'Đặt máy trước', shortLabel: 'Đặt máy', icon: <CalendarCheck size={24} weight="duotone" />, group: 'mg-sales' },
      { to: '/shifts', label: 'Ca làm việc', shortLabel: 'Ca', icon: <ClipboardText size={24} weight="duotone" />, group: 'mg-sales', shiftOnly: true },
      // Nhóm 3 — Máy trạm & ứng dụng
      { to: '/workstations', label: 'Máy trạm', shortLabel: 'Máy', icon: <Desktop size={24} weight="duotone" />, group: 'mg-machine' },
      { to: '/machine-groups', label: 'Nhóm máy', shortLabel: 'Nhóm', icon: <DesktopTower size={24} weight="duotone" />, group: 'mg-machine' },
      { to: '/health_monitor', label: 'Theo dõi hoạt động', shortLabel: 'Theo dõi', icon: <Heartbeat size={24} weight="duotone" />, group: 'mg-machine' },
      { to: '/apps', label: 'Ứng dụng', shortLabel: 'App', icon: <AppWindow size={24} weight="duotone" />, group: 'mg-machine' },
      { to: '/webblock', label: 'Khống chế Web/App', shortLabel: 'Web', icon: <ShieldWarning size={24} weight="duotone" />, group: 'mg-machine' },
      // Nhóm 4 — Nhật ký
      { to: '/logs/voucher', label: 'Nhật ký giao dịch', shortLabel: 'GD', icon: <FileText size={24} weight="duotone" />, group: 'mg-log' },
      { to: '/logs/system', label: 'Nhật ký hệ thống', shortLabel: 'HT', icon: <TerminalWindow size={24} weight="duotone" />, group: 'mg-log' },
      { to: '/logs/server', label: 'Nhật ký máy chủ', shortLabel: 'SV', icon: <TerminalWindow size={24} weight="duotone" />, group: 'mg-log' },
      { to: '/logs/webhistory', label: 'Nhật ký duyệt web', shortLabel: 'Web', icon: <Globe size={24} weight="duotone" />, group: 'mg-log' },
      // Nhóm 5 — Cấu hình hệ thống (các trang "Cài đặt con" nằm cả trong ô tìm kiếm: /settings?section=…)
      { to: '/settings', label: 'Cài đặt', shortLabel: 'Đặt', icon: <Gear size={24} weight="duotone" />, group: 'mg-config' },
      { to: '/printers', label: 'Máy in', shortLabel: 'In', icon: <Printer size={24} weight="duotone" />, group: 'mg-config' },
      { to: '/notification-settings', label: 'Thiết lập thông báo', shortLabel: 'TB', icon: <BellRinging size={24} weight="duotone" />, group: 'mg-config' },
      {
        to: '/ui-catalog',
        label: 'Danh mục giao diện',
        shortLabel: 'UI',
        icon: <Palette size={24} weight="duotone" />,
        devOnly: true,
        group: 'mg-config',
      },
    ],
  },
  {
    id: 'analysis',
    label: 'Phân tích',
    shortLabel: 'PT',
    icon: <ChartLineUp size={20} weight="duotone" />,
    landing: reportPath(REPORT_PAGES[0]),
    // Không còn adminOnly: nhân viên có quyền báo cáo phải thấy nhóm này. Ẩn theo quyền từng mục
    // (rightAny) + ẩn cả nhóm khi không có mục nào hiển thị được. 2 mục cũ `Doanh thu` (/reports) và
    // `Trung tâm báo cáo` (/dynamic-reports) đã bỏ khỏi menu (route + file vẫn giữ).
    dynamicLanding: true,
    items: analysisItems,
  },
]

function getLanding(
  workspace: Workspace,
  isAdmin: boolean,
  hasRight: (code: number) => boolean,
  shiftEnabled: boolean,
) {
  if (!workspace.dynamicLanding) return workspace.landing
  return workspace.items.find((item) => isItemVisible(item, isAdmin, hasRight, shiftEnabled))?.to ?? workspace.landing
}

function getWorkspace(id: WorkspaceId) {
  return workspaces.find((workspace) => workspace.id === id) ?? workspaces[0]
}

export function MainLayout({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const logout = useAuthStore((state) => state.logout)
  const staffName = useAuthStore((state) => state.staffName)
  const isAdmin = useAuthStore((state) => state.isAdmin)
  // task session-lock-fe: đang tạm khóa ⇒ render <LockScreen/> thay cho toàn bộ giao diện (rẽ nhánh ở JSX cuối, SAU mọi hook).
  const locked = useAuthStore((state) => state.locked)
  const wsConnected = useWsStatusStore((state) => state.connected)
  const wsCloseInfo = useWsStatusStore((state) => state.closeInfo)
  const wsCloseText = wsConnected ? null : describeWsCloseCode(wsCloseInfo)
  const { theme, setTheme, themes } = useTheme()
  const [workspaceId, setWorkspaceId] = useState<WorkspaceId>('pos')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const workspaceMenuRef = useRef<HTMLDivElement>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())

  const toggleGroup = (group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })
  }

  // rights: subscribe để menu tự cập nhật khi quyền session đổi (hasRight đọc store, không tự re-render).
  const hasRight = useAuthStore((state) => state.hasRight)
  const rights = useAuthStore((state) => state.rights)

  // task work-shift S2/S3: chế độ ca bật + ca đang mở của mình (Đăng xuất ⇒ Chốt ca; mục menu "Ca làm việc" chỉ hiện khi bật).
  const { enabled: shiftEnabled, shift: currentShift } = useShift()
  // Cờ -2003 dùng chung với FFood quầy: tắt ⇒ ẩn mục Nguyên liệu (kho hàng hóa nằm ở trang Dịch vụ nên không bị ảnh hưởng).
  const materialEnabled = useMaterialFeature().enabled !== false

  const availableWorkspaces = useMemo(
    () =>
      workspaces.filter(
        (item) =>
          (!item.adminOnly || isAdmin) &&
          item.items.some((navItem) => isItemVisible(navItem, isAdmin, hasRight, shiftEnabled, materialEnabled)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rights` là phụ thuộc thật của hasRight
    [isAdmin, hasRight, rights, shiftEnabled, materialEnabled],
  )
  const workspace = getWorkspace(workspaceId)
  const navigationItems = workspace.items.filter((item) => isItemVisible(item, isAdmin, hasRight, shiftEnabled, materialEnabled))
  // Riêng trang Theo dõi hoạt động tự poll danh sách máy + phần cứng (PollSteps) -> badge ở menu không poll chồng lên.
  const pollNavData = location.pathname !== '/health_monitor'

  // Tìm kiếm menu: chỉ mục gồm mọi mục user được thấy ở MỌI vai trò (+ cài đặt con), không chỉ vai trò đang mở.
  const searchEntries = useMemo(() => {
    const sources: NavSearchSource[] = availableWorkspaces.flatMap((item) =>
      item.items
        .filter((navItem) => isItemVisible(navItem, isAdmin, hasRight, shiftEnabled, materialEnabled))
        .map((navItem) => ({
          workspaceId: item.id,
          workspaceLabel: item.label,
          to: navItem.to,
          label: navItem.label,
          groupLabel: navItem.group ? GROUP_LABELS[navItem.group] : undefined,
          description: navItem.description,
        })),
    )
    return buildNavSearchEntries(sources, workspaceId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rights` là phụ thuộc thật của hasRight
  }, [availableWorkspaces, isAdmin, hasRight, rights, workspaceId, shiftEnabled, materialEnabled])
  const navSearch = useNavSearch(searchEntries)
  const showNavSearch = workspaceId !== 'pos'
  const navIconByPath = useMemo(() => {
    const map = new Map<string, ReactNode>()
    for (const item of workspaces) for (const navItem of item.items) if (!map.has(navItem.to)) map.set(navItem.to, navItem.icon)
    return map
  }, [])

  useEffect(() => {
    // Workspace hiện tại không còn khả dụng (đăng xuất/đổi quyền): về Thu ngân.
    if (!availableWorkspaces.some((item) => item.id === workspaceId)) setWorkspaceId('pos')
  }, [availableWorkspaces, workspaceId])

  useEffect(() => {
    setMobileNavOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!themeMenuOpen) return

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) setThemeMenuOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThemeMenuOpen(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [themeMenuOpen])

  useEffect(() => {
    if (!workspaceMenuOpen) return

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!workspaceMenuRef.current?.contains(event.target as Node)) setWorkspaceMenuOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWorkspaceMenuOpen(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [workspaceMenuOpen])

  const serverInfoQuery = useQuery({
    queryKey: ['server-info'],
    queryFn: getServerInfo,
    staleTime: Infinity,
    retry: false,
  })

  // Hook chung với LicenseButton (useLicenseInfo) -> cùng queryKey, cùng cache, không tốn thêm request.
  const licenseInfoQuery = useLicenseInfo()
  const shopName = licenseInfoQuery.data?.shopName || ''

  const logoutMutation = useMutation({
    mutationFn: logoutRequest,
    onSettled: () => {
      logout()
      navigate('/login', { replace: true })
    },
  })

  // task work-shift S2: INT_SHIFT_MODE ≥ 1 và đang có ca ⇒ Đăng xuất mở Dialog Chốt ca thay vì thoát ngay.
  // mode = 0 / chưa biết / chưa có ca ⇒ logout y hệt cũ. (`shiftEnabled`, `currentShift` lấy từ useShift() ở trên.)
  const [closingShift, setClosingShift] = useState<ShiftInfo | null>(null)
  const requestLogout = () => {
    if (shiftEnabled && currentShift) setClosingShift(currentShift)
    else logoutMutation.mutate()
  }

  // task session-lock-fe: Tạm khóa (nút + Ctrl+L). Gọi server trước, thành công mới khóa. Khi vào màn hình khóa, đặt lại mọi state
  // mở của dialog/menu thuộc layout (chúng không được render lúc khóa, và không được bật lại khi mở khóa).
  const sessionLock = useSessionLock({
    onLocked: () => {
      setClosingShift(null)
      setThemeMenuOpen(false)
      setWorkspaceMenuOpen(false)
      setMobileNavOpen(false)
    },
  })

  const changeWorkspace = (nextId: WorkspaceId) => {
    const nextWorkspace = getWorkspace(nextId)
    if (!availableWorkspaces.some((item) => item.id === nextId)) return
    setWorkspaceId(nextId)
    setWorkspaceMenuOpen(false)
    navSearch.clear() // từ khóa gõ ở vai trò này không nên còn sót khi quay lại từ vai trò khác
    navigate(getLanding(nextWorkspace, isAdmin, hasRight, shiftEnabled))
  }

  const selectSearchEntry = (entry: NavSearchEntry) => {
    const basePath = entry.to.split('?')[0]
    if (availableWorkspaces.some((item) => item.id === entry.workspaceId)) {
      setWorkspaceId(entry.workspaceId as WorkspaceId)
    }
    // Mở lại nhóm đang thu gọn để mục đích hiện ra và được tô sáng trong sidebar.
    const targetGroup = getWorkspace(entry.workspaceId as WorkspaceId).items.find((item) => item.to === basePath)?.group
    if (targetGroup) {
      setCollapsedGroups((prev) => {
        if (!prev.has(targetGroup)) return prev
        const next = new Set(prev)
        next.delete(targetGroup)
        return next
      })
    }
    navigate(entry.to)
    navSearch.clear()
    setMobileNavOpen(false)
  }

  // task session-lock-fe: khóa ⇒ gỡ HẾT (sidebar, topbar, trang, ShiftGate, ShiftBlockNotice, dialog/menu) khỏi cây — không dùng lớp phủ CSS.
  // Mọi hook đã được gọi ở trên nên rẽ nhánh ở đây không vi phạm luật hook.
  if (locked) return <LockScreen />

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? 'app-shell--collapsed' : ''} ${
        mobileNavOpen ? 'app-shell--nav-open' : ''
      }`}
    >
      <a className="skip-link" href="#main-content">
        Bỏ qua điều hướng
      </a>

      <header className="app-topbar">
        <div className="app-topbar__start">
          <IconButton
            className="app-mobile-menu"
            label={mobileNavOpen ? 'Đóng điều hướng' : 'Mở điều hướng'}
            icon={mobileNavOpen ? <X size={24} /> : <List size={24} />}
            onClick={() => setMobileNavOpen((value) => !value)}
          />
          <div className="brand-mark-group">
            <NavLink className="brand-mark" to={workspace.landing} aria-label="FNet - về trang chính">
              <img
                className="brand-mark__full brand-mark__full--color"
                src="/brand/logo_fnet-web_wordmark_20260813_color.png"
                alt="FNet"
              />
              <img
                className="brand-mark__full brand-mark__full--reversed"
                src="/brand/logo_fnet-web_wordmark_20260813_reversed.png"
                alt="FNet"
              />
              <img className="brand-mark__icon" src="/brand/logo_fnet-web_mark_20260813_square.png" alt="FNet" />
            </NavLink>
            {serverInfoQuery.data?.ver ? (
              <div className="brand-mark-group__meta">
                <span className="brand-mark-group__version">v{serverInfoQuery.data.ver}</span>
                {serverInfoQuery.data.rd ? (
                  <span className="brand-mark-group__release">{serverInfoQuery.data.rd}</span>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="staff-summary">
            <span>{isAdmin ? 'Người dùng' : 'Nhân viên'}</span>
            <strong>{staffName || 'Phiên cục bộ'}</strong>
          </div>
          <LicenseButton />
          <PaymentOnlineButton />
          <PromoBannerCluster />
          {/* task work-shift S2: lối vào ca cho giao diện Cổ điển (sidebar header bị ẩn); chỉ hiện bằng CSS ở classic. */}
          {workspaceId === 'pos' ? <ShiftTopbarChip /> : null}
          {/* task work-shift S3b-FE: "Dừng nhận đơn" mọi trang/vai trò, nằm trong chiều cao topbar (tự ẩn khi INT_SHIFT_MODE = 0
              hoặc đang nhận đơn). Đặt cạnh chip ca để giao diện Cổ điển (không có widget sidebar) cũng thấy ngay. */}
          <OrderPauseTopbar />
        </div>

        <div className="app-topbar__end">
          <span className="app-topbar__ws-status">
            <span className="app-topbar__ws-status-label">Kết nối</span>
            <StatusBadge tone={wsConnected ? 'success' : 'warning'}>
              {wsConnected ? 'Trực tuyến' : 'Mất realtime'}
            </StatusBadge>
            {wsCloseText ? <span className="app-topbar__ws-status-error">{wsCloseText}</span> : null}
          </span>
          <ChatCenter />
          <NotificationCenter />
          <div className="theme-switcher" ref={themeMenuRef}>
            <button
              type="button"
              className="theme-switcher__trigger"
              aria-label="Giao diện"
              aria-haspopup="menu"
              aria-expanded={themeMenuOpen}
              onClick={() => setThemeMenuOpen((value) => !value)}
            >
              <span aria-hidden="true">{THEME_ICONS[theme]}</span>
            </button>
            {themeMenuOpen ? (
              <div className="theme-switcher__menu" role="menu" aria-label="Chọn giao diện">
                {themes.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={item.id === theme}
                    className={
                      item.id === theme
                        ? 'theme-switcher__option theme-switcher__option--active'
                        : 'theme-switcher__option'
                    }
                    onClick={() => {
                      setTheme(item.id)
                      setThemeMenuOpen(false)
                    }}
                  >
                    <span aria-hidden="true">{THEME_ICONS[item.id]}</span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <aside className="app-sidebar" aria-label={`Điều hướng ${workspace.label}`}>
        <div className="app-sidebar__header">
          <div className="app-sidebar__header-row">
            <SidebarClock />
            {shopName ? (
              <span className="app-sidebar__shop-name" title={shopName}>
                {shopName}
              </span>
            ) : null}
            <IconButton
              className="app-sidebar__collapse"
              label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              icon={sidebarCollapsed ? <CaretRight size={20} /> : <CaretLeft size={20} />}
              onClick={() => setSidebarCollapsed((value) => !value)}
            />
          </div>
          <div className="workspace-switcher" ref={workspaceMenuRef}>
            <span className="workspace-switcher__role-label">Vai trò</span>
            <div className="workspace-switcher__control">
              <button
                type="button"
                className="workspace-switcher__trigger"
                title={sidebarCollapsed ? workspace.label : undefined}
                aria-haspopup="listbox"
                aria-expanded={workspaceMenuOpen}
                onClick={() => setWorkspaceMenuOpen((value) => !value)}
              >
                <span className="workspace-switcher__label">{workspace.label}</span>
                <span className="workspace-switcher__icon" aria-hidden="true">
                  {workspace.icon}
                </span>
                <CaretDown className="workspace-switcher__caret" size={14} weight="bold" aria-hidden="true" />
              </button>
              {workspaceMenuOpen ? (
                <div className="workspace-switcher__menu" role="listbox" aria-label="Không gian làm việc">
                  {availableWorkspaces.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={item.id === workspaceId}
                      className={
                        item.id === workspaceId
                          ? 'workspace-switcher__option workspace-switcher__option--active'
                          : 'workspace-switcher__option'
                      }
                      onClick={() => changeWorkspace(item.id)}
                    >
                      <span className="workspace-switcher__option-label">{item.label}</span>
                      <span className="workspace-switcher__icon" aria-hidden="true">
                        {item.icon}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
          {/* Chỉ ở vai trò Thu ngân (pos); sang Quản lý / Phân tích thì widget không hiện. */}
          {workspaceId === 'pos' ? <ShiftIncomeWidget /> : null}
          {/* task work-shift S2: widget ca (tự ẩn khi INT_SHIFT_MODE = 0). */}
          {workspaceId === 'pos' ? <ShiftWidget /> : null}
        </div>

        {/* Thu ngân (pos) không dùng tìm kiếm chức năng — menu chỉ có vài mục, không cần; chỉ Quản lý / Phân tích mới có. */}
        {showNavSearch ? (
          <NavSearchBox
            search={navSearch}
            collapsed={sidebarCollapsed}
            onExpand={() => setSidebarCollapsed(false)}
            onSelect={selectSearchEntry}
          />
        ) : null}

        <nav className="workspace-nav">
          {showNavSearch && navSearch.searching && !sidebarCollapsed ? (
            <NavSearchResults
              search={navSearch}
              getIcon={(entry) => navIconByPath.get(entry.to.split('?')[0])}
              onSelect={selectSearchEntry}
            />
          ) : null}
          {(showNavSearch && navSearch.searching && !sidebarCollapsed ? [] : navigationItems).map((item, index) => {
            const prevItem = index > 0 ? navigationItems[index - 1] : null
            const showGroupHeader = item.group != null && item.group !== prevItem?.group
            const isGroupCollapsed = item.group != null && collapsedGroups.has(item.group)
            return (
              <Fragment key={`${workspace.id}-${item.to}`}>
                {showGroupHeader && (
                  <button
                    type="button"
                    className={
                      isGroupCollapsed
                        ? 'workspace-nav__group-header workspace-nav__group-header--collapsed'
                        : 'workspace-nav__group-header'
                    }
                    onClick={() => item.group && toggleGroup(item.group)}
                    title={sidebarCollapsed ? (GROUP_LABELS[item.group!] ?? item.group) : undefined}
                    aria-expanded={!isGroupCollapsed}
                  >
                    <span className="workspace-nav__group-label">{GROUP_LABELS[item.group!] ?? item.group}</span>
                    <span className="workspace-nav__group-badge">{GROUP_BADGES[item.group!] ?? ''}</span>
                    <span className="workspace-nav__group-caret" aria-hidden="true">
                      <CaretRight size={10} weight="bold" />
                    </span>
                  </button>
                )}
                {!isGroupCollapsed && (
                  <NavLink
                    to={item.to}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      isActive ? 'workspace-nav__link workspace-nav__link--active' : 'workspace-nav__link'
                    }
                  >
                    <span className="workspace-nav__icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="workspace-nav__label">{item.label}</span>
                    <span className="workspace-nav__short">{item.shortLabel}</span>
                    <NavItemBadges to={item.to} pollNavData={pollNavData} />
                  </NavLink>
                )}
              </Fragment>
            )
          })}
        </nav>

        <div className="app-sidebar__footer">
          {/* task session-lock-fe: ẩn khi máy chủ chưa hỗ trợ (404/501) hoặc tài khoản sysadmin (staffId 0). */}
          {sessionLock.canLock ? (
            <Button
              variant="ghost"
              block
              loading={sessionLock.locking}
              onClick={() => void sessionLock.requestLock()}
              title="Tạm khóa phiên (Ctrl+L) — ca làm việc vẫn giữ nguyên"
            >
              <span aria-hidden="true"><Lock size={20} weight="bold" /></span>
              <span className="workspace-nav__label">Tạm khóa</span>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            block
            loading={logoutMutation.isPending}
            onClick={requestLogout}
          >
            <span aria-hidden="true"><SignOut size={20} weight="bold" /></span>
            <span className="workspace-nav__label">Đăng xuất</span>
          </Button>
          <div className="app-sidebar__version" title={`Build: ${__FNET_BUILD_TIME__}`}>
            Build: {__FNET_BUILD_TIME__}
          </div>
        </div>
      </aside>

      {mobileNavOpen ? (
        <button
          type="button"
          className="app-nav-scrim"
          aria-label="Đóng điều hướng"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <main id="main-content" className="app-content" tabIndex={-1}>
        {children}
      </main>

      <ShiftGate
        workspaceId={workspaceId}
        closingShift={closingShift}
        onCloseCancel={() => setClosingShift(null)}
        onLogout={() => logoutMutation.mutate()}
        logoutPending={logoutMutation.isPending}
      />
      {/* S5-FE: thẻ thông báo SHIFT_REQUIRED / ORDER_PAUSED dùng chung cho mọi màn (đẩy từ api/client.ts). */}
      <ShiftBlockNotice />
    </div>
  )
}
