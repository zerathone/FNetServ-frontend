// task manage-shell — sidebar của chế độ `manage` theo vai trò đang chọn (Phân tích | Quản lý). Dùng lại class `app-sidebar` /
// `workspace-nav__*` / `nav-search*` của web; KHÔNG import MainLayout (kéo theo chat/license/poller). Badge đếm: CHỈ vai trò Quản lý (user chốt 2026-12-16), dùng lại `NavItemBadges` của web.
// Mục `locked` = nút `aria-disabled` có ổ khóa (không điều hướng, bấm chỉ hiện chú thích); `hidden` = không render.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  CaretDown, CaretLeft, CaretRight, ChartBar, ChartLineUp, ChartPie, Clock, Coins, CreditCard, CurrencyCircleDollar, Desktop,
  HandCoins, Notebook, Storefront, Timer, Users, UsersThree, Wallet,
} from '@phosphor-icons/react'
import { useLicenseInfo } from '../../features/license/useLicenseInfo'
import { getShiftCurrent } from '../../api/shift'
import { getShopCounterSettings } from '../../api/settings'
import { IconButton } from '../../design-system/components'
import { REPORT_PAGES, reportPath } from '../../features/reports/reportCatalog'
import { SHOP_COUNTER_QUERY_KEY } from '../../features/inventory/useMaterialFeature'
import { buildNavSearchEntries, type NavSearchEntry, type NavSearchSource } from '../../layouts/navSearchIndex'
import { MenuScopeSwitch } from '../../layouts/MenuScopeSwitch'
import { NavItemBadges } from '../../layouts/NavItemBadges'
import { useMenuScope } from '../../layouts/useMenuScope'
import { NavSearchBox, NavSearchResults } from '../../layouts/NavSearch'
import { SidebarClock } from '../../layouts/SidebarClock'
import { useNavSearch } from '../../layouts/useNavSearch'
import { useAuthStore } from '../../store/auth'
import { getShellState } from '../fnetShell'
import { useShellNavStore } from '../shellNavStore'
import { LockBadge } from './LockedFeature'
import { MANAGE_GROUP_BADGES, MANAGE_GROUP_LABELS, MANAGE_PAGE_LIST, type ManagePageDef } from './managePages'
import { type ManageRole, type ManagePath } from './manageRoutes'
import { gateOf, isAdminOnlyRoute, LOCKED_HINT } from './manageShellPolicy'
import { NO_RIGHT_HINT, NoRightBadge } from '../../components/NoRight'
import { useAnalysisPages } from './useAnalysisPages'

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
const DEFAULT_REPORT_ICON = <ChartPie size={24} weight="duotone" />

const REPORT_GROUP_LABELS: Record<string, string> = { new: 'Báo cáo V2', legacy: 'Thống kê' }
const REPORT_GROUP_BADGES: Record<string, string> = { new: 'V2', legacy: 'Cũ' }

/** Mọi báo cáo thường (không dashboard) — chế độ "Tất cả" hiện đủ, trang chưa đủ quyền xem thì mờ + khiên. */
const ALL_ANALYSIS_PAGES = REPORT_PAGES.filter((page) => !page.dashboard && (page.group === 'new' || page.group === 'legacy'))

type MenuItem = { to: ManagePath } & ManagePageDef & { locked: boolean }

const ROLE_META: Record<ManageRole, { label: string; icon: ReactNode }> = {
  analysis: { label: 'Phân tích', icon: <ChartLineUp size={20} weight="duotone" /> },
  management: { label: 'Quản lý', icon: <UsersThree size={20} weight="duotone" /> },
}

/** Tên phòng máy cạnh đồng hồ sidebar (như MainLayout). Tách thành component để chỉ gọi /system/license SAU khi probe xong. */
function SidebarShopName() {
  const shopName = useLicenseInfo().data?.shopName || ''
  if (!shopName) return null
  return (
    <span className="app-sidebar__shop-name" title={shopName}>
      {shopName}
    </span>
  )
}

/** Ô "Vai trò" dùng lại markup/class `workspace-switcher` của MainLayout. Chỉ một vai trò khả dụng ⇒ không hiện. */
function RoleSwitcher({
  role,
  roles,
  collapsed,
  onChange,
}: {
  role: ManageRole
  roles: ManageRole[]
  collapsed: boolean
  onChange: (role: ManageRole) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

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

  if (roles.length < 2) return null
  const current = ROLE_META[role]
  return (
    <div className="workspace-switcher" ref={rootRef}>
      <span className="workspace-switcher__role-label">Vai trò</span>
      <div className="workspace-switcher__control">
        <button
          type="button"
          className="workspace-switcher__trigger"
          title={collapsed ? current.label : undefined}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="workspace-switcher__label">{current.label}</span>
          <span className="workspace-switcher__icon" aria-hidden="true">
            {current.icon}
          </span>
          <CaretDown className="workspace-switcher__caret" size={14} weight="bold" aria-hidden="true" />
        </button>
        {open ? (
          <div className="workspace-switcher__menu" role="listbox" aria-label="Không gian làm việc">
            {roles.map((item) => (
              <button
                key={item}
                type="button"
                role="option"
                aria-selected={item === role}
                className={
                  item === role ? 'workspace-switcher__option workspace-switcher__option--active' : 'workspace-switcher__option'
                }
                onClick={() => {
                  setOpen(false)
                  onChange(item)
                }}
              >
                <span className="workspace-switcher__option-label">{ROLE_META[item].label}</span>
                <span className="workspace-switcher__icon" aria-hidden="true">
                  {ROLE_META[item].icon}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Cờ "chế độ ca bật" + "kho nguyên liệu bật" chỉ để ẩn/hiện mục menu. Mỗi cờ đúng MỘT request, KHÔNG poll
 * (không dùng `useShift` vì nó refetchInterval 60 s khi chế độ ca bật). Chỉ hỏi khi `enabled` (đã qua probe + là admin).
 */
function useNavFlags(enabled: boolean) {
  const shiftQuery = useQuery({
    queryKey: ['manage-shell', 'shift-enabled'],
    queryFn: async () => (await getShiftCurrent()).enabled,
    enabled,
    staleTime: Infinity,
    retry: false,
  })
  const materialQuery = useQuery({
    queryKey: SHOP_COUNTER_QUERY_KEY,
    queryFn: getShopCounterSettings,
    enabled,
    staleTime: 60_000,
    retry: false,
    retryOnMount: false,
  })
  return {
    shiftEnabled: shiftQuery.data === true,
    // Chỉ coi là TẮT khi đúng `false` (chưa biết ⇒ vẫn hiện), giống MainLayout.
    materialEnabled: materialQuery.data ? materialQuery.data.enabled !== false : true,
  }
}

function manageMenuItems(shiftEnabled: boolean, materialEnabled: boolean): MenuItem[] {
  const items: MenuItem[] = []
  for (const page of MANAGE_PAGE_LIST) {
    const gate = gateOf('route', page.to)
    if (gate === 'hidden') continue
    if (page.devOnly && !import.meta.env.DEV) continue
    if (page.shiftOnly && !shiftEnabled) continue
    // `materialOnly` tính TRƯỚC khóa (design §6.1): cờ tắt ⇒ ẩn hẳn dù mục sẽ là ổ khóa.
    if (page.materialOnly && !materialEnabled) continue
    items.push({ ...page, locked: gate === 'locked' })
  }
  return items
}

export function ManageNav({
  role,
  roles,
  onRoleChange,
  flagsEnabled,
}: {
  role: ManageRole
  roles: ManageRole[]
  onRoleChange: (role: ManageRole) => void
  flagsEnabled: boolean
}) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const shellState = getShellState()
  const shellBuild = shellState.kind === 'manage' ? shellState.shell.build : undefined
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const collapsed = useShellNavStore((state) => state.collapsed)
  const toggleCollapsed = useShellNavStore((state) => state.toggleCollapsed)
  const mobileOpen = useShellNavStore((state) => state.mobileOpen)
  const closeMobile = useShellNavStore((state) => state.closeMobile)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const [hintPath, setHintPath] = useState<string | null>(null)

  const permittedAnalysisPages = useAnalysisPages()
  // [control-panel 2026-12-17] thu ngân cũng thấy menu Quản lý (cu: chỉ admin). Quyền từng trang do trang tự kiểm + server chặn thật.
  const { shiftEnabled, materialEnabled } = useNavFlags(flagsEnabled)
  const allMenuItems = useMemo(
    () => manageMenuItems(shiftEnabled, materialEnabled),
    [shiftEnabled, materialEnabled],
  )

  // Bộ lọc menu (dùng chung với bản web đầy đủ): "Tất cả" = hiện cả mục khóa / chưa đủ quyền (mờ, không bấm được);
  // "Thu gọn" (mặc định) = chỉ mục dùng được ngay. Mục `hidden` của manifest luôn không hiện ở cửa sổ này.
  const [menuScope, setMenuScope] = useMenuScope()
  const showAll = menuScope === 'all'
  const permittedAnalysisIds = useMemo(() => new Set(permittedAnalysisPages.map((page) => page.id)), [permittedAnalysisPages])
  const analysisPages = showAll ? ALL_ANALYSIS_PAGES : permittedAnalysisPages
  const menuItems = useMemo(
    () => (showAll ? allMenuItems : allMenuItems.filter((item) => !item.locked && (isAdmin || !isAdminOnlyRoute(item.to)))),
    [showAll, allMenuItems, isAdmin],
  )

  // Chọn mục xong thì đóng ngăn kéo (cửa sổ hẹp) và bỏ chú thích khóa.
  useEffect(() => {
    closeMobile()
    setHintPath(null)
  }, [pathname, closeMobile])

  // Tìm kiếm: chỉ mục gồm mọi mục user thấy ở CẢ HAI vai trò (+ cài đặt con); `hidden` bị loại, `locked` mang cờ khóa.
  const searchEntries = useMemo(() => {
    const sources: NavSearchSource[] = [
      ...analysisPages.map((page) => ({
        workspaceId: 'analysis',
        workspaceLabel: 'Phân tích',
        to: reportPath(page),
        label: page.title,
        groupLabel: REPORT_GROUP_LABELS[page.group],
        description: page.description,
      })),
      ...menuItems.map((item) => ({
        workspaceId: 'management',
        workspaceLabel: 'Quản lý',
        to: item.to,
        label: item.label,
        groupLabel: MANAGE_GROUP_LABELS[item.group],
        description: item.description,
      })),
    ]
    return buildNavSearchEntries(sources, role)
  }, [analysisPages, menuItems, role])
  const navSearch = useNavSearch(searchEntries)

  const iconByPath = useMemo(() => {
    const map = new Map<string, ReactNode>()
    for (const page of analysisPages) map.set(reportPath(page), REPORT_ICONS[page.id] ?? DEFAULT_REPORT_ICON)
    for (const item of menuItems) map.set(item.to, item.icon)
    return map
  }, [analysisPages, menuItems])

  const selectSearchEntry = (entry: NavSearchEntry) => {
    const basePath = entry.to.split('?')[0]
    const group = menuItems.find((item) => item.to === basePath)?.group
    if (group) {
      // Mở lại nhóm đang thu gọn để mục đích hiện ra và được tô sáng trong sidebar.
      setCollapsedGroups((prev) => {
        if (!prev.has(group)) return prev
        const next = new Set(prev)
        next.delete(group)
        return next
      })
    }
    navigate(entry.to)
    navSearch.clear()
    closeMobile()
  }

  const toggleGroup = (group: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })

  const searching = navSearch.searching && !collapsed
  const showSearch = analysisPages.length > 0 || menuItems.length > 0

  const groupHeader = (key: string, label: string, badge: string) => {
    const isGroupCollapsed = collapsedGroups.has(key)
    return (
      <button
        type="button"
        className={
          isGroupCollapsed
            ? 'workspace-nav__group-header workspace-nav__group-header--collapsed'
            : 'workspace-nav__group-header'
        }
        onClick={() => toggleGroup(key)}
        title={collapsed ? label : undefined}
        aria-expanded={!isGroupCollapsed}
      >
        <span className="workspace-nav__group-label">{label}</span>
        <span className="workspace-nav__group-badge">{badge}</span>
        <span className="workspace-nav__group-caret" aria-hidden="true">
          <CaretRight size={10} weight="bold" />
        </span>
      </button>
    )
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? 'workspace-nav__link workspace-nav__link--active' : 'workspace-nav__link'

  return (
    <>
      <aside className="app-sidebar" aria-label={role === 'analysis' ? 'Điều hướng Phân tích' : 'Điều hướng Quản lý'}>
        <div className="app-sidebar__header">
          <div className="app-sidebar__header-row">
            <SidebarClock />
            {flagsEnabled ? <SidebarShopName /> : null}
            <IconButton
              className="app-sidebar__collapse"
              label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              icon={collapsed ? <CaretRight size={20} /> : <CaretLeft size={20} />}
              onClick={toggleCollapsed}
            />
          </div>
          <RoleSwitcher role={role} roles={roles} collapsed={collapsed} onChange={onRoleChange} />
          <MenuScopeSwitch scope={menuScope} onChange={setMenuScope} />
        </div>

        {showSearch ? (
          <NavSearchBox
            search={navSearch}
            collapsed={collapsed}
            onExpand={() => {
              if (collapsed) toggleCollapsed()
            }}
            onSelect={selectSearchEntry}
          />
        ) : null}

        <nav className="workspace-nav">
          {searching ? (
            <NavSearchResults
              search={navSearch}
              getIcon={(entry) => iconByPath.get(entry.to.split('?')[0])}
              onSelect={selectSearchEntry}
            />
          ) : role === 'analysis' ? (
            analysisPages.map((page, index) => {
              const prev = index > 0 ? analysisPages[index - 1] : null
              return (
                <Fragment key={page.id}>
                  {page.group !== prev?.group
                    ? groupHeader(page.group, REPORT_GROUP_LABELS[page.group] ?? page.group, REPORT_GROUP_BADGES[page.group] ?? '')
                    : null}
                  {collapsedGroups.has(page.group) ? null : !permittedAnalysisIds.has(page.id) ? (
                    // Chỉ xảy ra ở chế độ "Tất cả": báo cáo tài khoản chưa đủ quyền xem ⇒ mờ + khiên, không điều hướng.
                    <button
                      type="button"
                      className="workspace-nav__link workspace-nav__link--locked workspace-nav__link--no-right"
                      aria-disabled="true"
                      aria-label={`${page.title} (${NO_RIGHT_HINT})`}
                      title={`${page.title} - ${NO_RIGHT_HINT}`}
                    >
                      <span className="workspace-nav__icon" aria-hidden="true">
                        {REPORT_ICONS[page.id] ?? DEFAULT_REPORT_ICON}
                      </span>
                      <span className="workspace-nav__label">{page.title}</span>
                      <span className="workspace-nav__short">{page.shortLabel}</span>
                      <NoRightBadge size={18} />
                    </button>
                  ) : (
                    <NavLink to={reportPath(page)} title={collapsed ? page.title : undefined} className={navLinkClass}>
                      <span className="workspace-nav__icon" aria-hidden="true">
                        {REPORT_ICONS[page.id] ?? DEFAULT_REPORT_ICON}
                      </span>
                      <span className="workspace-nav__label">{page.title}</span>
                      <span className="workspace-nav__short">{page.shortLabel}</span>
                    </NavLink>
                  )}
                </Fragment>
              )
            })
          ) : (
            menuItems.map((item, index) => {
              const prev = index > 0 ? menuItems[index - 1] : null
              return (
                <Fragment key={item.to}>
                  {item.group !== prev?.group
                    ? groupHeader(item.group, MANAGE_GROUP_LABELS[item.group], MANAGE_GROUP_BADGES[item.group])
                    : null}
                  {collapsedGroups.has(item.group) ? null : !isAdmin && isAdminOnlyRoute(item.to) ? (
                    <>
                      {/* user chốt 2026-12-17: trang chỉ-admin ⇒ mục bị LÀM MỜ + khiên cảnh báo, KHÔNG điều hướng (dùng lại style nút khóa). */}
                      <button
                        type="button"
                        className="workspace-nav__link workspace-nav__link--locked workspace-nav__link--no-right"
                        aria-disabled="true"
                        aria-label={`${item.label} (${NO_RIGHT_HINT})`}
                        title={`${item.label} - ${NO_RIGHT_HINT}`}
                        onClick={() => setHintPath((current) => (current === item.to ? null : item.to))}
                      >
                        <span className="workspace-nav__icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="workspace-nav__label">{item.label}</span>
                        <span className="workspace-nav__short">{item.shortLabel}</span>
                        <NoRightBadge size={18} />
                      </button>
                      {hintPath === item.to ? (
                        <p className="workspace-nav__locked-hint" role="status">
                          {NO_RIGHT_HINT}
                        </p>
                      ) : null}
                    </>
                  ) : item.locked ? (
                    <>
                      <button
                        type="button"
                        className="workspace-nav__link workspace-nav__link--locked"
                        aria-disabled="true"
                        aria-label={`${item.label} (đã khóa). ${LOCKED_HINT}`}
                        title={`${item.label} - ${LOCKED_HINT}`}
                        onClick={() => setHintPath((current) => (current === item.to ? null : item.to))}
                      >
                        <span className="workspace-nav__icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="workspace-nav__label">{item.label}</span>
                        <span className="workspace-nav__short">{item.shortLabel}</span>
                        <LockBadge />
                      </button>
                      {hintPath === item.to ? (
                        <p className="workspace-nav__locked-hint" role="status">
                          {LOCKED_HINT}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <NavLink to={item.to} title={collapsed ? item.label : undefined} className={navLinkClass}>
                      <span className="workspace-nav__icon" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span className="workspace-nav__label">{item.label}</span>
                      <span className="workspace-nav__short">{item.shortLabel}</span>
                      {/* user chốt 2026-12-16: badge đếm menu cho vai trò Quản lý. Mục khóa/ẩn không có badge (không gọi API của
                          trang đó); chỉ mount sau probe REST (`flagsEnabled`) để không bắn request trước `ready()`. */}
                      {flagsEnabled ? <NavItemBadges to={item.to} pollNavData={pathname !== '/health_monitor'} /> : null}
                    </NavLink>
                  )}
                </Fragment>
              )
            })
          )}
        </nav>

        <div className="app-sidebar__footer">
          <div
            className="app-sidebar__version"
            style={shellBuild && shellBuild.integrityOk === false ? { color: 'var(--color-danger)', fontWeight: 600 } : undefined}
            title={`Build: ${__FNET_BUILD_TIME__}${shellBuild?.id ? ` | ID: ${shellBuild.id}` : ''}`}
          >
            {shellBuild?.id ? `build:${shellBuild.id}` : `Build: ${__FNET_BUILD_TIME__}`}
          </div>
        </div>
      </aside>
      {mobileOpen ? (
        <button type="button" className="app-nav-scrim" aria-label="Đóng điều hướng" onClick={closeMobile} />
      ) : null}
    </>
  )
}
