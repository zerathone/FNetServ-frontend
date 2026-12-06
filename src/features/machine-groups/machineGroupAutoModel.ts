/**
 * Đề xuất tự chia nhóm máy theo "chữ đầu tiên" của tên máy.
 *
 * Phòng máy thường đặt tên theo khu vực/cấu hình: MAY-01, PC-01, VIP-123, MOBA-123, PC01…
 * → tiền tố chữ cái liền nhau ở đầu tên (MAY, PC, VIP, MOBA) chính là tên nhóm.
 * Thuần logic, không đụng API — dialog tự gọi REST sau khi người dùng duyệt đề xuất.
 */

/** Tên nhóm máy tối đa theo form MFC (xem validateMachineGroupDraft). */
export const MACHINE_GROUP_NAME_MAX = 25

export type AutoGroupMachine = { hostName: string; machineGroupId: number }
export type AutoGroupExisting = { id: number; name: string }

export type AutoGroupProposal = {
  /** Tiền tố viết hoa, vd "VIP". */
  prefix: string
  /** Nhóm đã có trùng tên tiền tố; null = chưa có, cần tạo mới. */
  existingGroupId: number | null
  groupName: string
  /** Mọi máy mang tiền tố này (đã sắp theo số tự nhiên). */
  machines: string[]
  /** Máy cần chuyển = chưa nằm trong nhóm đích. */
  toMove: string[]
  /** Trong toMove: máy đang ở một nhóm KHÁC đã có (chuyển sẽ đổi bảng giá của máy). */
  leavingOtherGroup: number
  /** Tên nhóm tạo mới vượt giới hạn ký tự → không tự tạo được. */
  nameTooLong: boolean
}

export type AutoGroupPlan = {
  proposals: AutoGroupProposal[]
  /** Tên máy không bắt đầu bằng chữ cái (vd "01-PC", "123") → không đoán được nhóm. */
  unclassified: string[]
}

/** Chữ cái liền nhau ở đầu tên máy, viết hoa; null nếu tên bắt đầu bằng số/ký hiệu. */
export function extractMachinePrefix(hostName: string): string | null {
  const match = /^\p{L}+/u.exec(hostName.trim())
  return match ? match[0].toLocaleUpperCase('en') : null
}

/** Bỏ dấu, viết hoa, bỏ ký tự không phải chữ/số — để "Vip", "VIP " và "V.I.P" cùng khóa. */
export function normalizeGroupKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLocaleUpperCase('en')
}

function compareHost(left: string, right: string) {
  return left.localeCompare(right, 'vi', { numeric: true })
}

export function buildAutoGroupPlan(
  machines: readonly AutoGroupMachine[],
  groups: readonly AutoGroupExisting[],
): AutoGroupPlan {
  const groupByKey = new Map<string, AutoGroupExisting>()
  for (const group of groups) {
    const key = normalizeGroupKey(group.name)
    // Hai nhóm trùng khóa: giữ nhóm đầu tiên, tránh đoán sai nhóm đích.
    if (key && !groupByKey.has(key)) groupByKey.set(key, group)
  }
  const knownGroupIds = new Set(groups.map((group) => group.id))

  const byPrefix = new Map<string, AutoGroupMachine[]>()
  const unclassified: string[] = []
  for (const machine of machines) {
    const prefix = extractMachinePrefix(machine.hostName)
    if (!prefix) {
      unclassified.push(machine.hostName)
      continue
    }
    const list = byPrefix.get(prefix)
    if (list) list.push(machine)
    else byPrefix.set(prefix, [machine])
  }

  const proposals: AutoGroupProposal[] = []
  for (const [prefix, list] of byPrefix) {
    const existing = groupByKey.get(normalizeGroupKey(prefix)) ?? null
    const sorted = [...list].sort((a, b) => compareHost(a.hostName, b.hostName))
    const toMoveMachines = existing
      ? sorted.filter((machine) => machine.machineGroupId !== existing.id)
      : sorted
    proposals.push({
      prefix,
      existingGroupId: existing ? existing.id : null,
      groupName: existing ? existing.name : prefix,
      machines: sorted.map((machine) => machine.hostName),
      toMove: toMoveMachines.map((machine) => machine.hostName),
      leavingOtherGroup: toMoveMachines.filter((machine) => knownGroupIds.has(machine.machineGroupId)).length,
      nameTooLong: !existing && prefix.length > MACHINE_GROUP_NAME_MAX,
    })
  }

  proposals.sort(
    (a, b) => b.machines.length - a.machines.length || a.prefix.localeCompare(b.prefix, 'en'),
  )
  unclassified.sort(compareHost)
  return { proposals, unclassified }
}

/** Đề xuất có việc để làm (còn máy cần chuyển) và tạo được. */
export function isProposalActionable(proposal: AutoGroupProposal) {
  return proposal.toMove.length > 0 && !proposal.nameTooLong
}

/**
 * Tập đề xuất được tick sẵn: mọi đề xuất còn việc; nhóm mới chỉ tick tới khi chạm trần số nhóm
 * (ưu tiên tiền tố nhiều máy — plan đã sắp giảm dần theo số máy).
 */
export function defaultSelectedPrefixes(
  plan: AutoGroupPlan,
  existingGroupCount: number,
  maxGroups: number,
): string[] {
  let room = Math.max(0, maxGroups - existingGroupCount)
  const selected: string[] = []
  for (const proposal of plan.proposals) {
    if (!isProposalActionable(proposal)) continue
    if (proposal.existingGroupId === null) {
      if (room <= 0) continue
      room -= 1
    }
    selected.push(proposal.prefix)
  }
  return selected
}

/** Chia danh sách thành lô ≤ size (REST bulk-change-group nhận tối đa 512 máy/lần). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size))
  }
  return out
}
