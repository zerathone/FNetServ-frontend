// task report-shell — menu trái thu gọn được của chế độ `report` (user chốt 2026-11-30: cửa sổ D1 phải tự đổi báo cáo được).
// Chỉ liệt kê báo cáo THƯỜNG (dashboard tạm tắt, hợp đồng mục 9.4) mà phiên hiện tại có quyền xem; mọi đích đều nằm
// trong allowlist `/analysis/:slug`. Không poller, không localStorage (hợp đồng mục 9.7): trạng thái thu gọn chỉ sống trong phiên cửa sổ.

import { useMemo, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { CaretLeft, List } from '@phosphor-icons/react'
import { REPORT_PAGES, reportPath, type ReportGroup } from '../features/reports/reportCatalog'
import { useAuthStore } from '../store/auth'

const GROUP_LABELS: Partial<Record<ReportGroup, string>> = {
  new: 'Phân tích',
  legacy: 'Báo cáo',
}

/** Cửa sổ hẹp (như cửa sổ D1 mặc định) thì bắt đầu ở dạng thu gọn. */
const NARROW_WINDOW_PX = 760

export function ReportShellNav() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < NARROW_WINDOW_PX)

  const groups = useMemo(() => {
    const allowed = (right: number | undefined) =>
      right === undefined || isAdmin || rights.some((item) => item.code === right)
    return (['new', 'legacy'] as const)
      .map((key) => ({
        key,
        label: GROUP_LABELS[key] ?? '',
        pages: REPORT_PAGES.filter((page) => !page.dashboard && page.group === key && allowed(page.viewRight)),
      }))
      .filter((group) => group.pages.length > 0)
  }, [isAdmin, rights])

  if (groups.length === 0) return null

  return (
    <nav className={`report-shell__nav${collapsed ? ' is-collapsed' : ''}`} aria-label="Danh sách báo cáo">
      <button
        type="button"
        className="report-shell__nav-toggle"
        onClick={() => setCollapsed((value) => !value)}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Mở rộng danh sách báo cáo' : 'Thu gọn danh sách báo cáo'}
        title={collapsed ? 'Mở rộng' : 'Thu gọn'}
      >
        {collapsed ? <List size={20} weight="bold" aria-hidden="true" /> : <CaretLeft size={20} weight="bold" aria-hidden="true" />}
        {collapsed ? null : <span className="report-shell__nav-toggle-label">Báo cáo</span>}
      </button>
      {groups.map((group) => (
        <div key={group.key} className="report-shell__nav-group">
          {collapsed ? null : <p className="report-shell__nav-heading">{group.label}</p>}
          <ul className="report-shell__nav-list">
            {group.pages.map((page) => (
              <li key={page.id}>
                <NavLink
                  to={reportPath(page)}
                  className={({ isActive }) => `report-shell__nav-link${isActive ? ' is-active' : ''}`}
                  title={page.title}
                  aria-label={page.title}
                >
                  <span className="report-shell__nav-chip" aria-hidden="true">{page.shortLabel}</span>
                  {collapsed ? null : <span className="report-shell__nav-text">{page.title}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}
