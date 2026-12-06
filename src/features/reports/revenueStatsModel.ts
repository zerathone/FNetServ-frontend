// Tổng hợp số liệu cho báo cáo "Thống kê doanh thu" hằng ngày (revenue-stats, type 1 & 2).
// Tách thuần TypeScript để dùng chung cho Web UI (RevenueStatsSummary), PDF và Excel (reportExportModel).

export type ExportSummaryTone = 'danger' | 'info'

export type ExportSummaryItem = {
  label: string
  value: number
  tone: ExportSummaryTone
  bold?: boolean
  dividerBefore?: boolean
}

export type DailyCashSummary = {
  timeFee: number
  serviceFee: number
  actualRevenue: number
  machineMoney: number
}

// Thứ tự cột trong REPORT_COLUMNS[1] & [2] (ReportUtils.cpp DailyCash / DailyCashAll):
// 0: Tên đăng nhập, 1: Ngày, 2: Thời điểm, 3: Thời gian mua,
// 4: Phí giao dịch (Phí dịch vụ), 5: Phí thời gian, 6: Tiền máy trạm, 7: Nhân viên, 8: Giao dịch (ẩn)
const COL_SERVICE_FEE = 4
const COL_TIME_FEE = 5
const COL_MACHINE_MONEY = 6

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function rowValues(row: unknown): unknown[] {
  if (Array.isArray(row)) return row
  if (row && typeof row === 'object') return Object.values(row as Record<string, unknown>)
  return []
}

/** Tính 4 chỉ số tổng hợp từ danh sách dòng của DailyCash (type 1) / DailyCashAll (type 2). */
export function computeDailyCashSummary(data: unknown): DailyCashSummary {
  if (!Array.isArray(data)) {
    return { timeFee: 0, serviceFee: 0, actualRevenue: 0, machineMoney: 0 }
  }

  let timeFee = 0
  let serviceFee = 0
  let machineMoney = 0

  for (const row of data) {
    const values = rowValues(row)
    serviceFee += toFiniteNumber(values[COL_SERVICE_FEE])
    timeFee += toFiniteNumber(values[COL_TIME_FEE])
    machineMoney += toFiniteNumber(values[COL_MACHINE_MONEY])
  }

  const roundedTime = roundMoney(timeFee)
  const roundedService = roundMoney(serviceFee)
  return {
    timeFee: roundedTime,
    serviceFee: roundedService,
    actualRevenue: roundMoney(roundedTime + roundedService),
    machineMoney: roundMoney(machineMoney),
  }
}

/** Chuyển kết quả tổng hợp thành 4 dòng hiển thị chuẩn (khớp bố cục bản in cũ). */
export function buildDailyCashSummaryItems(data: unknown): ExportSummaryItem[] {
  const summary = computeDailyCashSummary(data)
  return [
    { label: 'Phí thời gian', value: summary.timeFee, tone: 'danger' },
    { label: 'Phí dịch vụ', value: summary.serviceFee, tone: 'danger' },
    { label: 'Số tiền thực thu', value: summary.actualRevenue, tone: 'danger', bold: true, dividerBefore: true },
    { label: 'Số tiền máy tính', value: summary.machineMoney, tone: 'info', bold: true },
  ]
}
