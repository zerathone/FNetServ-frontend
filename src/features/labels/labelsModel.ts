import type {
  LabelFlag,
  LabelGroup,
  LabelItem,
  LabelSaveBody,
  MemberLabels,
} from '../../api/labels.ts'

// Hàm thuần cho nhãn hội viên (Nguồn khách) — không import `client` nên chạy được bằng `node --test`.
// Server là lớp kiểm cuối (labels-1 mục 4.4); ở đây chỉ chặn sớm cho người dùng đỡ gửi request hỏng.

export const MEMBER_SOURCE_CODE = 'MEMBER_SOURCE'
export const APPLIES_TO_MEMBER = 1
export const APPLIES_TO_GOODS = 2

export const CODE_MAX = 30
export const NAME_MAX = 60
export const DESCRIPTION_MAX = 255
export const SORT_ORDER_MAX = 9999
const SORT_STEP = 10

/** Quyền gán nguồn khách: tạo/sửa hội viên (21/22/223). Admin đã được `hasRight` tính sẵn. */
export const MEMBER_LABEL_RIGHTS = [21, 22, 223] as const

/** Dãy màu cài sẵn (không có component chọn màu chung; server nhận `#RRGGBB`). Rỗng = không màu. */
export const LABEL_COLORS = [
  { value: '#2563EB', name: 'Xanh dương' },
  { value: '#0891B2', name: 'Xanh ngọc' },
  { value: '#16A34A', name: 'Xanh lá' },
  { value: '#CA8A04', name: 'Vàng' },
  { value: '#EA580C', name: 'Cam' },
  { value: '#DC2626', name: 'Đỏ' },
  { value: '#DB2777', name: 'Hồng' },
  { value: '#7C3AED', name: 'Tím' },
  { value: '#475569', name: 'Xám' },
] as const

/** Server có thể trả 0/1 hoặc true/false. */
export function labelFlag(value: LabelFlag | undefined | null): boolean {
  return value === true || value === 1
}

// ---------------------------------------------------------------------------------------------
// Chuẩn hoá + kiểm tra đầu vào
// ---------------------------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const CODE_RE = /^[A-Z0-9_]{1,30}$/
const COLOR_RE = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/

/** Gõ tới đâu chuẩn tới đó: chữ hoa, chỉ `A-Z 0-9 _`, tối đa 30 ký tự. */
export function normalizeLabelCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, CODE_MAX)
}

export function validateLabelCode(raw: string): string | null {
  const code = raw.trim()
  if (!code) return 'Mã không được để trống.'
  if (!CODE_RE.test(code)) return `Mã chỉ gồm chữ hoa A-Z, số 0-9, dấu gạch dưới, tối đa ${CODE_MAX} ký tự.`
  return null
}

export function validateLabelName(raw: string, subject = 'Tên'): string | null {
  const name = raw.trim()
  if (!name) return `${subject} không được để trống.`
  if (name.length > NAME_MAX) return `${subject} tối đa ${NAME_MAX} ký tự.`
  if (CONTROL_CHARS.test(name)) return `${subject} không được chứa ký tự điều khiển.`
  return null
}

export function validateLabelDescription(raw: string): string | null {
  const text = raw.trim()
  if (text.length > DESCRIPTION_MAX) return `Mô tả tối đa ${DESCRIPTION_MAX} ký tự.`
  if (CONTROL_CHARS.test(text)) return 'Mô tả không được chứa ký tự điều khiển.'
  return null
}

export function validateLabelColor(raw: string): string | null {
  return raw === '' || COLOR_RE.test(raw) ? null : 'Màu không hợp lệ.'
}

// ---------------------------------------------------------------------------------------------
// Sắp xếp / lọc
// ---------------------------------------------------------------------------------------------

type Sortable = { sortOrder: number; labelId: number }

/** Thứ tự server dùng: `sortOrder`, trùng thì theo id. */
export function compareBySortOrder(a: Sortable, b: Sortable): number {
  return a.sortOrder - b.sortOrder || a.labelId - b.labelId
}

export function sortLabels<T extends Sortable>(items: readonly T[]): T[] {
  return [...items].sort(compareBySortOrder)
}

/** Nhóm theo `appliesTo` (đã sắp), bỏ nhóm/nhãn đã tắt khi `includeInactive=false`. */
export function groupsFor(groups: readonly LabelGroup[], appliesTo: number, includeInactive: boolean): LabelGroup[] {
  return sortLabels(groups.filter((group) => group.appliesTo === appliesTo))
    .filter((group) => includeInactive || labelFlag(group.active))
    .map((group) => ({
      ...group,
      labels: sortLabels(group.labels).filter((label) => includeInactive || labelFlag(label.active)),
    }))
}

export function selectModeLabel(mode: number): string {
  return mode === 2 ? 'Chọn nhiều' : 'Chọn một'
}

/** Thứ tự cho mục mới = cuối danh sách (lớn nhất + bước 10, tối đa SORT_ORDER_MAX). */
export function nextSortOrder(items: readonly Pick<Sortable, 'sortOrder'>[]): number {
  return Math.min(SORT_ORDER_MAX, items.reduce((max, item) => Math.max(max, item.sortOrder), 0) + SORT_STEP)
}

export type SortUpdate = { labelId: number; sortOrder: number }

/**
 * Đổi chỗ mục `labelId` lên (-1) / xuống (+1) trong danh sách (sắp theo `compareBySortOrder`).
 * `sortOrder` đang khác nhau hết ⇒ chỉ hoán đổi giá trị của 2 mục kề nhau. Có trùng ⇒ đánh lại 10, 20, 30… theo thứ tự
 * đang thấy, chỉ gửi mục có giá trị đổi. Trả `[]` khi không di chuyển được.
 */
export function planSortMove(items: readonly Sortable[], labelId: number, direction: -1 | 1): SortUpdate[] {
  const list = sortLabels(items)
  const from = list.findIndex((item) => item.labelId === labelId)
  const to = from + direction
  if (from < 0 || to < 0 || to >= list.length) return []
  const a = list[from]
  const b = list[to]

  const hasDuplicate = new Set(list.map((item) => item.sortOrder)).size !== list.length
  if (!hasDuplicate) {
    return [
      { labelId: a.labelId, sortOrder: b.sortOrder },
      { labelId: b.labelId, sortOrder: a.sortOrder },
    ]
  }
  ;[list[from], list[to]] = [b, a]
  const updates: SortUpdate[] = []
  list.forEach((item, index) => {
    const sortOrder = Math.min(SORT_ORDER_MAX, (index + 1) * SORT_STEP)
    if (item.sortOrder !== sortOrder) updates.push({ labelId: item.labelId, sortOrder })
  })
  return updates
}

// ---------------------------------------------------------------------------------------------
// Form nhóm / nhãn
// ---------------------------------------------------------------------------------------------

export type LabelDraft = {
  code: string
  name: string
  description: string
  color: string
  /** Chỉ nhóm. */
  selectMode: number
}

export function draftFromGroup(group: LabelGroup | null): LabelDraft {
  return group
    ? { code: group.code, name: group.name, description: group.description, color: group.color, selectMode: group.selectMode === 2 ? 2 : 1 }
    : { code: '', name: '', description: '', color: '', selectMode: 1 }
}

export function draftFromItem(item: LabelItem | null): LabelDraft {
  return item
    ? { code: item.code, name: item.name, description: item.description, color: item.color, selectMode: 1 }
    : { code: '', name: '', description: '', color: '', selectMode: 1 }
}

/** `isNew` = đang tạo (mã được nhập + kiểm). Sửa: mã khoá, không kiểm. */
export function validateLabelDraft(draft: LabelDraft, isNew: boolean, subject: 'nhóm' | 'nhãn'): string | null {
  if (isNew) {
    const codeError = validateLabelCode(draft.code)
    if (codeError) return codeError
  }
  return (
    validateLabelName(draft.name, subject === 'nhóm' ? 'Tên nhóm' : 'Tên nhãn') ??
    validateLabelDescription(draft.description) ??
    validateLabelColor(draft.color)
  )
}

/**
 * Body lưu nhóm. Tạo: `parentId=0` + `appliesTo` + `code`. Sửa: chỉ `labelId` (KHÔNG gửi `code`/`appliesTo` — bất biến).
 * `isRequired` giữ nguyên giá trị hiện có khi sửa (đợt này không có ô sửa); tạo mới = 0.
 */
export function groupSaveBody(draft: LabelDraft, original: LabelGroup | null, appliesTo: number, nextOrder: number): LabelSaveBody {
  const common = {
    name: draft.name.trim(),
    description: draft.description.trim(),
    color: draft.color,
    selectMode: draft.selectMode === 2 ? 2 : 1,
  }
  if (original) {
    return {
      labelId: original.labelId,
      ...common,
      sortOrder: original.sortOrder,
      isRequired: labelFlag(original.isRequired) ? 1 : 0,
    }
  }
  return { parentId: 0, code: draft.code.trim(), ...common, sortOrder: nextOrder, appliesTo, isRequired: 0 }
}

/** Body lưu nhãn con. Sửa không gửi `code`. */
export function itemSaveBody(draft: LabelDraft, original: LabelItem | null, parentId: number, nextOrder: number): LabelSaveBody {
  const common = {
    name: draft.name.trim(),
    description: draft.description.trim(),
    color: draft.color,
  }
  if (original) return { labelId: original.labelId, ...common, sortOrder: original.sortOrder }
  return { parentId, code: draft.code.trim(), ...common, sortOrder: nextOrder }
}

/** Body ghi lại thứ tự cho NHÓM (server cần `name`; gửi lại đủ trường để không mất mô tả/màu). */
export function groupMoveBody(group: LabelGroup, sortOrder: number): LabelSaveBody {
  return {
    labelId: group.labelId,
    name: group.name,
    description: group.description,
    color: group.color,
    selectMode: group.selectMode === 2 ? 2 : 1,
    isRequired: labelFlag(group.isRequired) ? 1 : 0,
    sortOrder,
  }
}

export function itemMoveBody(item: LabelItem, sortOrder: number): LabelSaveBody {
  return { labelId: item.labelId, name: item.name, description: item.description, color: item.color, sortOrder }
}

// ---------------------------------------------------------------------------------------------
// Lỗi từ server
// ---------------------------------------------------------------------------------------------

type ErrorLike = { message?: string; code?: string }

/** Bảng chưa có (server cũ / chưa khởi động lại) ⇒ các phần UI nhãn ẩn đi, không chặn form hội viên. */
export function isLabelsUnavailable(error: unknown): boolean {
  return ((error ?? {}) as ErrorLike).code === 'labels_unavailable'
}

export function describeLabelError(error: unknown): string {
  const e = (error ?? {}) as ErrorLike
  switch (e.code) {
    case 'code_immutable':
      return 'Mã không đổi được sau khi tạo. Muốn đổi nghĩa, hãy tạo mục mới rồi ngừng dùng mục cũ.'
    case 'system_label':
      return 'Mục hệ thống không ngừng dùng được vì chức năng tự động đang dựa vào nó.'
    case 'labels_unavailable':
      return 'Máy chủ chưa có bảng nhãn. Hãy khởi động lại máy chủ với phiên bản mới.'
    default:
      return e.message || 'Không thực hiện được, thử lại sau.'
  }
}

// ---------------------------------------------------------------------------------------------
// Nguồn khách của hội viên
// ---------------------------------------------------------------------------------------------

/** Nhóm "Nguồn khách" trong danh mục (theo mã; không giả định id). */
export function findMemberSourceGroup(groups: readonly LabelGroup[] | undefined): LabelGroup | null {
  return (
    (groups ?? []).find((group) => group.code === MEMBER_SOURCE_CODE && group.appliesTo === APPLIES_TO_MEMBER) ?? null
  )
}

/**
 * Lựa chọn của ô "Nguồn khách": nhãn đang dùng theo `sortOrder`; nhãn hiện tại của hội viên vẫn được liệt kê dù đã tắt
 * (server giữ liên kết cũ khi tắt nhãn) để ô không hiện trống sai.
 */
export function memberSourceOptions(group: LabelGroup | null, currentLabelId: number): LabelItem[] {
  if (!group) return []
  return sortLabels(group.labels).filter((label) => labelFlag(label.active) || label.labelId === currentLabelId)
}

/** `labelId` đang gán trong nhóm (0 = "Chưa rõ"). Nhóm chọn một ⇒ lấy nhãn đầu. */
export function currentMemberLabelId(member: MemberLabels | undefined, groupId: number): number {
  return member?.groups.find((entry) => entry.groupId === groupId)?.labelIds[0] ?? 0
}

/** `staffId=0` + có nhãn ⇒ hệ thống tự gán (vd FZONE khi hội viên đăng ký qua mobile). */
export function isSystemAssigned(member: MemberLabels | undefined, groupId: number): boolean {
  const entry = member?.groups.find((item) => item.groupId === groupId)
  return Boolean(entry && entry.labelIds.length > 0 && entry.staffId === 0)
}

export function memberSourceName(group: LabelGroup | null, labelId: number): string {
  if (!group || labelId <= 0) return 'Chưa rõ'
  return group.labels.find((label) => label.labelId === labelId)?.name ?? 'Chưa rõ'
}

export function canSetMemberLabel(hasRight: (code: number) => boolean): boolean {
  return MEMBER_LABEL_RIGHTS.some((code) => hasRight(code))
}

/** `labelId` → body `/label/member/set`; 0 ("Chưa rõ") ⇒ `labelIds: []`. */
export function memberSetBody(userId: number, groupId: number, labelId: number) {
  return { userId, groupId, labelIds: labelId > 0 ? [labelId] : [] }
}
