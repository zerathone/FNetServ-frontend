// task report-shell — sidebar của chế độ `report` (user chốt 2026-11-30): DÙNG LẠI giao diện sidebar sẵn có của web
// (cùng class `app-sidebar` / `workspace-nav__*` trong App.css) nhưng chỉ liệt kê báo cáo THƯỜNG mà phiên có quyền xem;
// BỎ ô tìm chức năng, bộ chọn Vai trò, widget ca/doanh thu, badge đếm (poller). Mọi đích nằm trong allowlist `/analysis/:slug`.
// Không đụng MainLayout (tránh kéo theo ChatCenter/license/poller); bảng icon dưới đây phản chiếu REPORT_ICONS của MainLayout.

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Desktop, Users, ChartBar, CaretLeft, CaretRight, CurrencyCircleDollar, Storefront, CreditCard, Wallet,
  Clock, Coins, HandCoins, Timer, Notebook, ChartPie,
} from '@phosphor-icons/react'
import { IconButton } from '../design-system/components'
import { useLicenseInfo } from '../features/license/useLicenseInfo'
import { REPORT_PAGES, reportPath, reportViewCodes } from '../features/reports/reportCatalog'
import { SidebarClock } from '../layouts/SidebarClock'
import { useAuthStore } from '../store/auth'
import { useShellNavStore } from './shellNavStore'
import { getShellState } from './fnetShell'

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

const GROUP_LABELS: Record<string, string> = { new: 'Báo cáo V2', legacy: 'Thống kê' }
const GROUP_BADGES: Record<string, string> = { new: 'V2', legacy: 'Cũ' }

/** Tên phòng máy cạnh đồng hồ sidebar (đồng bộ MainLayout/ManageNav). Tách component để chỉ gọi /system/license SAU khi probe xong. */
function SidebarShopName() {
  const shopName = useLicenseInfo().data?.shopName || ''
  if (!shopName) return null
  return (
    <span className="app-sidebar__shop-name" title={shopName}>
      {shopName}
    </span>
  )
}

export function ReportShellNav() {
  const probeOk = useShellNavStore((state) => state.probeOk)
  const shellState = getShellState()
  const shellBuild = shellState.kind === 'report' ? shellState.shell.build : undefined
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  const collapsed = useShellNavStore((state) => state.collapsed)
  const toggleCollapsed = useShellNavStore((state) => state.toggleCollapsed)
  const mobileOpen = useShellNavStore((state) => state.mobileOpen)
  const closeMobile = useShellNavStore((state) => state.closeMobile)
  const { pathname } = useLocation()
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())

  // Chọn báo cáo xong thì đóng ngăn kéo (cửa sổ hẹp).
  useEffect(() => {
    closeMobile()
  }, [pathname, closeMobile])

  const items = useMemo(
    () =>
      REPORT_PAGES.filter((page) => !page.dashboard && (page.group === 'new' || page.group === 'legacy')).filter(
        (page) => isAdmin || reportViewCodes(page).some((code) => rights.some((right) => right.code === code)),
      ),
    [isAdmin, rights],
  )

  const toggleGroup = (group: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })

  if (items.length === 0) return null

  return (
    <>
      <aside className="app-sidebar" aria-label="Điều hướng báo cáo">
        <div className="app-sidebar__header">
          <div className="app-sidebar__header-row">
            <SidebarClock />
            {probeOk ? <SidebarShopName /> : null}
            <IconButton
              className="app-sidebar__collapse"
              label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              icon={collapsed ? <CaretRight size={20} /> : <CaretLeft size={20} />}
              onClick={toggleCollapsed}
            />
          </div>
        </div>
        <nav className="workspace-nav">
          {items.map((page, index) => {
            const prev = index > 0 ? items[index - 1] : null
            const showGroupHeader = page.group !== prev?.group
            const isGroupCollapsed = collapsedGroups.has(page.group)
            return (
              <Fragment key={page.id}>
                {showGroupHeader && (
                  <button
                    type="button"
                    className={
                      isGroupCollapsed
                        ? 'workspace-nav__group-header workspace-nav__group-header--collapsed'
                        : 'workspace-nav__group-header'
                    }
                    onClick={() => toggleGroup(page.group)}
                    title={collapsed ? GROUP_LABELS[page.group] : undefined}
                    aria-expanded={!isGroupCollapsed}
                  >
                    <span className="workspace-nav__group-label">{GROUP_LABELS[page.group] ?? page.group}</span>
                    <span className="workspace-nav__group-badge">{GROUP_BADGES[page.group] ?? ''}</span>
                    <span className="workspace-nav__group-caret" aria-hidden="true">
                      <CaretRight size={10} weight="bold" />
                    </span>
                  </button>
                )}
                {!isGroupCollapsed && (
                  <NavLink
                    to={reportPath(page)}
                    title={collapsed ? page.title : undefined}
                    className={({ isActive }) =>
                      isActive ? 'workspace-nav__link workspace-nav__link--active' : 'workspace-nav__link'
                    }
                  >
                    <span className="workspace-nav__icon" aria-hidden="true">
                      {REPORT_ICONS[page.id] ?? DEFAULT_REPORT_ICON}
                    </span>
                    <span className="workspace-nav__label">{page.title}</span>
                    <span className="workspace-nav__short">{page.shortLabel}</span>
                  </NavLink>
                )}
              </Fragment>
            )
          })}
        </nav>
        <div className="app-sidebar__footer">
          <div
            className="app-sidebar__version"
            style={
              shellBuild && shellBuild.integrityOk === false ? { color: 'var(--color-danger)', fontWeight: 600 } : undefined
            }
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
