// Logic thuần của dải "Top món" ở hai thanh thống kê trang /orders: gom các dòng đơn theo món, xếp theo SỐ LƯỢNG.
// Không gọi mạng — dữ liệu là các danh sách dòng đơn trang đã tải sẵn.
import type { PendingOrder } from '../../api/orders'
import { paidAmountOf, parseCreatedAt } from './orderQueueModel.ts'

export type TopService = {
  key: string
  name: string
  unit: string
  quantity: number
  amount: number
}

/** Số món hiện tối đa trên mỗi thanh. */
export const TOP_SERVICE_LIMIT = 5

/** Món chỉ vào danh sách khi tổng số lượng đạt mức này trở lên (món mới gọi 1 phần chưa phải "top"). */
export const TOP_SERVICE_MIN_QUANTITY = 2

/**
 * Gom dòng đơn theo món (`serviceId`, server cũ chưa trả thì theo tên), cộng số lượng + tiền, xếp số lượng giảm dần
 * (bằng nhau ⇒ tiền giảm dần ⇒ tên). Topping bán kèm cũng là dòng đơn nên được tính như món thường.
 * Món có tổng số lượng < `minQuantity` bị loại ⇒ có thể trả mảng rỗng.
 */
export function topServicesByQuantity(
  lines: readonly PendingOrder[],
  limit = TOP_SERVICE_LIMIT,
  minQuantity = TOP_SERVICE_MIN_QUANTITY,
): TopService[] {
  const byKey = new Map<string, TopService>()
  for (const line of lines) {
    const name = line.serviceName?.trim()
    if (!name) continue
    const key = line.serviceId ? `id:${line.serviceId}` : `name:${name.toLocaleLowerCase('vi')}`
    const quantity = Number.isFinite(line.quantity) ? line.quantity : 0
    const amount = paidAmountOf(line) || 0
    const current = byKey.get(key)
    if (current) {
      current.quantity += quantity
      current.amount += amount
    } else {
      byKey.set(key, { key, name, unit: line.unit ?? '', quantity, amount })
    }
  }
  return [...byKey.values()]
    .filter((item) => item.quantity > 0 && item.quantity >= minQuantity)
    .sort(
      (a, b) =>
        b.quantity - a.quantity || b.amount - a.amount || a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' }),
    )
    .slice(0, limit)
}

/**
 * Các dòng ĐÃ THU thuộc khung thống kê của ô Doanh thu: có ca ⇒ chỉ dòng thu từ lúc mở ca (`shiftStart` "YYYY-MM-DD HH:MM:SS"),
 * không ca ⇒ giữ nguyên danh sách (24 giờ). Không tính cấn trừ khi ô Doanh thu cũng đang không tính. Dòng thiếu giờ thu hoặc
 * `shiftStart` không đọc được ⇒ KHÔNG loại (không đoán).
 */
export function completedLinesInWindow(
  lines: readonly PendingOrder[],
  opts: { shiftStart?: string; deductInRevenue: boolean },
): PendingOrder[] {
  const startMs = opts.shiftStart ? new Date(opts.shiftStart.replace(' ', 'T')).getTime() : Number.NaN
  return lines.filter((line) => {
    if (!opts.deductInRevenue && line.paymentMethod === 'deduct') return false
    if (Number.isNaN(startMs)) return true
    const paidAtMs = parseCreatedAt(line.paidDate, line.paidTime)
    return paidAtMs === 0 || paidAtMs >= startMs
  })
}
