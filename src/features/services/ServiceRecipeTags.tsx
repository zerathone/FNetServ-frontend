import { CookingPot, Package, Plus, Warning } from '@phosphor-icons/react'
import type { ServiceItem } from '../../api/services'
import { formatAmount, recipeTagState, toppingTagState, worstTagTone, type TagStockTone } from './serviceStockEstimate'

// Tối đa bao nhiêu tag hiện thẳng trên dòng; phần còn lại gộp vào tag "+N" (rê chuột xem đủ).
const MAX_TAGS = 3
// Tối đa bao nhiêu tag bán kèm hiện thẳng trên dòng; phần còn lại gộp vào "+N".
const MAX_TOPPING_TAGS = 4

function formatQty(raw: string) {
  const value = Number(raw)
  return Number.isFinite(value) ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(value) : raw
}

function toneClass(tone: TagStockTone): string {
  if (tone === 'danger') return 'is-danger'
  if (tone === 'warning') return 'is-warning'
  return ''
}

/**
 * Công thức thu gọn của món: icon nồi + mỗi nguyên liệu một tag `<số lượng> x <tên nguyên liệu>`, dồn phải.
 * Nguyên liệu hết tồn / không đủ 1 phần tô `danger`, chạm mức cảnh báo tô `warning`, ngừng dùng gạch ngang.
 *
 * Dữ liệu đến cùng danh sách (`GET /services?include=recipe`, server gộp 1 câu SQL) — component này KHÔNG gọi mạng.
 * `service.recipe` rỗng/`undefined` (món chưa có công thức, dòng hệ thống, server cũ chưa trả field) ⇒ không hiện gì.
 */
export function ServiceRecipeTags({ service }: { service: ServiceItem }) {
  const lines = service.recipe ?? []
  if (lines.length === 0) return null
  const shown = lines.slice(0, MAX_TAGS)
  const hidden = lines.slice(MAX_TAGS)
  const hiddenStates = hidden.map(recipeTagState)
  const moreTone = worstTagTone(hiddenStates.map((s) => s.tone))

  return (
    <div className="service-recipe" role="group" aria-label="Công thức">
      {shown.map((line) => {
        const state = recipeTagState(line)
        const remaining =
          !state.inactive && state.tone === 'warning' && line.stockQty !== undefined
            ? formatQty(line.stockQty)
            : null
        // Còn hàng bình thường (không hết, không cảnh báo): icon gói hàng + số lượng còn ở mép phải tag.
        const inStock =
          !state.inactive && state.tone === 'normal' && line.stockQty !== undefined ? formatQty(line.stockQty) : null
        const classes = ['service-recipe__tag', state.inactive ? 'is-inactive' : toneClass(state.tone)]
          .filter(Boolean)
          .join(' ')
        return (
          <span className={classes} key={line.materialId} title={state.detail}>
            <span className="service-recipe__tag-label">
              {formatQty(line.qty)} x {line.materialName}
            </span>
            {remaining !== null ? (
              <>
                <Warning className="service-recipe__sep" size={12} weight="fill" aria-hidden="true" />
                <span className="service-recipe__tag-stock">{remaining}</span>
              </>
            ) : null}
            {inStock !== null ? (
              <>
                <Package className="service-recipe__pkg" size={12} weight="bold" aria-hidden="true" />
                <span className="service-recipe__tag-stock service-recipe__tag-stock--ok">{inStock}</span>
              </>
            ) : null}
          </span>
        )
      })}
      {hidden.length > 0 ? (
        <span
          className={['service-recipe__tag', 'service-recipe__tag--more', toneClass(moreTone)].filter(Boolean).join(' ')}
          title={hiddenStates.map((s) => s.detail).join('\n')}
        >
          +{hidden.length}
        </span>
      ) : null}
      {/* Icon ở cuối dòng (mép phải), sau các tag — user chốt 2026-11-25. */}
      <CookingPot className="service-recipe__icon" size={14} weight="bold" aria-hidden="true" />
    </div>
  )
}

/**
 * Món bán kèm của món (user chốt 2026-11-25): mỗi món một tag `<tên>` + icon dấu cộng (`Plus`) cuối dòng, dồn phải; hết hàng theo kho
 * (nguyên liệu gắn kèm hoặc tồn thành phẩm) ⇒ tag `danger`, chạm ngưỡng cảnh báo ⇒ `warning`, ngừng bán ⇒ gạch ngang. Rê chuột xem tồn / giá.
 * KHÔNG gọi mạng: dữ liệu đến cùng danh sách (`?include=topping`). `toppings` rỗng/`undefined` ⇒ không hiện gì.
 */
export function ServiceToppingTags({ service }: { service: ServiceItem }) {
  const toppings = service.toppings ?? []
  if (toppings.length === 0) return null
  const shown = toppings.slice(0, MAX_TOPPING_TAGS)
  const hidden = toppings.slice(MAX_TOPPING_TAGS)
  const hiddenStates = hidden.map(toppingTagState)
  const moreTone = worstTagTone(hiddenStates.map((s) => s.tone))

  return (
    <div className="service-topping" role="group" aria-label="Món bán kèm">
      {shown.map((topping) => {
        const state = toppingTagState(topping)
        const classes = ['service-recipe__tag', 'service-topping__tag', state.inactive ? 'is-inactive' : toneClass(state.tone)]
          .filter(Boolean)
          .join(' ')
        // Như tag công thức: chạm mức cảnh báo ⇒ icon cảnh báo + số phần còn; còn hàng bình thường ⇒ icon gói hàng + số phần còn.
        const remaining = !state.inactive && state.low && state.portions !== null ? formatAmount(state.portions) : null
        const inStock =
          !state.inactive && state.tone === 'normal' && state.portions !== null ? formatAmount(state.portions) : null
        return (
          <span className={classes} key={topping.serviceId} title={state.detail}>
            <span className="service-recipe__tag-label">{topping.name}</span>
            {remaining !== null ? (
              <>
                <Warning className="service-recipe__sep" size={12} weight="fill" aria-hidden="true" />
                <span className="service-recipe__tag-stock">{remaining}</span>
              </>
            ) : null}
            {inStock !== null ? (
              <>
                <Package className="service-recipe__pkg" size={12} weight="bold" aria-hidden="true" />
                <span className="service-recipe__tag-stock service-recipe__tag-stock--ok">{inStock}</span>
              </>
            ) : null}
          </span>
        )
      })}
      {hidden.length > 0 ? (
        <span
          className={['service-recipe__tag', 'service-recipe__tag--more', toneClass(moreTone)].filter(Boolean).join(' ')}
          title={hiddenStates.map((s) => s.detail).join('\n')}
        >
          +{hidden.length}
        </span>
      ) : null}
      <Plus className="service-topping__icon" size={14} weight="bold" aria-hidden="true" />
    </div>
  )
}
