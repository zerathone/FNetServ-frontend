import type { RecipeLine } from '../../api/inventory.ts'
import type { ServiceItem, ServiceTopping } from '../../api/services.ts'

// Ước lượng "còn bao nhiêu phần" của món từ TỒN NGUYÊN LIỆU (user chốt 2026-11-25) — chỉ để HIỂN THỊ ở danh mục, KHÔNG phải
// sổ sách kho thành phẩm. Công thức bám đúng cách server kiểm kho lúc đặt đơn (`/service/staff-order`, ServiceHandlers.cpp):
//   món công thức : mỗi dòng cần `định lượng × số lượng`, KHÔNG nhân hao hụt (Q5) ⇒ số phần = min floor(tồn / định lượng);
//   topping gắn nguyên liệu: cần `toppingQty × số lượng`, toppingQty rỗng/≤ 0 tính là 1;
//   thiếu bất kỳ nguyên liệu nào ⇒ cả đơn bị từ chối, nên lấy MIN trên các dòng.
// Thuần logic (không React) để test bằng node.

/** Chuỗi decimal chuẩn của server ("12.500") → milli (phần nghìn) nguyên; không đọc được ⇒ null. */
function toMilli(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const value = Number(raw)
  return Number.isFinite(value) ? Math.round(value * 1000) : null
}

/** Số lượng gọn để hiển thị: tối đa 3 số lẻ, dấu phân cách vi-VN. */
export function formatAmount(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(value)
}

export type RecipeCapacity = { portions: number; limiter: RecipeLine }

/**
 * Số phần làm được theo công thức = min floor(tồn nguyên liệu / định lượng 1 phần). `null` = không tính được: công thức
 * rỗng/chưa biết, hoặc server cũ chưa trả `stockQty` cho dòng nào đó (thà không hiện còn hơn hiện sai).
 * Dòng định lượng ≤ 0 bị bỏ qua (không chặn được gì).
 */
export function recipeCapacity(lines: readonly RecipeLine[] | undefined): RecipeCapacity | null {
  if (!lines || lines.length === 0) return null
  let best: RecipeCapacity | null = null
  for (const line of lines) {
    const stock = toMilli(line.stockQty)
    const need = toMilli(line.qty)
    if (stock === null) return null
    if (need === null || need <= 0) continue
    const portions = Math.max(0, Math.floor(stock / need))
    if (best === null || portions < best.portions) best = { portions, limiter: line }
  }
  return best
}

export type ToppingCapacity = {
  /** `null` = không giới hạn theo kho (topping thường, không quản lý tồn) hoặc không tính được. */
  portions: number | null
  basis: 'material' | 'inventory' | 'none'
}

/** Số phần bán kèm còn lại của MỘT món bán kèm theo cặp (cha, topping). */
export function toppingCapacity(topping: ServiceTopping): ToppingCapacity {
  if (topping.zMaterialId > 0) {
    const stock = toMilli(topping.materialStock)
    if (stock === null) return { portions: null, basis: 'none' }
    const perUnit = toMilli(topping.toppingQty)
    // Parity server: toppingQty rỗng / ≤ 0 ⇒ trừ 1 nguyên liệu cho mỗi topping.
    const unit = perUnit !== null && perUnit > 0 ? perUnit : 1000
    return { portions: Math.max(0, Math.floor(stock / unit)), basis: 'material' }
  }
  if (topping.inventoryManagement === 1) return { portions: Math.max(0, topping.inventory), basis: 'inventory' }
  return { portions: null, basis: 'none' }
}

export type TagStockTone = 'normal' | 'warning' | 'danger'

export function worstTagTone(tones: readonly TagStockTone[]): TagStockTone {
  if (tones.includes('danger')) return 'danger'
  if (tones.includes('warning')) return 'warning'
  return 'normal'
}

export type RecipeTagState = {
  inactive: boolean
  tone: TagStockTone
  detail: string
}

/**
 * Trạng thái màu & tooltip của một nguyên liệu trong công thức:
 * - ngừng dùng (`materialActive === 0`) ⇒ `inactive`, giữ bình thường;
 * - hết tồn (`stockQty <= 0`) hoặc chưa đủ cho 1 phần (`qty > 0 && stockQty < qty`) ⇒ `danger`;
 * - còn tồn nhưng chạm ngưỡng cảnh báo (`minStockQty > 0 && stockQty <= minStockQty`) ⇒ `warning`;
 * - server cũ chưa trả `stockQty` ⇒ `normal` (không cảnh báo nhầm).
 */
export function recipeTagState(line: RecipeLine): RecipeTagState {
  const inactive = line.materialActive === 0
  const need = toMilli(line.qty)
  const stock = toMilli(line.stockQty)
  const minStock = toMilli(line.minStockQty)
  const waste = Number(line.wastePercent)
  const unit = line.unit ? ` ${line.unit}` : ''

  const parts = [`${line.materialName}: ${need !== null ? formatAmount(need / 1000) : line.qty}${unit}`]
  if (Number.isFinite(waste) && waste > 0) parts.push(`hao hụt ${formatAmount(waste)}%`)
  if (stock !== null) parts.push(`tồn ${formatAmount(stock / 1000)}${unit}`)

  let tone: TagStockTone = 'normal'
  if (inactive) {
    parts.push('ngừng dùng')
  } else if (stock !== null) {
    if (stock <= 0) {
      tone = 'danger'
      parts.push('hết tồn')
    } else if (need !== null && need > 0 && stock < need) {
      tone = 'danger'
      parts.push('không đủ 1 phần')
    } else if (minStock !== null && minStock > 0 && stock <= minStock) {
      tone = 'warning'
      parts.push(`sắp hết (cảnh báo ≤ ${formatAmount(minStock / 1000)}${unit})`)
    }
  }

  return { inactive, tone, detail: parts.join(' · ') }
}

export type ToppingTagState = {
  /** Món bán kèm đã ngừng bán (Active = 0). */
  inactive: boolean
  /** Còn 0 phần theo kho ⇒ hết hàng (`danger`). */
  out: boolean
  /** Còn > 0 phần nhưng chạm mức cảnh báo tồn (`warning`). */
  low: boolean
  tone: TagStockTone
  portions: number | null
  detail: string
}

export function toppingTagState(topping: ServiceTopping): ToppingTagState {
  const cap = toppingCapacity(topping)
  const inactive = topping.active === 0
  const out = cap.portions !== null && cap.portions <= 0
  let low = false
  if (!inactive && !out) {
    if (cap.basis === 'material') {
      const stock = toMilli(topping.materialStock)
      const min = toMilli(topping.materialMinStock)
      low = stock !== null && min !== null && min > 0 && stock <= min
    } else if (cap.basis === 'inventory') {
      const warn = topping.warningInventory ?? 0
      low = warn > 0 && topping.inventory <= warn
    }
  }
  const tone: TagStockTone = inactive ? 'normal' : out ? 'danger' : low ? 'warning' : 'normal'
  const parts = [topping.name]
  if (cap.basis === 'material') {
    parts.push(
      `nguyên liệu ${topping.materialName}: còn ${formatAmount((toMilli(topping.materialStock) ?? 0) / 1000)}${
        topping.materialUnit ? ` ${topping.materialUnit}` : ''
      }`,
    )
  }
  if (cap.portions !== null) parts.push(`~${formatAmount(cap.portions)} phần`)
  if (topping.price > 0) parts.push(`${new Intl.NumberFormat('vi-VN').format(topping.price)} đ`)
  if (inactive) parts.push('đã ngừng bán')
  else if (out) parts.push('hết hàng')
  else if (low) parts.push('sắp hết')
  return { inactive, out, low, tone, portions: cap.portions, detail: parts.join(' · ') }
}

export type ServiceStockView =
  /** Món quản lý tồn thành phẩm: `amount` đã là số hiệu dụng (nhỏ hơn giữa tồn thành phẩm và số theo nguyên liệu). */
  | { kind: 'managed'; amount: number; detail: string | null }
  /** Không quản lý tồn nhưng ước lượng được từ nguyên liệu. */
  | { kind: 'estimate'; amount: number; unit: string; detail: string }
  | { kind: 'none' }

/**
 * Chọn cách hiện cột "Tồn kho" cho một món (quy tắc user chốt 2026-11-25):
 * - quản lý tồn + có công thức ⇒ số NHỎ HƠN giữa tồn thành phẩm và số phần làm được theo nguyên liệu (theo Q8 iCafe trừ cả hai);
 * - không quản lý tồn + có công thức ⇒ ước lượng số phần;
 * - không quản lý tồn + món "là nguyên liệu" ⇒ tồn nguyên liệu gốc kèm đơn vị của nguyên liệu (không đổi sang "phần" vì
 *   lượng trừ phụ thuộc từng món cha);
 * - còn lại ⇒ không có gì để ước lượng.
 */
export function serviceStockView(service: ServiceItem): ServiceStockView {
  const recipe = recipeCapacity(service.recipe)
  const managed = service.inventoryManagement === 1

  if (managed) {
    if (!recipe) return { kind: 'managed', amount: service.inventory, detail: null }
    const capped = recipe.portions < service.inventory
    return {
      kind: 'managed',
      amount: Math.min(service.inventory, recipe.portions),
      detail: `Thành phẩm: ${formatAmount(service.inventory)}; theo nguyên liệu: ~${formatAmount(recipe.portions)} phần (hết trước: ${recipe.limiter.materialName}). ${
        capped ? 'Đang lấy số theo nguyên liệu.' : 'Đang lấy số thành phẩm.'
      }`,
    }
  }

  if (recipe) {
    const stock = toMilli(recipe.limiter.stockQty) ?? 0
    return {
      kind: 'estimate',
      amount: recipe.portions,
      unit: 'phần',
      detail: `Ước lượng theo nguyên liệu. Hết trước: ${recipe.limiter.materialName} (còn ${formatAmount(stock / 1000)}${
        recipe.limiter.unit ? ` ${recipe.limiter.unit}` : ''
      }).`,
    }
  }

  if (service.material) {
    const stock = toMilli(service.material.stockQty)
    if (stock !== null) {
      return {
        kind: 'estimate',
        amount: stock / 1000,
        unit: service.material.unit,
        detail: `Tồn nguyên liệu "${service.material.name}" mà món này đại diện.`,
      }
    }
  }

  return { kind: 'none' }
}

/**
 * Món có cấu hình công thức nguyên liệu (bộ lọc "Có công thức"): nhiều nguyên liệu (`recipe` có dòng) HOẶC gắn một
 * nguyên liệu (`material`, kiểu "món này là nguyên liệu"). Server cũ không trả field ⇒ false.
 */
export function hasRecipeConfig(service: ServiceItem): boolean {
  return (service.recipe?.length ?? 0) > 0 || service.material !== undefined
}

/** Món có món bán kèm (bộ lọc "Có bán kèm"). Server cũ không trả `toppings` ⇒ false. */
export function hasToppingConfig(service: ServiceItem): boolean {
  return (service.toppings?.length ?? 0) > 0
}

export type ServiceOrderStockStatus = {
  view: ServiceStockView
  soldOut: boolean
  low: boolean
  tone: TagStockTone
  /** Chuỗi ngắn gắn sau giá/đơn vị trên thẻ món (vd "còn ~6 phần" hoặc "tồn 3"), null nếu không quản lý tồn & không công thức. */
  stockText: string | null
  detail: string | null
}

/**
 * Trạng thái tồn kho tổng hợp cho màn gọi món:
 * - tính hiệu dụng cả tồn thành phẩm lẫn số phần theo công thức (`serviceStockView`);
 * - `soldOut` (`danger`): hết thành phẩm hoặc hết nguyên liệu công thức (0 phần);
 * - `low` (`warning`): chạm `warningInventory` hoặc có nguyên liệu đang dùng trong công thức ở mức cảnh báo (`warning`/`danger`).
 */
export function serviceOrderStockStatus(service: ServiceItem): ServiceOrderStockStatus {
  const view = serviceStockView(service)
  const recipeWarning = (service.recipe ?? []).some((line) => {
    const state = recipeTagState(line)
    return !state.inactive && state.tone !== 'normal'
  })

  if (view.kind === 'managed') {
    const soldOut = view.amount <= 0
    const warn = service.warningInventory ?? 0
    const low = !soldOut && ((warn > 0 && view.amount <= warn) || recipeWarning)
    const tone: TagStockTone = soldOut ? 'danger' : low ? 'warning' : 'normal'
    const stockText = view.detail
      ? `còn ${formatAmount(view.amount)}${service.unit ? ` ${service.unit}` : ' phần'}`
      : `tồn ${formatAmount(view.amount)}`
    return { view, soldOut, low, tone, stockText, detail: view.detail }
  }

  if (view.kind === 'estimate') {
    const soldOut = view.amount <= 0
    let matWarning = false
    let detail = view.detail
    if (service.material && (!service.recipe || service.recipe.length === 0)) {
      const stock = toMilli(service.material.stockQty)
      const min = toMilli(service.material.minStockQty)
      matWarning = !soldOut && stock !== null && min !== null && min > 0 && stock <= min
      if (soldOut) detail = `${view.detail} (hết tồn)`
      else if (matWarning && min !== null) {
        detail = `${view.detail} · sắp hết (cảnh báo ≤ ${formatAmount(min / 1000)}${service.material.unit ? ` ${service.material.unit}` : ''})`
      }
    }
    const low = !soldOut && (recipeWarning || matWarning)
    const tone: TagStockTone = soldOut ? 'danger' : low ? 'warning' : 'normal'
    const stockText = `còn ~${formatAmount(view.amount)}${view.unit ? ` ${view.unit}` : ''}`
    return { view, soldOut, low, tone, stockText, detail }
  }

  return { view, soldOut: false, low: false, tone: 'normal', stockText: null, detail: null }
}

export type ServiceCatalogLookup = {
  byId: Map<number, ServiceItem>
  byName: Map<string, ServiceItem>
}

export function buildServiceLookup(services: readonly ServiceItem[] | undefined): ServiceCatalogLookup {
  const byId = new Map<number, ServiceItem>()
  const byName = new Map<string, ServiceItem>()
  for (const s of services ?? []) {
    byId.set(s.id, s)
    const key = s.name.trim().toLocaleLowerCase('vi')
    if (key && !byName.has(key)) byName.set(key, s)
  }
  return { byId, byName }
}

export type OrderLineStockInfo = {
  service?: ServiceItem
  tone: TagStockTone
  badgeLabel: 'Hết' | 'Sắp hết' | null
  detail: string | null
  hasRecipe: boolean
  /**
   * Số còn lại khi đang "Sắp hết", dùng hiện icon cảnh báo ở cột số lượng; còn lại `null`.
   * - Dòng chính: chỉ món quản lý tồn, KHÔNG công thức / không gắn nguyên liệu (hiện dưới ô số lượng).
   * - Món kèm: số phần còn lại theo kho (hiện bên cạnh "× số lượng").
   */
  lowStock: { amount: number; unit: string } | null
}

/**
 * Tra cứu trạng thái tồn + công thức cho một dòng trên màn hình Đơn dịch vụ (`/orders`).
 * Ưu tiên tra theo `serviceId` (server mới), fallback theo tên (server cũ).
 */
export function orderLineStockInfo(
  line: { serviceId?: number; serviceName: string; isTopping?: boolean; parentServiceId?: number; parentServiceName?: string },
  lookup: ServiceCatalogLookup,
): OrderLineStockInfo {
  const nameKey = line.serviceName.trim().toLocaleLowerCase('vi')
  const service = (line.serviceId && line.serviceId > 0 ? lookup.byId.get(line.serviceId) : undefined) ?? lookup.byName.get(nameKey)
  const hasRecipe = (service?.recipe?.length ?? 0) > 0

  if (line.isTopping) {
    const parentKey = line.parentServiceName?.trim().toLocaleLowerCase('vi')
    const parent =
      (line.parentServiceId && line.parentServiceId > 0 ? lookup.byId.get(line.parentServiceId) : undefined) ??
      (parentKey ? lookup.byName.get(parentKey) : undefined)
    const toppingMeta = parent?.toppings?.find((t) =>
      line.serviceId && line.serviceId > 0 ? t.serviceId === line.serviceId : t.name.trim().toLocaleLowerCase('vi') === nameKey,
    )
    if (toppingMeta) {
      const state = toppingTagState(toppingMeta)
      return {
        service,
        tone: state.tone,
        badgeLabel: state.out ? 'Hết' : state.low ? 'Sắp hết' : null,
        detail: state.detail,
        hasRecipe,
        // Món kèm: cảnh báo số phần còn lại (theo kho thành phẩm hoặc nguyên liệu gắn kèm) khi chạm mức cảnh báo.
        lowStock: state.low && state.portions !== null ? { amount: state.portions, unit: '' } : null,
      }
    }
  }

  if (!service) {
    return { service: undefined, tone: 'normal', badgeLabel: null, detail: null, hasRecipe: false, lowStock: null }
  }

  const status = serviceOrderStockStatus(service)
  const plainManaged = !line.isTopping && service.inventoryManagement === 1 && !hasRecipeConfig(service)
  return {
    service,
    tone: status.tone,
    badgeLabel: status.soldOut ? 'Hết' : status.low ? 'Sắp hết' : null,
    detail: status.detail ?? (status.stockText ? `${service.name}: ${status.stockText}` : null),
    hasRecipe,
    lowStock:
      plainManaged && status.low && !status.soldOut
        ? { amount: Math.max(0, service.inventory), unit: service.unit ?? '' }
        : null,
  }
}