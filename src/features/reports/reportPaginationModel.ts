// Phân trang phía client cho tất cả bảng dữ liệu trong báo cáo (mặc định 50 dòng/trang).
// Tách thuần TypeScript để unit test bằng node --test.

export const DEFAULT_REPORT_PAGE_SIZE = 50
export const REPORT_PAGE_SIZE_OPTIONS = [50, 100, 200] as const

/** Tổng số trang; `pageSize <= 0` nghĩa là hiển thị tất cả trên 1 trang. */
export function computeReportPageCount(totalRows: number, pageSize: number): number {
  if (pageSize <= 0 || totalRows <= 0) return 1
  return Math.max(1, Math.ceil(totalRows / pageSize))
}

/** Kẹp chỉ số trang (0-based) vào khoảng hợp lệ `[0, totalPages - 1]`. */
export function clampReportPage(page: number, totalRows: number, pageSize: number): number {
  const totalPages = computeReportPageCount(totalRows, pageSize)
  const normalized = Number.isFinite(page) ? Math.trunc(page) : 0
  return Math.min(Math.max(0, normalized), totalPages - 1)
}

/** Cắt danh sách dòng theo trang hiện tại; `pageSize <= 0` trả về toàn bộ danh sách. */
export function sliceReportRows<T>(rows: readonly T[], page: number, pageSize: number): readonly T[] {
  if (pageSize <= 0) return rows
  const safePage = clampReportPage(page, rows.length, pageSize)
  const start = safePage * pageSize
  return rows.slice(start, start + pageSize)
}
