// task staff-service-order (FE-1) — logic thuần của màn "Gọi món hộ" trên /orders. Tách khỏi component
// để test được bằng `node --test` (tests/staff-order-model.test.ts). KHÔNG import `api/client` (kéo
// theo store/localStorage) — phân loại lỗi dùng duck-typing.
import type { acceptServiceOrder, StaffOrderPayload, StaffOrderResponse } from '../../api/orders.ts'
import type { PayRequestPayload } from '../../api/payment.ts'
import type { ServiceItem, ServiceTopping } from '../../api/services.ts'
import type { WorkstationRuntime } from '../../api/workstations.ts'
import { recipeCapacity, toppingCapacity } from '../services/serviceStockEstimate.ts'
import { GUEST_HOST_NAME } from './counterGuest.ts'
import { QTY_MAX, QTY_MIN, clampQuantity } from './orderQueueModel.ts'
import { USER_GROUP, formatVnd, payGates, type ActionGate, type MachineInfo } from './orderPayModel.ts'

type AcceptPayload = Parameters<typeof acceptServiceOrder>[0]

export { GUEST_HOST_NAME, GUEST_USER_NAME, isCounterGuest } from './counterGuest.ts'

/** Giới hạn của `/service/staff-order`. */
export const CART_MAX_LINES = 50
export const UNGROUPED_LABEL = 'Chưa phân nhóm'

// ---------------------------------------------------------------------------------------------
// Đối tượng được gọi hộ
// ---------------------------------------------------------------------------------------------

export type StaffOrderTarget =
  | { kind: 'member'; userId: number; hostName: string; userName: string }
  | { kind: 'guest' }

export type MachineTarget = {
  hostName: string
  userId: number
  userName: string
  userGroupType: number
  status: number
  /** Nhãn loại tài khoản — "Hội viên", "Khách vãng lai (ngồi máy)"... */
  kindLabel: string
}

export function userGroupLabel(userGroupType: number) {
  switch (userGroupType) {
    case USER_GROUP.member:
      return 'Hội viên'
    case USER_GROUP.anonym:
      return 'Khách vãng lai (ngồi máy)'
    case USER_GROUP.staff:
      return 'Nhân viên'
    case USER_GROUP.combo:
      return 'Thẻ combo'
    case USER_GROUP.admin:
      return 'Quản trị'
    default:
      return 'Tài khoản khác'
  }
}

/** Bỏ dấu + hạ chữ thường — thu ngân gõ "tra da" vẫn ra "Trà đá". */
export function foldText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('đ', 'd')
    .replaceAll('Đ', 'd')
    .toLocaleLowerCase('vi')
    .trim()
}

type RuntimeMachine = Pick<WorkstationRuntime, 'hostName' | 'userId' | 'userName' | 'userGroupType' | 'status'>

/**
 * Máy đang có tài khoản đăng nhập (`userId > 0`) — gồm cả khách vãng lai đang ngồi máy (CType=0) nên
 * KHÔNG gọi chung là "hội viên". Sắp theo tên máy kiểu số tự nhiên (PC2 trước PC10).
 */
export type MachineSearchField = 'customer' | 'host'

/** `field` = trường tìm (parity thanh tìm của /logs/system: "Tài khoản" | "Tên máy"); bỏ trống = tìm cả hai. */
export function listMachineTargets(
  machines: readonly RuntimeMachine[] | undefined,
  search = '',
  field?: MachineSearchField,
): MachineTarget[] {
  const needle = foldText(search)
  return (machines ?? [])
    .filter((machine) => machine.userId > 0)
    .map((machine) => ({
      hostName: machine.hostName,
      userId: machine.userId,
      userName: machine.userName ?? '',
      userGroupType: machine.userGroupType,
      status: machine.status,
      kindLabel: userGroupLabel(machine.userGroupType),
    }))
    .filter((machine) => {
      if (!needle) return true
      const haystack =
        field === 'host' ? machine.hostName : field === 'customer' ? machine.userName : `${machine.hostName} ${machine.userName}`
      return foldText(haystack).includes(needle)
    })
    .sort((left, right) => left.hostName.localeCompare(right.hostName, 'vi', { numeric: true }))
}

export function targetOfMachine(machine: MachineTarget): StaffOrderTarget {
  return { kind: 'member', userId: machine.userId, hostName: machine.hostName, userName: machine.userName }
}

export function sameTarget(left: StaffOrderTarget | null, right: StaffOrderTarget | null) {
  if (!left || !right) return left === right
  if (left.kind === 'guest' || right.kind === 'guest') return left.kind === right.kind
  return left.userId === right.userId && left.hostName === right.hostName
}

export function describeTarget(target: StaffOrderTarget) {
  return target.kind === 'guest'
    ? 'Khách vãng lai tại quầy'
    : `${target.hostName} · ${target.userName || 'Tài khoản đang đăng nhập'}`
}

// ---------------------------------------------------------------------------------------------
// Danh mục dịch vụ
// ---------------------------------------------------------------------------------------------

export type CatalogGroup = { key: string; name: string; services: ServiceItem[] }

/**
 * Món hiện ở menu gọi món — theo `list-product` của iCafe: món `Active=1`, thuộc nhóm `Active=1` và nhóm
 * thường (`TypeID=0`; nhóm topping `TypeID=2` không phải món bán lẻ). Server cũ chưa trả
 * `active`/`groupActive`/`groupTypeId` (`undefined`) ⇒ coi như đạt, để không làm trống menu.
 */
export function isSellable(service: ServiceItem) {
  if (service.active === 0) return false
  if (service.groupActive === 0) return false
  if (service.groupTypeId !== undefined && service.groupTypeId !== 0) return false
  return true
}

/**
 * Nhóm danh mục: chỉ món đang bán; thiếu tên nhóm (`groupId=0`, hoặc trỏ tới nhóm không tồn tại — DB
 * không có FK) gộp vào "Chưa phân nhóm" xếp CUỐI. Tìm kiếm bỏ dấu, khớp tên món.
 */
export function buildCatalog(services: readonly ServiceItem[] | undefined, search = ''): CatalogGroup[] {
  const needle = foldText(search)
  const byKey = new Map<string, CatalogGroup>()
  for (const service of services ?? []) {
    if (!isSellable(service)) continue
    if (needle && !foldText(service.name).includes(needle)) continue
    const groupName = (service.groupName ?? '').trim()
    const key = groupName ? `g:${service.groupId ?? 0}:${groupName}` : 'none'
    let group = byKey.get(key)
    if (!group) {
      group = { key, name: groupName || UNGROUPED_LABEL, services: [] }
      byKey.set(key, group)
    }
    group.services.push(service)
  }
  const groups = [...byKey.values()]
  for (const group of groups) {
    group.services.sort((left, right) => left.name.localeCompare(right.name, 'vi', { numeric: true }))
  }
  return groups.sort((left, right) => {
    if (left.key === 'none') return 1
    if (right.key === 'none') return -1
    return left.name.localeCompare(right.name, 'vi', { numeric: true })
  })
}

// ---------------------------------------------------------------------------------------------
// Giỏ
// ---------------------------------------------------------------------------------------------

export type CartToppingLine = {
  serviceId: number
  quantity: number
  name?: string
  price?: number
}

export type CartLine = {
  /** Khóa duy nhất của dòng trong giỏ (khi có topping để 1 món với 2 tổ hợp topping nằm thành 2 dòng). */
  lineKey?: string
  serviceId: number
  quantity: number
  toppings?: CartToppingLine[]
}

function normalizeToppings(toppings: readonly CartToppingLine[] | undefined): CartToppingLine[] {
  if (!toppings || toppings.length === 0) return []
  const byId = new Map<number, CartToppingLine>()
  for (const t of toppings) {
    if (t.quantity <= 0) continue
    const qty = clampQuantity(t.quantity)
    const prev = byId.get(t.serviceId)
    if (prev) {
      byId.set(t.serviceId, { ...prev, quantity: clampQuantity(prev.quantity + qty) })
    } else {
      byId.set(t.serviceId, {
        serviceId: t.serviceId,
        quantity: qty,
        ...(t.name !== undefined ? { name: t.name } : {}),
        ...(t.price !== undefined ? { price: t.price } : {}),
      })
    }
  }
  return [...byId.values()].sort((a, b) => a.serviceId - b.serviceId)
}

export function cartLineKey(line: Pick<CartLine, 'lineKey' | 'serviceId' | 'toppings'>): string {
  if (line.lineKey) return line.lineKey
  const tops = normalizeToppings(line.toppings)
  if (tops.length === 0) return String(line.serviceId)
  return `${line.serviceId}|${tops.map((t) => `${t.serviceId}:${t.quantity}`).join(',')}`
}

/** Số lượng tối đa của 1 món: 99, hoặc min giữa tồn thành phẩm và số phần theo công thức. Server vẫn là nguồn sự thật. */
export function stockLimit(service: Pick<ServiceItem, 'inventory' | 'inventoryManagement' | 'recipe'>) {
  let limit = service.inventoryManagement === 1 ? Math.max(0, Math.min(QTY_MAX, Math.trunc(service.inventory))) : QTY_MAX
  const cap = recipeCapacity(service.recipe)
  if (cap !== null) limit = Math.min(limit, Math.max(0, Math.min(QTY_MAX, cap.portions)))
  return limit
}

/** Số lượng tối đa của 1 món bán kèm (theo kho + maxQty cấu hình). Hết hàng / ngừng bán ⇒ 0. */
export function toppingLimit(topping: ServiceTopping, maxQty?: number): number {
  if (topping.active === 0) return 0
  if (topping.zMaterialId > 0 && topping.materialActive === 0) return 0
  const cap = toppingCapacity(topping)
  let limit = cap.portions !== null ? Math.max(0, Math.min(QTY_MAX, cap.portions)) : QTY_MAX
  if (maxQty !== undefined && maxQty > 0) limit = Math.min(limit, maxQty)
  return limit
}

export function setCartQuantity(
  cart: readonly CartLine[],
  service: ServiceItem,
  quantity: number,
  lineKey?: string,
  toppings?: readonly CartToppingLine[],
): CartLine[] {
  const normalized = normalizeToppings(toppings)
  const targetKey = lineKey ?? cartLineKey({ serviceId: service.id, toppings: normalized })
  const limit = stockLimit(service)
  const exists = cart.some((line) => cartLineKey(line) === targetKey)
  if (!exists && (limit < QTY_MIN || cart.length >= CART_MAX_LINES)) return [...cart]
  const next = Math.min(limit, clampQuantity(quantity))
  if (next < QTY_MIN) return cart.filter((line) => cartLineKey(line) !== targetKey)
  if (!exists) {
    if (normalized.length === 0) return [...cart, { serviceId: service.id, quantity: next }]
    return [...cart, { lineKey: targetKey, serviceId: service.id, quantity: next, toppings: normalized }]
  }
  return cart.map((line) => (cartLineKey(line) === targetKey ? { ...line, quantity: next } : line))
}

export function addToCart(
  cart: readonly CartLine[],
  service: ServiceItem,
  delta = 1,
  toppings?: readonly CartToppingLine[],
): CartLine[] {
  const normalized = normalizeToppings(toppings)
  const key = cartLineKey({ serviceId: service.id, toppings: normalized })
  const current = cart.find((line) => cartLineKey(line) === key)?.quantity ?? 0
  return setCartQuantity(cart, service, current + delta, key, normalized)
}

export function removeFromCart(cart: readonly CartLine[], serviceId: number, lineKey?: string): CartLine[] {
  if (lineKey !== undefined) return cart.filter((line) => cartLineKey(line) !== lineKey)
  return cart.filter((line) => line.serviceId !== serviceId)
}

function toppingPriceOf(
  topping: CartToppingLine,
  parentService: ServiceItem | undefined,
  byId: Map<number, ServiceItem>,
): number {
  if (topping.price !== undefined) return topping.price
  const fromParent = parentService?.toppings?.find((t) => t.serviceId === topping.serviceId)?.price
  if (fromParent !== undefined) return fromParent
  return byId.get(topping.serviceId)?.price ?? 0
}

/** Tổng tạm tính để HIỂN THỊ (món chính + topping kèm theo) — số tiền thật lấy từ response của server. */
export function cartTotal(cart: readonly CartLine[], services: readonly ServiceItem[] | undefined) {
  const byId = new Map((services ?? []).map((service) => [service.id, service]))
  return cart.reduce((sum, line) => {
    const parent = byId.get(line.serviceId)
    const mainAmount = line.quantity * (parent?.price ?? 0)
    const toppingAmount = (line.toppings ?? []).reduce(
      (acc, t) => acc + t.quantity * toppingPriceOf(t, parent, byId),
      0,
    )
    return sum + mainAmount + toppingAmount
  }, 0)
}

export type CartIssue = { serviceId: number; reason: 'unavailable' | 'stock'; name: string; limit: number }

function parseMilli(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const value = Number(raw)
  return Number.isFinite(value) ? Math.round(value * 1000) : null
}

/** Tồn kho/món ngừng bán đổi sau khi đã bỏ vào giỏ (danh mục tải lại) — chặn gửi, báo thu ngân. */
export function cartIssues(cart: readonly CartLine[], services: readonly ServiceItem[] | undefined): CartIssue[] {
  const byId = new Map((services ?? []).map((service) => [service.id, service]))
  const issues: CartIssue[] = []
  const seenIssue = new Set<string>()
  const pushIssue = (issue: CartIssue) => {
    const k = `${issue.serviceId}:${issue.reason}`
    if (seenIssue.has(k)) return
    seenIssue.add(k)
    issues.push(issue)
  }

  // Cộng dồn theo serviceId (cả món chính và topping thành phẩm) + nhu cầu nguyên liệu toàn giỏ (parity server Q6).
  const svcTotals = new Map<number, number>()
  const materialNeed = new Map<number, { name: string; unit: string; stockMilli: number; needMilli: number }>()

  for (const line of cart) {
    const service = byId.get(line.serviceId)
    if (!service || !isSellable(service)) {
      pushIssue({ serviceId: line.serviceId, reason: 'unavailable', name: service?.name ?? `#${line.serviceId}`, limit: 0 })
      continue
    }

    svcTotals.set(service.id, (svcTotals.get(service.id) ?? 0) + line.quantity)
    if (line.quantity > stockLimit(service)) {
      pushIssue({ serviceId: service.id, reason: 'stock', name: service.name, limit: stockLimit(service) })
    }

    for (const rl of service.recipe ?? []) {
      const stock = parseMilli(rl.stockQty)
      const need = parseMilli(rl.qty)
      if (stock === null || need === null || need <= 0) continue
      const entry = materialNeed.get(rl.materialId) ?? {
        name: rl.materialName,
        unit: rl.unit,
        stockMilli: stock,
        needMilli: 0,
      }
      entry.needMilli += need * line.quantity
      materialNeed.set(rl.materialId, entry)
    }

    for (const t of line.toppings ?? []) {
      const topMeta = service.toppings?.find((x) => x.serviceId === t.serviceId)
      const topSvc = byId.get(t.serviceId)
      if ((topMeta && topMeta.active === 0) || (topSvc && topSvc.active === 0)) {
        pushIssue({
          serviceId: t.serviceId,
          reason: 'unavailable',
          name: t.name ?? topMeta?.name ?? topSvc?.name ?? `#${t.serviceId}`,
          limit: 0,
        })
        continue
      }
      if (topMeta && topMeta.inventoryManagement === 1) {
        svcTotals.set(t.serviceId, (svcTotals.get(t.serviceId) ?? 0) + t.quantity)
      } else if (topSvc && topSvc.inventoryManagement === 1) {
        svcTotals.set(t.serviceId, (svcTotals.get(t.serviceId) ?? 0) + t.quantity)
      }
      if (topMeta && topMeta.zMaterialId > 0) {
        const stock = parseMilli(topMeta.materialStock)
        const perUnit = parseMilli(topMeta.toppingQty)
        const unit = perUnit !== null && perUnit > 0 ? perUnit : 1000
        if (stock !== null) {
          const entry = materialNeed.get(topMeta.zMaterialId) ?? {
            name: topMeta.materialName || t.name || topMeta.name,
            unit: topMeta.materialUnit,
            stockMilli: stock,
            needMilli: 0,
          }
          entry.needMilli += unit * t.quantity
          materialNeed.set(topMeta.zMaterialId, entry)
        }
      }
    }
  }

  for (const [serviceId, totalQty] of svcTotals) {
    const svc = byId.get(serviceId)
    if (svc && svc.inventoryManagement === 1) {
      const limit = stockLimit(svc)
      if (totalQty > limit) pushIssue({ serviceId, reason: 'stock', name: svc.name, limit })
      continue
    }
    // Topping có inventoryManagement=1 nằm trong nhóm topping (bị lọc khỏi menu chính nhưng nằm trong `service.toppings`).
    for (const line of cart) {
      const topMeta = byId.get(line.serviceId)?.toppings?.find((x) => x.serviceId === serviceId)
      if (topMeta && topMeta.inventoryManagement === 1) {
        const limit = Math.max(0, Math.trunc(topMeta.inventory))
        if (totalQty > limit) pushIssue({ serviceId, reason: 'stock', name: topMeta.name, limit })
        break
      }
    }
  }

  for (const [materialId, m] of materialNeed) {
    if (m.needMilli > m.stockMilli) {
      pushIssue({
        serviceId: -materialId,
        reason: 'stock',
        name: `Nguyên liệu ${m.name}`,
        limit: 0,
      })
    }
  }

  return issues
}

// ---------------------------------------------------------------------------------------------
// Bước 1 — tạo dòng Accept=0
// ---------------------------------------------------------------------------------------------

function sortedItems(cart: readonly CartLine[]): StaffOrderPayload['items'] {
  const mapped = cart.map((line) => {
    const tops = normalizeToppings(line.toppings).map((t) => ({ serviceId: t.serviceId, quantity: t.quantity }))
    return tops.length > 0
      ? { serviceId: line.serviceId, quantity: line.quantity, toppings: tops }
      : { serviceId: line.serviceId, quantity: line.quantity }
  })
  return mapped.sort((left, right) => {
    if (left.serviceId !== right.serviceId) return left.serviceId - right.serviceId
    const lt = (left.toppings ?? []).map((t) => `${t.serviceId}:${t.quantity}`).join(',')
    const rt = (right.toppings ?? []).map((t) => `${t.serviceId}:${t.quantity}`).join(',')
    return lt.localeCompare(rt)
  })
}

/** Đổi khách / đổi món / đổi số lượng ⇒ ý định mới ⇒ idem mới. (Server cũng đối chiếu `idem_mismatch`.) */
export function staffOrderFingerprint(target: StaffOrderTarget, cart: readonly CartLine[]) {
  return {
    target:
      target.kind === 'guest'
        ? { kind: 'guest' }
        : { kind: 'member', userId: target.userId, hostName: target.hostName },
    items: sortedItems(cart),
  }
}

export function staffOrderPayload(target: StaffOrderTarget, cart: readonly CartLine[], idem: string): StaffOrderPayload {
  return target.kind === 'guest'
    ? { userId: 0, anonymous: true, hostName: GUEST_HOST_NAME, idem, items: sortedItems(cart) }
    : { userId: target.userId, anonymous: false, hostName: target.hostName, idem, items: sortedItems(cart) }
}

// ---------------------------------------------------------------------------------------------
// Bước 2 — duyệt / thu tiền các dòng vừa tạo
// ---------------------------------------------------------------------------------------------

/** `tab` = "Chấp nhận" (`/service/accept`, chỉ hội viên); `cash`/`deduct` đi `/service/payrequest`. */
export type SettleMethod = 'tab' | 'cash' | 'deduct'

export const SETTLE_LABEL: Record<SettleMethod, string> = {
  tab: 'Chấp nhận',
  cash: 'Thu tiền mặt',
  deduct: 'Cấn trừ',
}

/** Thông báo thành công ngắn: "Đã thu tiền #123 22.000 đ" | "Đã chấp nhận #123 …" | "Đã cấn trừ #123 …". */
export function describeSettled(method: SettleMethod, paymentId: number | undefined, amount: number) {
  const verb = method === 'tab' ? 'Đã chấp nhận' : method === 'deduct' ? 'Đã cấn trừ' : 'Đã thu tiền'
  const id = paymentId ? ` #${paymentId}` : ''
  return `${verb}${id} ${formatVnd(amount)}`
}

export function availableMethods(target: StaffOrderTarget): SettleMethod[] {
  return target.kind === 'guest' ? ['cash'] : ['tab', 'cash', 'deduct']
}

/**
 * Bật/tắt từng cách xử lý. Hội viên: dùng luật `payGates` (parity Qt) với `servicePaid=0` vì dòng luôn
 * tag 0 ⇒ không có khoá "khách đã chọn tại máy". Chưa có dữ liệu máy ⇒ fail-open, server vẫn kiểm.
 */
export function methodGates(
  target: StaffOrderTarget,
  machine: MachineInfo | null | undefined,
  hasDeductRight: boolean,
): Record<SettleMethod, ActionGate> {
  if (target.kind === 'guest') {
    const reason = 'Khách vãng lai tại quầy chỉ thu tiền mặt.'
    return { tab: { enabled: false, reason }, cash: { enabled: true }, deduct: { enabled: false, reason } }
  }
  const gates = payGates({ servicePaid: 0, userId: target.userId, hostName: target.hostName }, machine, hasDeductRight)
  return { tab: gates.accept, cash: gates.cash, deduct: gates.deduct }
}

/** Fingerprint bước 2 = các `detailId` đã sắp xếp + cách thu ⇒ đổi cách thu (vd cấn trừ lỗi → tiền mặt) là idem mới. */
export function settleFingerprint(detailIds: readonly number[], method: SettleMethod) {
  return { detailIds: [...detailIds].sort((left, right) => left - right), method }
}

export type CreatedFlatLine = {
  detailId: number
  serviceId: number
  quantity: number
  amount: number
  isTopping: boolean
}

/** Trải phẳng món chính + topping con từ response của `/service/staff-order` để duyệt/thu/hủy/in đủ mọi dòng. */
export function flattenCreatedLines(created: StaffOrderResponse): CreatedFlatLine[] {
  const out: CreatedFlatLine[] = []
  for (const line of created.items) {
    out.push({
      detailId: line.detailId,
      serviceId: line.serviceId,
      quantity: line.quantity,
      amount: line.amount,
      isTopping: false,
    })
    for (const t of line.toppings ?? []) {
      out.push({
        detailId: t.detailId,
        serviceId: t.serviceId,
        quantity: t.quantity,
        amount: t.amount,
        isTopping: true,
      })
    }
  }
  return out
}

export function settleItems(created: StaffOrderResponse) {
  return flattenCreatedLines(created).map((line) => ({
    detailId: line.detailId,
    quantity: line.quantity,
    amount: line.amount,
  }))
}

export function acceptPayload(created: StaffOrderResponse, staffId: number, idem: string): AcceptPayload {
  return {
    staffId: String(staffId),
    userId: created.userId,
    hostName: created.hostName,
    idem,
    items: settleItems(created).map((line) => ({ ...line, alreadyPaid: false })),
    fullCore: true,
  }
}

/** Vãng lai ⇒ `guest` (PY_GUESS_SERVICE) với `hostName` server trả (`KHACH_TAI_QUAY`). */
export function payRequestPayloadOf(
  created: StaffOrderResponse,
  method: 'cash' | 'deduct',
  staffId: number,
  idem: string,
): PayRequestPayload {
  return {
    staffId,
    userId: created.userId,
    hostName: created.hostName,
    idem,
    paymentMethod: created.anonymous ? 'guest' : method,
    items: settleItems(created),
    fullCore: true,
  }
}

// ---------------------------------------------------------------------------------------------
// Lỗi bước 2 → nút nào được bấm
// ---------------------------------------------------------------------------------------------

/**
 * - `clear`: server TỪ CHỐI rõ ràng (status=0 + `code` nghiệp vụ, hoặc 403 RBAC) — chưa ghi gì.
 * - `ambiguous`: timeout / mất mạng / 5xx / lỗi không có `code` / `db_error` — không biết đã commit chưa.
 * - `manual-fix`: server trả status=1 nhưng phiếu cấn trừ đã ghi mà chưa trừ ví — phiếu ĐÃ ghi.
 */
export type SettleFailureKind = 'clear' | 'ambiguous' | 'manual-fix'

/** MyISAM không rollback ⇒ `db_error` có thể đã ghi dở — coi là mơ hồ, không cho huỷ. */
const AMBIGUOUS_CODES = new Set(['db_error'])

export function classifyStepFailure(error: unknown): SettleFailureKind {
  if (!error || typeof error !== 'object') return 'ambiguous'
  const candidate = error as { name?: unknown; code?: unknown; httpStatus?: unknown }
  if (candidate.name === 'RbacDeniedError') return 'clear'
  if (
    candidate.name === 'ApiError' &&
    typeof candidate.code === 'string' &&
    candidate.code !== '' &&
    !AMBIGUOUS_CODES.has(candidate.code) &&
    typeof candidate.httpStatus === 'number' &&
    candidate.httpStatus < 500
  ) {
    return 'clear'
  }
  return 'ambiguous'
}

export type FailureActions = {
  /** "Thử lại" — LUÔN cùng `idem` (idempotent), an toàn mọi trường hợp. */
  retry: boolean
  /** "Đổi cách thu" — chỉ khi chắc chắn chưa ghi gì và còn cách khác. */
  changeMethod: boolean
  /** "Huỷ đơn" — `/service/cancel` huỷ phiếu BẤT KỂ dòng còn Accept=0 hay không ⇒ cấm khi chưa chắc. */
  cancel: boolean
  /** Vãng lai: đơn treo bị gộp chung userId với khách khác ⇒ gợi ý huỷ thay vì để lại. */
  suggestCancel: boolean
}

export function failureActions(kind: SettleFailureKind, guest: boolean): FailureActions {
  if (kind === 'clear') {
    return { retry: true, changeMethod: !guest, cancel: true, suggestCancel: guest }
  }
  return { retry: true, changeMethod: false, cancel: false, suggestCancel: false }
}

export function describeFailureKind(kind: SettleFailureKind, guest: boolean) {
  switch (kind) {
    case 'clear':
      return guest
        ? 'Máy chủ đã từ chối nên chưa thu tiền. Đơn vãng lai nên được hủy để không bị gộp chung với khách khác.'
        : 'Máy chủ đã từ chối nên chưa ghi gì. Có thể thử lại, đổi cách thu hoặc hủy đơn.'
    case 'ambiguous':
      return 'Chưa biết máy chủ đã ghi hay chưa (mất kết nối hoặc lỗi hệ thống). Chỉ được thử lại — hủy đơn bị khóa để tránh hủy nhầm phiếu đã thu tiền. Đơn vẫn nằm ở danh sách Đơn chờ nếu cần xử lý ở đó.'
    case 'manual-fix':
      return 'Phiếu đã được ghi. Không hủy và không đổi cách thu — chỉ thử lại, hoặc kiểm tra số dư hội viên rồi xử lý thủ công theo nhật ký.'
  }
}
