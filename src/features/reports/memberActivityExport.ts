// Dựng tài liệu xuất (Excel/PDF) cho trang "Phân tích hội viên" (task member-activity-FE): ĐÚNG bảng đang xem
// (đã lọc/sắp xếp như trên màn hình). Hàm thuần, không React/DOM. Điện thoại ghi dạng chuỗi (giữ số 0 đầu).

import {
  DEFAULT_MIN_GAP_DAYS,
  NEVER_LOGGED_IN_TEXT,
  formatCount,
  formatDate,
  formatTenths,
  lastLoginText,
  shareTenths,
  type ActivityRaw,
  type DormantRaw,
  type DormantRow,
  type ReturnedRow,
} from './memberActivityModel.ts'
import { formatExportDateTime, formatIsoDateDisplay, type ExportCell, type ExportFilterItem, type ReportExportDoc } from './reportExportModel.ts'

export type MemberExportKind = 'returned' | 'dormant'

/** Tên file chỉ gồm [a-zA-Z0-9_-]. */
export function memberActivityFileBaseName(kind: MemberExportKind, from: string, to: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return `member-${kind === 'returned' ? 'returned' : 'dormant'}_${clean(from)}_${clean(to)}`
}

/** Ba dòng bộ lọc chung: số hội viên 3 nhóm tại ngày cuối kỳ (có % cộng đủ 100). */
function snapshotSummary(raw: ActivityRaw): ExportFilterItem[] {
  const s = raw.snapshot
  const share = shareTenths(s)
  const part = (label: string, value: number, i: number) => `${label} ${formatCount(value)} (${formatTenths(share ? share[i] : null)})`
  return [
    { label: `Tổng hội viên tại ${formatIsoDateDisplay(raw.to)}`, value: formatCount(s.total) },
    { label: 'Phân nhóm', value: [part('Mới', s.new, 0), part('Hiện tại', s.current, 1), part('Cũ', s.old, 2)].join(', ') },
  ]
}

export type ReturnedExportInput = {
  raw: ActivityRaw
  /** Dòng đã lọc + sắp xếp đúng như trên bảng. */
  rows: ReturnedRow[]
  /** Ngưỡng "vắng từ N ngày" đang áp dụng (null = không lọc). */
  minGapDays: number | null
  exportedBy?: string
  exportedAt?: Date
}

export const RETURNED_HEADERS = [
  'Tên đăng nhập',
  'Họ tên',
  'Điện thoại',
  'Ngày tạo',
  'Đăng nhập trước đó',
  'Ngày quay lại',
  'Số ngày vắng',
  'Số lần quay lại',
]

export function buildReturnedExportDoc(input: ReturnedExportInput): ReportExportDoc {
  const { raw, rows } = input
  const body: ExportCell[][] = rows.map((r) => [
    r.userName,
    r.fullName,
    r.phone,
    formatDate(r.recordDate),
    lastLoginText(r.neverLoggedIn, r.prevLogin),
    formatDate(r.returnDate),
    r.gapDays,
    r.returnCount,
  ])
  return {
    fileBaseName: memberActivityFileBaseName('returned', raw.from, raw.to),
    title: 'Phân tích hội viên — Khách quay lại',
    dateRangeLabel: `${formatIsoDateDisplay(raw.from)} - ${formatIsoDateDisplay(raw.to)}`,
    filterSummary: [
      ...snapshotSummary(raw),
      { label: 'Số khách quay lại', value: String(rows.length) },
      // Mặc định (31 ngày) = không lọc: mọi sự kiện quay lại đều vắng > 30 ngày ⇒ không ghi dòng "Lọc" gây hiểu nhầm.
      ...(input.minGapDays !== null && input.minGapDays !== DEFAULT_MIN_GAP_DAYS ? [{ label: 'Lọc', value: `Vắng từ ${input.minGapDays} ngày` }] : []),
      { label: 'Ghi chú', value: `"${NEVER_LOGGED_IN_TEXT}": số ngày vắng tính từ ngày tạo tài khoản.` },
    ],
    exportedAtLabel: formatExportDateTime(input.exportedAt ?? new Date()),
    exportedBy: (input.exportedBy ?? '').trim(),
    landscape: true,
    tables: [{ headers: RETURNED_HEADERS, numericCols: [6, 7], rows: body }],
  }
}

export type DormantExportInput = {
  raw: ActivityRaw
  dormant: DormantRaw
  rows: DormantRow[]
  showBalance: boolean
  exportedBy?: string
  exportedAt?: Date
}

export function dormantHeaders(showBalance: boolean): string[] {
  return ['Tên đăng nhập', 'Họ tên', 'Điện thoại', 'Ngày tạo', 'Đăng nhập gần nhất', 'Số ngày vắng', ...(showBalance ? ['Số dư'] : [])]
}

export function buildDormantExportDoc(input: DormantExportInput): ReportExportDoc {
  const { raw, dormant, rows, showBalance } = input
  const body: ExportCell[][] = rows.map((r) => [
    r.userName,
    r.fullName,
    r.phone,
    formatDate(r.recordDate),
    lastLoginText(r.neverLoggedIn, r.lastLogin),
    r.daysAway,
    ...(showBalance ? [r.remainMoney] : []),
  ])
  return {
    fileBaseName: memberActivityFileBaseName('dormant', raw.from, dormant.asOf),
    title: 'Phân tích hội viên — Cũ chưa quay lại',
    dateRangeLabel: `Tính tại ngày ${formatIsoDateDisplay(dormant.asOf)}`,
    filterSummary: [
      ...snapshotSummary(raw),
      { label: 'Số hội viên cũ', value: String(rows.length) },
      { label: 'Ghi chú', value: `"${NEVER_LOGGED_IN_TEXT}": số ngày vắng tính từ ngày tạo tài khoản.` },
    ],
    exportedAtLabel: formatExportDateTime(input.exportedAt ?? new Date()),
    exportedBy: (input.exportedBy ?? '').trim(),
    landscape: true,
    tables: [{ headers: dormantHeaders(showBalance), numericCols: showBalance ? [5, 6] : [5], rows: body }],
  }
}
