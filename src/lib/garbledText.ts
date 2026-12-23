/**
 * Dữ liệu giải mã sai (khóa/độ dài không khớp) cho ra chuỗi chứa ký tự thay thế U+FFFD
 * ("�"), ký tự điều khiển hoặc surrogate lẻ. Chuỗi như vậy không đọc được và dễ bị hiểu
 * nhầm là dữ liệu thật, nên hiển thị trống để người dùng nhận ra dòng đó có dữ liệu sai.
 */
// eslint-disable-next-line no-control-regex
const GARBLED_PATTERN = /[�\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

export function isGarbledText(value: unknown): boolean {
  return typeof value === 'string' && GARBLED_PATTERN.test(value)
}

/** Chuỗi lỗi giải mã -> '' ; giá trị khác giữ nguyên. */
export function blankIfGarbled<T>(value: T): T | '' {
  return isGarbledText(value) ? '' : value
}

/** Làm trống mọi trường chuỗi lỗi giải mã của một bản ghi phẳng (không đệ quy). */
export function blankGarbledFields<T extends object>(row: T): T {
  const next = { ...row } as Record<string, unknown>
  let changed = false
  for (const [key, value] of Object.entries(row)) {
    if (isGarbledText(value)) {
      next[key] = ''
      changed = true
    }
  }
  return changed ? (next as T) : row
}
