// Chuẩn hoá dữ liệu báo cáo /analysis/* thành cấu trúc bảng dùng chung cho xuất Excel (.xlsx) và in PDF.
// Tách thuần TypeScript (không phụ thuộc React/DOM) để unit test trực tiếp bằng node --test.
// Quy ước hiện tại (user chốt 2026-12-01): chỉ xuất tiêu đề/bộ lọc + bảng số liệu, KHÔNG xuất biểu đồ,
// tạm thời KHÔNG xuất các khối thẻ thống kê.

import type { ReportPageDef } from './reportCatalog.ts'
import { HIDDEN_COLUMN_INDEXES, NUMERIC_COLUMN_INDEXES, REPORT_COLUMNS, ROW_LABELED_REPORTS, V41_PIVOT_COLUMNS } from './reportColumns.ts'
import { buildDailyCashSummaryItems, type ExportSummaryItem } from './revenueStatsModel.ts'

export type { ExportSummaryItem, ExportSummaryTone } from './revenueStatsModel.ts'

export type ExportCell = string | number

export type ExportFilterItem = {
  label: string
  value: string
}

export type ExportTable = {
  title?: string
  headers: string[]
  /** Chỉ mục cột (0-based trong `headers`) là cột số -> Excel ghi kiểu number, PDF canh phải. */
  numericCols: number[]
  rows: ExportCell[][]
}

export type ReportExportDoc = {
  /** Tên file gợi ý (không kèm đuôi), vd: `income-summary_2026-12-01_2026-12-01`. */
  fileBaseName: string
  title: string
  dateRangeLabel: string
  filterSummary: ExportFilterItem[]
  exportedAtLabel: string
  exportedBy: string
  /** Bảng rộng (>= 7 cột) tự ưu tiên khổ ngang A4 Landscape khi xuất PDF. */
  landscape: boolean
  /** Khối thống kê tóm tắt góc trên bên phải khi xuất PDF/Excel (vd: revenue-stats hằng ngày). */
  summaryItems?: ExportSummaryItem[]
  tables: ExportTable[]
}

export type BuildReportExportInput = {
  def: Pick<ReportPageDef, 'id' | 'slug' | 'title' | 'dashboard'>
  type: number
  timeDisplay?: number
  fromDate: string
  toDate: string
  fromTime?: string
  toTime?: string
  filterSummary: ExportFilterItem[]
  exportedBy?: string
  exportedAt?: Date
  data: unknown
}

type DataRow = unknown[] | Record<string, unknown>

const PURE_NUMBER = /^-?\d+(\.\d+)?$/
const LANDSCAPE_COLUMN_THRESHOLD = 7
const VN_NUMBER = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

function cellText(value: unknown): string {
  return String(value ?? '')
}

function rowValues(row: DataRow): unknown[] {
  return Array.isArray(row) ? row : Object.values(row)
}

function toNumberOrText(value: unknown): ExportCell {
  if (typeof value === 'number') return Number.isFinite(value) ? value : cellText(value)
  const trimmed = cellText(value).trim()
  if (PURE_NUMBER.test(trimmed)) {
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : cellText(value)
  }
  return cellText(value)
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const parsed = Number(cellText(value).trim())
  return Number.isFinite(parsed) ? parsed : 0
}

function sumRowNumber(row: DataRow): number {
  const total = rowValues(row)
    .slice(1)
    .reduce<number>((acc, v) => {
      const n = Number(v)
      return acc + (Number.isFinite(n) ? n : 0)
    }, 0)
  return Math.round(total * 100) / 100
}

export function formatIsoDateDisplay(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate
}

export function formatExportDateTime(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const yyyy = date.getFullYear()
  const hh = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`
}

export function formatExportCellDisplay(cell: ExportCell, isNumericCol: boolean): string {
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? VN_NUMBER.format(cell) : ''
  }
  if (isNumericCol) {
    const trimmed = cell.trim()
    if (PURE_NUMBER.test(trimmed)) return VN_NUMBER.format(Number(trimmed))
  }
  return cell
}

function formatDurationMinutes(value: unknown): string {
  const m = Number(value) || 0
  if (m === 0) return '0 phút'
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h === 0) return `${r} phút`
  if (r === 0) return `${h} giờ`
  return `${h}g ${r}p`
}

function buildStandardTables(type: number, timeDisplay: number, data: unknown): ExportTable[] {
  const isV41Pivot = type === 41 && (timeDisplay === 1 || timeDisplay === 2)
  const fixedColumns = isV41Pivot ? [...V41_PIVOT_COLUMNS[timeDisplay], 'Tổng'] : REPORT_COLUMNS[type]
  const hiddenIndexes = isV41Pivot ? undefined : HIDDEN_COLUMN_INDEXES[type]
  const numericIndexes =
    isV41Pivot && fixedColumns
      ? Array.from({ length: Math.max(0, fixedColumns.length - 2) }, (_, i) => i + 1)
      : NUMERIC_COLUMN_INDEXES[type]
  const rowLabels = ROW_LABELED_REPORTS[type]

  if (rowLabels && fixedColumns) {
    const dataArray = Array.isArray(data) ? (data as DataRow[]) : []
    const dataColumns = fixedColumns.slice(1)
    const numericCols = dataColumns.map((_, idx) => idx + 1)
    const rows: ExportCell[][] = rowLabels.map((label, rowIdx) => {
      const row = dataArray[rowIdx]
      const values = row ? rowValues(row) : []
      return [label, ...dataColumns.map((_, colIdx) => toNumberOrText(values[colIdx]))]
    })
    return [{ headers: fixedColumns, numericCols, rows }]
  }

  if (fixedColumns) {
    const dataArray = Array.isArray(data) ? (data as DataRow[]) : []
    const visibleIdx = fixedColumns.map((_, i) => i).filter((i) => !hiddenIndexes?.includes(i))
    const headers = visibleIdx.map((i) => fixedColumns[i])
    const numericSet = new Set(numericIndexes ?? [])
    const numericCols: number[] = []
    visibleIdx.forEach((origIdx, visIdx) => {
      if (numericSet.has(origIdx) || (isV41Pivot && visIdx === headers.length - 1)) {
        numericCols.push(visIdx)
      }
    })
    const numericVisSet = new Set(numericCols)

    const rows: ExportCell[][] = dataArray.map((row) =>
      headers.map((_, visIdx) => {
        if (isV41Pivot && visIdx === headers.length - 1) return sumRowNumber(row)
        const raw = rowValues(row)[visibleIdx[visIdx]]
        return numericVisSet.has(visIdx) ? toNumberOrText(raw) : cellText(raw)
      }),
    )
    return [{ headers, numericCols, rows }]
  }

  if (Array.isArray(data)) {
    if (data.length === 0) return []
    const first = data[0] as DataRow
    const headers = Array.isArray(first)
      ? first.map((_, i) => `Cột ${i + 1}`)
      : Object.keys((first ?? {}) as Record<string, unknown>)
    const rows: ExportCell[][] = (data as DataRow[]).map((row) =>
      Array.isArray(row)
        ? row.map(cellText)
        : headers.map((h) => cellText((row as Record<string, unknown>)[h])),
    )
    return [{ headers, numericCols: [], rows }]
  }

  return []
}

function asObj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function buildDashboardTables(slug: string, data: unknown): ExportTable[] {
  // Dashboard 34, 35, 36, 38, 40 hiện chỉ gồm các thẻ thống kê (không có bảng số liệu).
  if (slug === 'customers-detail') {
    const d = asObj(data)
    const groups: [string, string][] = [
      ['1', 'Hội viên'],
      ['2', 'Combo'],
      ['0', 'Khách vãng lai'],
    ]
    return groups.map(([key, title]) => {
      const arr = Array.isArray(d[key]) ? (d[key] as Record<string, unknown>[]) : []
      return {
        title,
        headers: ['Gói giá', 'Phiên', 'Thời gian', 'TK sử dụng', 'TK mới'],
        numericCols: [1, 3, 4],
        rows: arr.map((r) => [
          cellText(r.name),
          toFiniteNumber(r.session),
          formatDurationMinutes(r.time),
          toFiniteNumber(r.recharge),
          toFiniteNumber(r.new),
        ]),
      }
    })
  }

  if (slug === 'machine-usage-detail') {
    const arr = Array.isArray(data) ? (data as Record<string, unknown>[]) : []
    return [
      {
        headers: ['Nhóm máy', 'Phiên', 'Thời gian', 'Số máy dùng'],
        numericCols: [1, 3],
        rows: arr.map((r) => [
          cellText(r.machine_group ?? '(chưa phân nhóm)'),
          toFiniteNumber(r.session),
          formatDurationMinutes(r.time_use),
          toFiniteNumber(r.pc_use),
        ]),
      },
    ]
  }

  return []
}

function sanitizeFileBase(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'bao-cao'
}

export function splitExportPathParts(fullPath: string): { fileName: string; dirName: string } {
  const normalized = fullPath.trim()
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  if (idx < 0) return { fileName: normalized, dirName: '' }
  return {
    fileName: normalized.slice(idx + 1) || normalized,
    dirName: normalized.slice(0, idx),
  }
}

export function buildReportExportDoc(input: BuildReportExportInput): ReportExportDoc {
  const tables = input.def.dashboard
    ? buildDashboardTables(input.def.slug, input.data)
    : buildStandardTables(input.type, input.timeDisplay ?? 0, input.data)

  const maxCols = tables.reduce((max, table) => Math.max(max, table.headers.length), 0)
  const fromDisplay = formatIsoDateDisplay(input.fromDate)
  const toDisplay = formatIsoDateDisplay(input.toDate)
  const hasTime = Boolean(input.fromTime || input.toTime)
  const dateRangeLabel = hasTime
    ? `${fromDisplay} ${input.fromTime ?? '00:00'} - ${toDisplay} ${input.toTime ?? '23:59'}`
    : fromDisplay === toDisplay
      ? fromDisplay
      : `${fromDisplay} - ${toDisplay}`

  const summaryItems =
    !input.def.dashboard && (input.type === 1 || input.type === 2)
      ? buildDailyCashSummaryItems(input.data)
      : undefined

  return {
    fileBaseName: `${sanitizeFileBase(input.def.slug)}_${sanitizeFileBase(input.fromDate)}_${sanitizeFileBase(input.toDate)}`,
    title: input.def.title,
    dateRangeLabel,
    filterSummary: input.filterSummary,
    exportedAtLabel: formatExportDateTime(input.exportedAt ?? new Date()),
    exportedBy: (input.exportedBy ?? '').trim(),
    landscape: maxCols >= LANDSCAPE_COLUMN_THRESHOLD,
    summaryItems,
    tables,
  }
}
