// Dựng tài liệu xuất (Excel/PDF) từ ĐÚNG bảng "Bản đồ nhiệt theo giờ" đang xem (task heatmap-FE-B).
// Hàm thuần, không React/DOM — unit test bằng node --test. Số trong bảng là SỐ THẬT (không phải "350k") để Excel cộng được;
// các dòng phần trăm ghi dạng số theo đơn vị phần trăm (40 = 40%, làm tròn 1 chữ số thập phân), ô không tính được để trống.

import {
  METRIC_LABEL,
  aggregate,
  aggregateByHour,
  cellState,
  dayOfMonth,
  hourOrder,
  hourRangeLabel,
  shiftIndexOfHour,
  shiftRangeLabel,
  weekRowLabel,
  weekdayShort,
  type HeatmapRaw,
  type Metric,
  type ShiftConfig,
} from './hourlyHeatmapModel.ts'
import { formatExportDateTime, formatIsoDateDisplay, type ExportCell, type ReportExportDoc } from './reportExportModel.ts'

export type HeatmapExportMode = 'month' | 'week'

export type HeatmapExportInput = {
  raw: HeatmapRaw
  cfg: ShiftConfig
  metric: Metric
  mode: HeatmapExportMode
  /** Thời điểm để xác định ô giờ chưa tới (xuất ô TRỐNG thay vì số 0 thật). Mặc định = bây giờ. */
  now?: Date
  exportedBy?: string
  exportedAt?: Date
}

const METRIC_SLUG: Record<Metric, string> = {
  all: 'all',
  topup: 'topup',
  svc: 'service',
  occupancy: 'occupancy',
}

/** Tên file chỉ gồm [a-zA-Z0-9_-] (ngày đã là YYYY-MM-DD). */
export function heatmapFileBaseName(metric: Metric, from: string, to: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return `hourly-heatmap_${METRIC_SLUG[metric]}_${clean(from)}_${clean(to)}`
}

/** Tỉ lệ ⇒ số phần trăm (0.403 ⇒ 40.3); null ⇒ ô trống. */
function pctCell(frac: number | null): ExportCell {
  if (frac === null || !Number.isFinite(frac)) return ''
  return Math.round(frac * 1000) / 10
}

/** Chuỗi mô tả khung ca cho phần "bộ lọc", vd "Sáng 8h–16h, Chiều 16h–0h, Tối 0h–8h". */
export function shiftSummaryText(cfg: ShiftConfig): string {
  if (cfg.s.length === 1) return `${cfg.n[0]} (cả ngày)`
  return cfg.n.map((name, i) => `${name} ${shiftRangeLabel(cfg, i)}`).join(', ')
}

export function buildHeatmapExportDoc(input: HeatmapExportInput): ReportExportDoc {
  const { raw, cfg, metric } = input
  const mode = input.mode
  const now = input.now ?? new Date()
  const order = hourOrder(cfg)
  const agg = aggregate(raw, cfg, metric)
  const occupancy = metric === 'occupancy'
  const shiftOf = (h: number) => shiftIndexOfHour(cfg, h)

  const table =
    mode === 'month'
      ? buildMonthTable(raw, cfg, metric, order, agg, occupancy, shiftOf, now)
      : buildWeekTable(raw, cfg, metric, order, agg, occupancy, shiftOf, now)

  return {
    fileBaseName: heatmapFileBaseName(metric, raw.from, raw.to),
    title: `Bản đồ nhiệt theo giờ — ${METRIC_LABEL[metric]}`,
    dateRangeLabel: `${formatIsoDateDisplay(raw.from)} - ${formatIsoDateDisplay(raw.to)}`,
    filterSummary: [
      { label: 'Số liệu', value: METRIC_LABEL[metric] },
      { label: 'Khung ca', value: shiftSummaryText(cfg) },
      { label: 'Số máy (N)', value: String(raw.machineCount) },
      // Chỉ có dòng % khi lấp đầy, hoặc bảng tháng (có dòng % ngày của từng ca).
      ...(occupancy || mode === 'month' ? [{ label: 'Ghi chú', value: 'Các dòng % ghi theo đơn vị phần trăm (40 = 40%).' }] : []),
      ...(hasFutureBlank(raw, metric, now) ? [{ label: 'Ô trống', value: 'Giờ chưa tới (không phải số 0); các tổng tính ô trống là 0.' }] : []),
    ],
    exportedAtLabel: formatExportDateTime(input.exportedAt ?? new Date()),
    exportedBy: (input.exportedBy ?? '').trim(),
    landscape: true,
    tables: [table],
  }
}

type Agg = ReturnType<typeof aggregate>

/** Ô giờ: giờ chưa tới và giá trị 0 ⇒ để TRỐNG (khác số 0 thật của giờ đã qua); còn lại là số thật. */
/** Có ô giờ nào bị để trống (giờ chưa tới) không. */
function hasFutureBlank(raw: HeatmapRaw, metric: Metric, now: Date): boolean {
  for (let d = 0; d < raw.dates.length; d += 1) {
    for (let h = 0; h < 24; h += 1) if (cellState(raw, metric, d, h, now).noData) return true
  }
  return false
}

function hourCell(raw: HeatmapRaw, metric: Metric, d: number, h: number, now: Date): ExportCell {
  const st = cellState(raw, metric, d, h, now)
  return st.noData ? '' : st.value
}


function buildMonthTable(
  raw: HeatmapRaw,
  cfg: ShiftConfig,
  metric: Metric,
  order: number[],
  agg: Agg,
  occupancy: boolean,
  shiftOf: (h: number) => number,
  now: Date,
) {
  const headers = ['Ca', 'Giờ', ...raw.dates.map((d) => `${dayOfMonth(d)} ${weekdayShort(d)}`)]
  const numericCols = raw.dates.map((_, i) => i + 2)
  const rows: ExportCell[][] = order.map((h) => [
    cfg.n[shiftOf(h)],
    hourRangeLabel(h),
    ...raw.dates.map((_, d) => hourCell(raw, metric, d, h, now)),
  ])

  if (occupancy) {
    rows.push(['', 'Tổng số máy online', ...agg.days.map((day) => day.total)])
    rows.push(['', '% tỷ trọng lấp đầy/ngày', ...agg.days.map((day) => pctCell(day.dayPct))])
  } else {
    rows.push(['', 'Tổng ngày', ...agg.days.map((day) => day.total)])
  }
  cfg.n.forEach((name, i) => {
    rows.push([name, 'Tổng ca', ...agg.days.map((day) => day.shiftTotals[i])])
    if (occupancy) {
      rows.push([name, '% tỷ trọng ca', ...agg.days.map((day) => pctCell(day.shiftPct[i]))])
      rows.push([name, '% trong ca', ...agg.days.map((day) => pctCell(day.shiftPctInShift[i]))])
    } else {
      rows.push([name, '% ngày', ...agg.days.map((day) => pctCell(day.shiftPct[i]))])
    }
  })
  rows.push(['', 'Tài khoản tạo mới', ...agg.days.map((day) => day.newAccounts)])
  return { headers, numericCols, rows }
}

function buildWeekTable(
  raw: HeatmapRaw,
  cfg: ShiftConfig,
  metric: Metric,
  order: number[],
  agg: Agg,
  occupancy: boolean,
  shiftOf: (h: number) => number,
  now: Date,
) {
  const byHour = aggregateByHour(raw, metric)
  const headers = [
    'Ngày',
    ...order.map((h) => `${h}h ${cfg.n[shiftOf(h)]}`),
    occupancy ? 'Tổng máy-giờ' : 'Tổng ngày',
    ...(occupancy ? ['% lấp đầy ngày'] : []),
    'Tài khoản tạo mới',
  ]
  const numericCols = headers.map((_, i) => i).slice(1)
  const rows: ExportCell[][] = raw.dates.map((date, d) => [
    weekRowLabel(date),
    ...order.map((h) => hourCell(raw, metric, d, h, now)),
    agg.days[d].total,
    ...(occupancy ? [pctCell(agg.days[d].dayPct)] : []),
    agg.days[d].newAccounts,
  ])
  const newTotal = agg.days.reduce((a, day) => a + day.newAccounts, 0)
  rows.push([
    occupancy ? 'Tổng máy-giờ theo giờ' : 'Tổng theo giờ',
    ...order.map((h) => byHour.hours[h]),
    byHour.total,
    // % lấp đầy cả tuần = tổng máy-giờ / (số ngày × 24 × N) — cùng giá trị ô góc của bảng.
    ...(occupancy ? [pctCell(raw.machineCount > 0 ? byHour.total / (raw.dates.length * 24 * raw.machineCount) : null)] : []),
    newTotal,
  ])
  if (occupancy && byHour.pct) {
    const pct = byHour.pct
    rows.push(['% lấp đầy theo giờ', ...order.map((h) => pctCell(pct[h])), '', '', ''])
  }
  return { headers, numericCols, rows }
}
