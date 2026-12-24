// API client trang "Bản đồ nhiệt theo giờ" (task heatmap-FE-A).
//  - fetchHourlyHeatmap: /rptv2 type 44 (from_date/to_date, tối đa 31 ngày) — dạng `data` (object hay chuỗi JSON) do
//    parseHeatmapRaw xử lý cả hai; rỗng ⇒ lỗi (server trả data rỗng khi tham số sai/lỗi DB; tháng không có số liệu thì server trả ma trận 0); dữ liệu phải khớp khoảng đã hỏi.
//  - getReportShifts: GET /settings/report-shifts; lỗi/không hợp lệ/quá hạn ⇒ khung ca mặc định (trang vẫn dùng được khi BE chưa có route).
// Mock (xem trước UI khi BE chưa xong): chỉ `npm run dev` VÀ VITE_HEATMAP_MOCK=1 trong `.env.development.local`.
// Bản build luôn tắt (import.meta.env.DEV = false ⇒ nhánh mock bị loại bỏ) — dữ liệu giả không lọt lên production.

import { apiGet, apiPut } from './client'
import { fetchDynamicReport } from './dynamic-reports'
import {
  DEFAULT_SHIFTS,
  HEATMAP_MAX_DAYS,
  checkHeatmapRange,
  inclusiveDaySpan,
  isValidYmd,
  parseHeatmapRaw,
  validateShiftConfig,
  type HeatmapRaw,
  type ShiftConfig,
} from '../features/reports/hourlyHeatmapModel'

export const HEATMAP_REPORT_TYPE = 44
/** Chờ tối đa bấy lâu cho khung ca rồi rơi về mặc định (trang không treo khi route chậm/không có). */
const SHIFTS_TIMEOUT_MS = 4000

const USE_MOCK = import.meta.env.DEV && (import.meta.env.VITE_HEATMAP_MOCK as string | undefined) === '1'

export async function fetchHourlyHeatmap(from: string, to: string): Promise<HeatmapRaw> {
  if (!isValidYmd(from) || !isValidYmd(to)) throw new Error('Khoảng ngày không hợp lệ.')
  const span = inclusiveDaySpan(from, to)
  if (!(span >= 1)) throw new Error('Khoảng ngày không hợp lệ.')
  if (span > HEATMAP_MAX_DAYS) throw new Error(`Bản đồ nhiệt chỉ xem tối đa ${HEATMAP_MAX_DAYS} ngày mỗi lần.`)
  let data: unknown
  if (USE_MOCK) {
    const { createMockHeatmap } = await import('./hourlyHeatmapMock')
    data = createMockHeatmap(from, to)
  } else {
    // Không truyền from_time/to_time: type 44 lấy trọn các ngày. staffid=0 bị server bỏ qua.
    data = await fetchDynamicReport({ type: HEATMAP_REPORT_TYPE, from_date: from, to_date: to, staffid: 0 })
  }
  const raw = parseHeatmapRaw(data)
  checkHeatmapRange(raw, from, to)
  return raw
}

export type ReportShifts = ShiftConfig & {
  /** Server đang dùng khung mặc định (chưa có dòng cấu hình) — không cần nhắc người dùng. */
  isDefault: boolean
  /** Lỗi gọi server (mạng/route chưa có) nên đang dùng mặc định — UI hiện ghi chú nhỏ và KHÔNG cache như thành công. */
  failed: boolean
}

const FALLBACK: ReportShifts = { s: DEFAULT_SHIFTS.s, n: DEFAULT_SHIFTS.n, isDefault: true, failed: false }

async function loadReportShifts(): Promise<ReportShifts> {
  const data = await apiGet<unknown>('/settings/report-shifts')
  const o = (data ?? {}) as { s?: unknown; n?: unknown; isDefault?: unknown }
  if (validateShiftConfig(o) !== null) return { ...FALLBACK, failed: true }
  return {
    s: o.s as number[],
    n: (o.n as string[]).map((name) => name.trim()),
    isDefault: o.isDefault === true,
    failed: false,
  }
}

/** Khoá React Query của khung ca: dùng chung giữa trang và hộp "Thiết lập ca" (setQueryData sau khi lưu ⇒ bảng tính lại không gọi /rptv2). */
export const REPORT_SHIFTS_QUERY_KEY = ['report-shifts'] as const

/**
 * FE-B: `PUT /settings/report-shifts` (chỉ admin; HANDOFF B2 mục 4.3). Body `{ s, n }` THAY THẾ toàn bộ khung ca (tên đã trim).
 * Server trả đúng định dạng GET (đọc lại sau ghi) ⇒ dùng làm kết quả; nếu phản hồi không đọc được thì dùng chính bản vừa gửi
 * (ghi đã thành công — không ném lỗi). Lỗi (ApiError/mạng) ném nguyên để UI ánh xạ bằng `describeShiftSaveError`.
 */
export async function updateReportShifts(cfg: ShiftConfig): Promise<ReportShifts> {
  const body = { s: cfg.s, n: cfg.n.map((name) => name.trim()) }
  if (USE_MOCK) return { ...body, isDefault: false, failed: false }
  const data = await apiPut<unknown, { s: number[]; n: string[] }>('/settings/report-shifts', body)
  const o = (data ?? {}) as { s?: unknown; n?: unknown; isDefault?: unknown }
  if (validateShiftConfig(o) !== null) return { ...body, isDefault: false, failed: false }
  return {
    s: o.s as number[],
    n: (o.n as string[]).map((name) => name.trim()),
    isDefault: o.isDefault === true,
    failed: false,
  }
}

export async function getReportShifts(): Promise<ReportShifts> {
  if (USE_MOCK) return FALLBACK
  let timer: number | undefined
  try {
    return await Promise.race([
      loadReportShifts(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('timeout')), SHIFTS_TIMEOUT_MS)
      }),
    ])
  } catch {
    return { ...FALLBACK, failed: true }
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}
