// task staff-roles (SR-3) — logic THUẦN của cây quyền (không React, không fetch), test bằng `node --test`
// (tests/rights-tree-model.test.ts).
// Dựng cây / `getCheckState` / `toggleRight` được CHUYỂN NGUYÊN VĂN từ pages/StaffRightsPage.tsx (checkbox ba trạng thái).
// Điểm mới DUY NHẤT: `lockedCodes` — mã bị khoá luôn tick, toggle (kể cả toggle cha) không gỡ được chúng.
// Không truyền `lockedCodes` ⇒ hành vi y hệt trước khi tách.
import type { RightsFunction } from '../../api/staffRoles.ts'

export interface RightsNode {
  code: string
  name: string
  parentFunction: string
  level: number
  order: number
  children: RightsNode[]
}

export type CheckState = 'all' | 'none' | 'mixed'

export interface RightsTreeModel {
  tree: RightsNode[]
  nodeMap: Map<string, RightsNode>
}

/** Dựng cây từ danh sách phẳng `functions[]` (cha = `parentFunction`; tự trỏ vào mình hoặc không có cha ⇒ gốc). */
export function buildRightsTree(functions: readonly RightsFunction[]): RightsTreeModel {
  const tree: RightsNode[] = []
  const nodeMap = new Map<string, RightsNode>()

  functions.forEach((f) => {
    nodeMap.set(String(f.code), {
      name: f.name,
      level: f.level,
      order: f.order,
      code: String(f.code),
      parentFunction: String(f.parentFunction),
      children: [],
    })
  })

  functions.forEach((f) => {
    const node = nodeMap.get(String(f.code))
    if (!node) return
    const parent = nodeMap.get(node.parentFunction)
    if (parent && String(node.parentFunction) !== String(node.code)) {
      parent.children.push(node)
    } else {
      tree.push(node)
    }
  })

  const sortNodes = (nodes: RightsNode[]) => {
    nodes.sort((a, b) => a.order - b.order)
    nodes.forEach((n) => sortNodes(n.children))
  }
  sortNodes(tree)

  return { tree, nodeMap }
}

/** Tập mã đang `granted` của danh sách phẳng (đúng cách trang cũ lấy: truthy). */
export function grantedCodes(functions: readonly RightsFunction[]): Set<string> {
  return new Set(functions.filter((f) => f.granted).map((f) => String(f.code)))
}

/**
 * Trạng thái tick của một node, tính theo TOÀN BỘ node con cháu (không chỉ con trực tiếp):
 *  - lá: theo chính nó
 *  - có con: không con cháu nào được chọn -> theo chính nó; chọn hết -> 'all'; chọn một phần -> 'mixed'
 */
export function getCheckState(node: RightsNode, checked: ReadonlySet<string>): CheckState {
  if (!node.children || node.children.length === 0) {
    return checked.has(node.code) ? 'all' : 'none'
  }
  let all = 0
  let none = 0
  node.children.forEach((c) => {
    const s = getCheckState(c, checked)
    if (s === 'all') all++
    else if (s === 'none') none++
  })
  if (all === node.children.length) return 'all'
  if (none === node.children.length) return checked.has(node.code) ? 'all' : 'none'
  return 'mixed'
}

/** Node (và toàn bộ con cháu) đều bị khoá ⇒ không còn gì để tick/bỏ tick ⇒ checkbox vô hiệu. Node chỉ khoá một phần vẫn bấm được. */
export function isFullyLocked(node: RightsNode, locked: ReadonlySet<string> | undefined): boolean {
  if (!locked || locked.size === 0) return false
  if (!locked.has(node.code)) return false
  return node.children.every((c) => isFullyLocked(c, locked))
}

/**
 * Bấm vào một node → trả tập tick MỚI (không sửa tập cũ).
 * Mixed -> chọn hết (quy ước checkbox ba trạng thái), chỉ 'all' mới bỏ chọn; sau đó cập nhật node cha từ dưới lên.
 * `lockedCodes`: mã khoá luôn nằm trong kết quả (không bao giờ bị gỡ, kể cả khi bỏ chọn cha hoặc cha bị tính lại).
 */
export function toggleRight(
  nodeMap: ReadonlyMap<string, RightsNode>,
  checked: ReadonlySet<string>,
  code: string,
  lockedCodes?: ReadonlySet<string>,
): Set<string> {
  const node = nodeMap.get(code)
  if (!node) return new Set(checked)

  const newSet = new Set(checked)
  const isCurrentlyChecked = getCheckState(node, newSet) === 'all'

  // 1. Toggle node và toàn bộ node con
  const setNodeAndChildren = (n: RightsNode, check: boolean) => {
    if (check) newSet.add(n.code)
    else newSet.delete(n.code)
    n.children?.forEach((c) => setNodeAndChildren(c, check))
  }

  setNodeAndChildren(node, !isCurrentlyChecked)

  // 2. Cập nhật trạng thái node cha từ dưới lên
  // (Chốt chống vòng lặp: node gốc tự trỏ vào chính nó, hoặc dữ liệu cha–con vòng tròn, trước đây làm vòng này lặp vô hạn.
  // Dữ liệu không có vòng ⇒ kết quả y hệt bản cũ.)
  const visited = new Set<string>([node.code])
  let parent = nodeMap.get(node.parentFunction)
  while (parent && !visited.has(parent.code)) {
    visited.add(parent.code)
    const allChildrenChecked = parent.children.length > 0 && parent.children.every((c) => getCheckState(c, newSet) === 'all')
    if (allChildrenChecked) {
      newSet.add(parent.code)
    } else {
      newSet.delete(parent.code)
    }
    parent = nodeMap.get(parent.parentFunction)
  }

  // 3. (mới) mã khoá luôn tick
  lockedCodes?.forEach((c) => newSet.add(c))

  return newSet
}

/** Mã cha của `code` trở lên gốc (không gồm chính nó), chống vòng lặp. */
function ancestorsOf(code: string, nodeMap: ReadonlyMap<string, RightsNode>): string[] {
  const out: string[] = []
  const seen = new Set<string>([code])
  let cur = nodeMap.get(code)
  while (cur) {
    const parentCode = cur.parentFunction
    if (seen.has(parentCode)) break
    const parent = nodeMap.get(parentCode)
    if (!parent) break
    seen.add(parentCode)
    out.push(parentCode)
    cur = parent
  }
  return out
}

/** `closeAncestors`: thêm mọi mã cha của từng mã (đúng quy tắc design §4 — E = closeAncestors(role ∪ extra)). */
export function closeAncestors(codes: Iterable<string>, nodeMap: ReadonlyMap<string, RightsNode>): Set<string> {
  const out = new Set<string>()
  for (const c of codes) {
    out.add(c)
    ancestorsOf(c, nodeMap).forEach((a) => out.add(a))
  }
  return out
}

/**
 * Tập mã gửi cho `POST /staff/role/extras`: các mã đang tick TRỪ phần vai trò đã cung cấp (kể cả mã cha của nó).
 * Server vẫn tự lọc `input \ RoleRight` (BE §4.3) nên gửi cả tập tick cũng đúng; bước trừ này chỉ để mã cha tự nhiên có trong
 * RightTb (do closeAncestors) không bị đếm nhầm thành "quyền thêm". Thứ tự ổn định (sắp xếp) để dễ đối chiếu log.
 */
export function extrasToSend(
  checked: ReadonlySet<string>,
  roleCodes: ReadonlySet<string>,
  nodeMap: ReadonlyMap<string, RightsNode>,
): string[] {
  const covered = closeAncestors(roleCodes, nodeMap)
  return Array.from(checked)
    .filter((c) => !covered.has(c))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

/** Hai tập mã bằng nhau (bỏ qua thứ tự). */
export function sameCodeSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const c of a) if (!b.has(c)) return false
  return true
}
