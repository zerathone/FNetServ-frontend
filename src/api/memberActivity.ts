// API client trang "Phân tích hội viên" (task member-activity-FE).
//  - fetchMemberActivity: /rptv2 type 45 (from_date/to_date, tối đa 31 ngày; server cắt `to` về hôm nay).
//  - fetchMemberDormant: /rptv2 type 46 (danh sách Cũ chưa quay lại tại ngày `to`; gọi khi mở tab, có thể nhiều dòng).
// Dạng `data` (object hay chuỗi JSON) do parse* của model xử lý cả hai; rỗng ⇒ lỗi (server trả status "1" + data rỗng
// khi tham số sai/lỗi DB). Dữ liệu có họ tên + số điện thoại: KHÔNG log nội dung ra console.

import { fetchDynamicReport } from './dynamic-reports'
import {
  MEMBER_ACTIVITY_MAX_DAYS,
  MEMBER_ACTIVITY_TYPE,
  MEMBER_DORMANT_TYPE,
  checkActivityRange,
  checkDormantRange,
  parseActivityRaw,
  parseDormantRaw,
  type ActivityRaw,
  type DormantRaw,
} from '../features/reports/memberActivityModel'
import { inclusiveDaySpan, isValidYmd } from '../features/reports/hourlyHeatmapModel'

function assertRange(from: string, to: string) {
  if (!isValidYmd(from) || !isValidYmd(to)) throw new Error('Khoảng ngày không hợp lệ.')
  const span = inclusiveDaySpan(from, to)
  if (!(span >= 1)) throw new Error('Khoảng ngày không hợp lệ.')
  if (span > MEMBER_ACTIVITY_MAX_DAYS) throw new Error(`Chỉ xem tối đa ${MEMBER_ACTIVITY_MAX_DAYS} ngày mỗi lần.`)
}

export async function fetchMemberActivity(from: string, to: string): Promise<ActivityRaw> {
  assertRange(from, to)
  // staffid bị server bỏ qua (báo cáo theo toàn bộ hội viên).
  const data = await fetchDynamicReport({ type: MEMBER_ACTIVITY_TYPE, from_date: from, to_date: to, staffid: 0 })
  const raw = parseActivityRaw(data)
  checkActivityRange(raw, from, to)
  return raw
}

export async function fetchMemberDormant(from: string, to: string): Promise<DormantRaw> {
  assertRange(from, to)
  const data = await fetchDynamicReport({ type: MEMBER_DORMANT_TYPE, from_date: from, to_date: to, staffid: 0 })
  const raw = parseDormantRaw(data)
  checkDormantRange(raw, to)
  return raw
}
