import { formatQty } from './inventoryModel'
import type { MaterialUsage } from './materialUsageModel'

// Tối đa bao nhiêu tag hiện thẳng trên dòng; phần còn lại gộp vào tag "+N" (rê chuột xem đủ).
const MAX_TAGS = 4

const usageLabel = (u: MaterialUsage) => `${formatQty(u.qty)}${u.unit ? ` ${u.unit}` : ''} · ${u.serviceName}`

/**
 * Các món đang dùng nguyên liệu, mỗi món một tag `<số lượng> <đơn vị> · <tên món>` (lượng theo công thức, cho 1 phần món).
 * Món ngừng bán gạch ngang. KHÔNG gọi mạng — dữ liệu do `MaterialsTab` đảo từ danh sách món kèm công thức.
 * `usages` rỗng ⇒ hiện "—" (chưa món nào dùng).
 */
export function MaterialUsageTags({ usages }: { usages: readonly MaterialUsage[] }) {
  if (usages.length === 0) return <span className="inv-muted">—</span>
  const shown = usages.slice(0, MAX_TAGS)
  const hidden = usages.slice(MAX_TAGS)
  return (
    <div className="inv-usage" role="group" aria-label="Món đang dùng nguyên liệu">
      {shown.map((u) => (
        <span
          key={u.serviceId}
          className={['service-recipe__tag', 'inv-usage__tag', u.inactive ? 'is-inactive' : ''].filter(Boolean).join(' ')}
          title={u.inactive ? `${usageLabel(u)} (ngừng bán)` : usageLabel(u)}
        >
          <span className="service-recipe__tag-label">{usageLabel(u)}</span>
        </span>
      ))}
      {hidden.length > 0 ? (
        <span
          className="service-recipe__tag service-recipe__tag--more"
          title={hidden.map((u) => (u.inactive ? `${usageLabel(u)} (ngừng bán)` : usageLabel(u))).join('\n')}
        >
          +{hidden.length}
        </span>
      ) : null}
    </div>
  )
}
