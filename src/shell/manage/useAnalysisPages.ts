// task manage-shell — báo cáo THƯỜNG (không dashboard) mà phiên có quyền xem; cùng bộ lọc với ReportShellNav của mode report.
// Tách khỏi ManageNav.tsx để file component chỉ export component (fast refresh).

import { useMemo } from 'react'
import { REPORT_PAGES, reportViewCodes } from '../../features/reports/reportCatalog'
import { useAuthStore } from '../../store/auth'

export function useAnalysisPages() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  return useMemo(
    () =>
      REPORT_PAGES.filter((page) => !page.dashboard && (page.group === 'new' || page.group === 'legacy')).filter(
        (page) => isAdmin || reportViewCodes(page).some((code) => rights.some((right) => right.code === code)),
      ),
    [isAdmin, rights],
  )
}
