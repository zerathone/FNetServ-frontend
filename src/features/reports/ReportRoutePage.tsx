import { Navigate, useParams } from 'react-router-dom'
import { ReportPage } from './ReportPage'
import { HourlyHeatmapPage } from './HourlyHeatmapPage'
import { MemberActivityPage } from './MemberActivityPage'
import { findReportPage } from './reportCatalog'

/** Route `/analysis/:slug` (báo cáo thường) và `/analysis/dashboard/:slug` (dashboard, nằm trong AdminRoute). */
export function ReportRoutePage({ dashboard = false }: { dashboard?: boolean }) {
  const { slug } = useParams()
  const def = findReportPage(slug, dashboard)
  if (!def) return <Navigate to="/workstations" replace />
  // Bản đồ nhiệt theo giờ có điều khiển riêng (tháng/loại số liệu), không dùng thanh lọc generic của ReportPage.
  if (def.id === 'hourly-heatmap') return <HourlyHeatmapPage key={def.id} def={def} />
  // Phân tích hội viên (type 45/46) cũng là trang render riêng (thẻ KPI + biểu đồ + hai tab bảng).
  if (def.id === 'member-activity') return <MemberActivityPage key={def.id} def={def} />
  // key: đổi trang báo cáo = state control/kết quả mới hoàn toàn (không rò tham số giữa các trang).
  return <ReportPage key={def.id} def={def} />
}
