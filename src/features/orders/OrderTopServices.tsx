import { CaretDoubleUp, TrendUp } from '@phosphor-icons/react'
import type { TopService } from './orderTopModel'

const formatInt = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(n)
const formatMoney = (n: number) => `${new Intl.NumberFormat('vi-VN').format(n)} đ`

/**
 * Dải "Top món" nằm bên phải một thanh thống kê: nhãn + mỗi món một tag `<tên> <số lượng>` (đã xếp số lượng giảm dần ở model).
 * Chỉ hiển thị, KHÔNG gọi mạng; rê chuột vào tag xem số lượng kèm đơn vị và số tiền.
 */
export function OrderTopServices({
  label,
  items,
  tone,
}: {
  label: string
  items: readonly TopService[]
  tone: 'paid' | 'pending'
}) {
  // Phần phụ: chưa món nào đủ ngưỡng (xem TOP_SERVICE_MIN_QUANTITY) ⇒ ẩn hẳn, không chiếm chỗ thanh thống kê.
  if (items.length === 0) return null
  return (
    <div className={`order-top order-top--${tone}`} role="group" aria-label={label}>
      {/* Chỉ icon (không chữ): tên đầy đủ nằm ở tooltip + aria-label. */}
      <span className="order-top__label" title={label} role="img" aria-label={label}>
        {tone === 'paid' ? (
          <TrendUp size={20} weight="bold" aria-hidden="true" />
        ) : (
          <CaretDoubleUp size={20} weight="bold" aria-hidden="true" />
        )}
      </span>
      <div className="order-top__list">
        {items.map((item) => (
          <span
            key={item.key}
            className="order-top__tag"
            title={`${item.name}: ${formatInt(item.quantity)}${item.unit ? ` ${item.unit}` : ''} · ${formatMoney(item.amount)}`}
          >
            <span className="order-top__name">{item.name}</span>
            <strong className="order-top__qty">{formatInt(item.quantity)}</strong>
          </span>
        ))}
      </div>
    </div>
  )
}
