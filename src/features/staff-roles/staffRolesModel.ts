// task staff-roles (SR-3) — logic THUẦN (không React, không fetch) của trang Vai trò nhân viên, test bằng `node --test`
// (tests/staff-roles-model.test.ts). Hợp đồng REST: handoff/HANDOFF_staff-roles-be.md §4.4; spec UI: handoff/HANDOFF_staff-roles-fe.md §4.
// Mọi chuỗi hiển thị nằm ở đây (nhãn đầy đủ tiếng Việt, không viết tắt). KHÔNG có logic phân quyền: máy chủ là lớp chặn thật,
// FE chỉ quyết định nút nào bấm được cho dễ dùng.
import type { RolePreview, RoleSaveResult, RoleSummary, StaffRoleRow, StaffRoleState } from '../../api/staffRoles.ts'

/** Mã lỗi khi cờ vai trò tắt (data.code của vỏ `status:"0"`). Nhận biết CHỈ bằng mã này, không so chuỗi message. */
export const ROLES_DISABLED_CODE = 'ROLES_DISABLED'

export function isRolesDisabled(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === ROLES_DISABLED_CODE
}

/** Mã lỗi `/staff/role/extras` với nhân viên đang `drift` (máy chủ từ chối, không ghi gì). */
export const DRIFT_CODE = 'DRIFT'

export function isDriftError(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === DRIFT_CODE
}

/** Nhân viên đã lệch vai trò: hiện cùng một câu ở hộp Quyền thêm (trạng thái cũ hay máy chủ vừa báo). */
export const DRIFT_MESSAGE =
  'Quyền của nhân viên đã lệch so với vai trò vì có thay đổi từ nơi khác. Hãy Áp lại vai trò hoặc Gán lại vai trò (giữ quyền hiện có) trước khi sửa quyền thêm.'

/** Thông báo lỗi để toast; tính năng tắt ⇒ null (KHÔNG toast đỏ — trang tự hiện trạng thái trống). */
export function describeRolesError(error: unknown): string | null {
  if (isRolesDisabled(error)) return null
  if (isDriftError(error)) return DRIFT_MESSAGE
  if (error instanceof Error && error.message) return error.message
  return 'Không thực hiện được thao tác. Vui lòng thử lại.'
}

/** TINYINT có thể về dạng số hoặc bool tuỳ cách máy chủ dựng JSON ⇒ chuẩn hoá về bool. */
export function asFlag(value: boolean | number | null | undefined): boolean {
  return value === true || (typeof value === 'number' && value !== 0)
}

// ---------------------------------------------------------------------------------------------
// Vai trò
// ---------------------------------------------------------------------------------------------

export const MANAGER_TIER = 1

export function isManagerRole(role: Pick<RoleSummary, 'tier'>): boolean {
  return role.tier === MANAGER_TIER
}

/** Vai trò có thể gán cho nhân viên: loại Quản lý (tier=1) — v1 không thăng/hạ Quản lý (Q3). */
export function assignableRoles(roles: readonly RoleSummary[]): RoleSummary[] {
  return roles.filter((r) => !isManagerRole(r))
}

export interface RoleEditorFlags {
  /** Quản lý: chỉ đọc "Toàn quyền", ẩn Lưu/Xóa. */
  readOnly: boolean
  canSave: boolean
  /** Vai trò hệ thống (kể cả Thu ngân) không xóa được. */
  canDelete: boolean
}

export function roleEditorFlags(role: Pick<RoleSummary, 'tier' | 'isSystem'> | null): RoleEditorFlags {
  // role === null ⇒ đang tạo mới.
  if (role === null) return { readOnly: false, canSave: true, canDelete: false }
  const manager = role.tier === MANAGER_TIER
  return { readOnly: manager, canSave: !manager, canDelete: !manager && !asFlag(role.isSystem) }
}

export const ROLE_NAME_MAX = 100
export const ROLE_DESCRIPTION_MAX = 255
// Cùng quy tắc máy chủ (BE §4.1): `^[0-9A-Za-zÀ-ỹ _-]{1,100}$`. FE kiểm sớm cho dễ sửa; máy chủ vẫn là lớp chặn thật.
const ROLE_NAME_PATTERN = /^[0-9A-Za-zÀ-ỹ _-]+$/
// Tên và mô tả: máy chủ chặn `'` `\` `"` `` ` `` và ký tự điều khiển (INVALID_NAME / INVALID_DESCRIPTION) — chặn sớm cùng bộ ký tự.
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /['\\"`\u0000-\u001f\u007f]/
export const UNSAFE_CHARS_HINT = `dấu nháy đơn ('), gạch chéo ngược (\\), nháy kép ("), dấu huyền (\`) hoặc ký tự điều khiển (xuống dòng, tab…)`

export function hasUnsafeChars(text: string): boolean {
  return UNSAFE_CHARS.test(text)
}

export interface RoleDraft {
  name: string
  description: string
}

export interface RoleDraftErrors {
  name?: string
  description?: string
}

export function validateRoleDraft(draft: RoleDraft): RoleDraftErrors {
  const errors: RoleDraftErrors = {}
  const name = draft.name.trim()
  if (name === '') errors.name = 'Nhập tên vai trò.'
  else if (name.length > ROLE_NAME_MAX) errors.name = `Tên vai trò tối đa ${ROLE_NAME_MAX} ký tự.`
  else if (hasUnsafeChars(name)) errors.name = `Tên vai trò không được chứa ${UNSAFE_CHARS_HINT}.`
  else if (!ROLE_NAME_PATTERN.test(name)) errors.name = 'Tên vai trò chỉ gồm chữ, số, khoảng trắng, dấu gạch ngang và gạch dưới.'
  const description = draft.description.trim()
  if (description.length > ROLE_DESCRIPTION_MAX) errors.description = `Mô tả tối đa ${ROLE_DESCRIPTION_MAX} ký tự.`
  else if (hasUnsafeChars(description)) errors.description = `Mô tả không được chứa ${UNSAFE_CHARS_HINT}.`
  return errors
}

export const INVALID_NAME_FALLBACK = `Tên vai trò không hợp lệ. Không dùng ${UNSAFE_CHARS_HINT}.`
export const INVALID_DESCRIPTION_FALLBACK = `Mô tả không hợp lệ. Không dùng ${UNSAFE_CHARS_HINT}.`

/**
 * Lỗi ghi `/roles/save` gắn với một ô (INVALID_NAME → Tên, INVALID_DESCRIPTION → Mô tả): hiện NGAY ở ô đó.
 * Dùng message máy chủ nếu có chữ nghĩa (không phải mã thô kiểu `invalid_name`); không thì câu cố định tiếng Việt.
 */
export function fieldErrorFromServer(error: unknown): { field: 'name' | 'description'; message: string } | null {
  if (!(error instanceof Error)) return null
  const code = (error as { code?: unknown }).code
  if (code !== 'INVALID_NAME' && code !== 'INVALID_DESCRIPTION') return null
  const raw = error.message.trim()
  const usable = raw !== '' && !/^invalid[\s_]/i.test(raw) && !/^[A-Z_]+$/.test(raw)
  if (code === 'INVALID_NAME') return { field: 'name', message: usable ? raw : INVALID_NAME_FALLBACK }
  return { field: 'description', message: usable ? raw : INVALID_DESCRIPTION_FALLBACK }
}

export function hasDraftErrors(errors: RoleDraftErrors): boolean {
  return errors.name !== undefined || errors.description !== undefined
}

/** Bản nháp khác bản đã lưu? (tên/mô tả so sau khi cắt khoảng trắng; tập mã so không phân biệt thứ tự). */
export function isRoleDraftDirty(
  baseline: { name: string; description: string; codes: ReadonlySet<string> },
  draft: { name: string; description: string; codes: ReadonlySet<string> },
): boolean {
  if (baseline.name.trim() !== draft.name.trim()) return true
  if (baseline.description.trim() !== draft.description.trim()) return true
  if (baseline.codes.size !== draft.codes.size) return true
  for (const c of baseline.codes) if (!draft.codes.has(c)) return true
  return false
}

export function roleListMeta(role: Pick<RoleSummary, 'tier' | 'rightCount' | 'staffCount'>): string {
  const rights = role.tier === MANAGER_TIER ? 'Toàn quyền' : `${role.rightCount} quyền`
  return `${rights} · ${role.staffCount} nhân viên`
}

export function saveConfirmText(staffCount: number): string {
  return `Sẽ cập nhật quyền của tối đa ${staffCount} nhân viên (người đã chỉnh tay sẽ không bị ghi đè).`
}

/** Toast sau khi lưu vai trò (spec §4.2). */
export function saveResultMessage(result: Pick<RoleSaveResult, 'affected' | 'skippedDrift'>): string {
  const parts = ['Đã lưu vai trò.']
  if (result.affected > 0 || result.skippedDrift > 0) parts.push(`Đã cập nhật ${result.affected} nhân viên.`)
  if (result.skippedDrift > 0) parts.push(`${result.skippedDrift} nhân viên đã chỉnh tay, không bị ghi đè.`)
  return parts.join(' ')
}

/**
 * Cảnh báo (KHÔNG phải lỗi đỏ) khi `/roles/save` lưu được nhưng áp quyền lỗi cho một số nhân viên (`failed` = staffId).
 * Máy chủ cũ không có `failed` ⇒ rỗng ⇒ null. `names`: staffId → tên đăng nhập (tra được thì dùng, không thì hiện mã).
 */
export function saveFailedWarning(failed: readonly number[] | undefined, names: ReadonlyMap<number, string>): string | null {
  if (!failed || failed.length === 0) return null
  const list = failed.map((id) => names.get(id) ?? `mã ${id}`).join(', ')
  return `Đã lưu vai trò nhưng chưa áp được cho ${failed.length} nhân viên: ${list}. Hãy bấm Áp lại cho từng người.`
}

export function deleteConfirmText(roleName: string, staffCount: number): string {
  const holders =
    staffCount > 0
      ? `${staffCount} nhân viên đang giữ vai trò này sẽ chuyển sang Tuỳ chỉnh và giữ nguyên quyền hiện có.`
      : 'Chưa có nhân viên nào giữ vai trò này.'
  return `Xóa vai trò «${roleName}»? ${holders}`
}

export function deleteResultMessage(detached: number): string {
  return detached > 0 ? `Đã xóa vai trò. ${detached} nhân viên chuyển sang Tuỳ chỉnh.` : 'Đã xóa vai trò.'
}

// ---------------------------------------------------------------------------------------------
// Nhân viên
// ---------------------------------------------------------------------------------------------

export type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export interface StaffChip {
  tone: ChipTone
  /** Nhãn chính — luôn là chữ (màu không phải tín hiệu duy nhất). */
  label: string
  /** Hiện biểu tượng khoá (Quản lý). */
  locked: boolean
  /** Gợi ý ở dòng Tuỳ chỉnh: "Giống Thu ngân 92%". */
  suggestion: { roleId: number; label: string } | null
}

export const CUSTOM_LABEL = 'Tuỳ chỉnh'
export const MANAGER_LABEL = 'Quản lý'

/** Phần trăm hiển thị: hợp đồng ghi `percent` (hiểu 0..100); làm tròn và kẹp vào khoảng. */
export function formatPercent(percent: number): string {
  if (!Number.isFinite(percent)) return '0%'
  return `${Math.max(0, Math.min(100, Math.round(percent)))}%`
}

export function describeStaffState(row: Pick<StaffRoleRow, 'state' | 'roleName' | 'extraCount' | 'suggest'>): StaffChip {
  const roleName = row.roleName?.trim() ? row.roleName.trim() : 'Vai trò'
  switch (row.state) {
    case 'manager':
      return { tone: 'info', label: MANAGER_LABEL, locked: true, suggestion: null }
    case 'role':
      return {
        tone: 'success',
        label: row.extraCount > 0 ? `${roleName} (+${row.extraCount} quyền thêm)` : roleName,
        locked: false,
        suggestion: null,
      }
    case 'drift':
      return { tone: 'warning', label: `${roleName} — đã chỉnh tay`, locked: false, suggestion: null }
    default: {
      const s = row.suggest
      return {
        tone: 'neutral',
        label: CUSTOM_LABEL,
        locked: false,
        suggestion: s ? { roleId: s.roleId, label: `Giống ${s.name} ${formatPercent(s.percent)}` } : null,
      }
    }
  }
}

export interface StaffRowActions {
  canAssign: boolean
  canExtras: boolean
  canReapply: boolean
  canDetach: boolean
  /** Mọi nút vô hiệu vì lý do này (null = bấm được). Hiện ở `title` của nút. */
  disabledReason: string | null
  /** Quản lý: không có thao tác nào (ẩn hẳn nút). */
  hidden: boolean
}

export const SELF_DISABLED_REASON = 'Không thể đổi vai trò hoặc quyền của chính mình.'

export function staffRowActions(row: Pick<StaffRoleRow, 'state' | 'staffId'>, selfStaffId: number | null): StaffRowActions {
  if (row.state === 'manager') {
    return { canAssign: false, canExtras: false, canReapply: false, canDetach: false, disabledReason: null, hidden: true }
  }
  const self = selfStaffId !== null && row.staffId === selfStaffId
  const hasRole = row.state === 'role' || row.state === 'drift'
  return {
    canAssign: !self,
    canExtras: !self && hasRole,
    canReapply: !self && row.state === 'drift',
    canDetach: !self && hasRole,
    disabledReason: self ? SELF_DISABLED_REASON : null,
    hidden: false,
  }
}

/** Tìm cục bộ theo tên đăng nhập (không phân biệt hoa thường, có dấu hay không đều khớp đúng chuỗi gõ). */
export function filterStaffRows<T extends Pick<StaffRoleRow, 'username'>>(rows: readonly T[], term: string): T[] {
  const needle = term.trim().toLocaleLowerCase('vi')
  if (needle === '') return [...rows]
  return rows.filter((r) => r.username.toLocaleLowerCase('vi').includes(needle))
}

export const STAFF_PAGE_SIZE = 50

export function pageSlice<T>(rows: readonly T[], page: number, size: number = STAFF_PAGE_SIZE): T[] {
  return rows.slice(page * size, page * size + size)
}

export function hasNextPage(total: number, page: number, size: number = STAFF_PAGE_SIZE): boolean {
  return (page + 1) * size < total
}

/** Nhân viên thuộc vai trò (role/drift) ⇒ trang /staff-rights khoá nút Lưu và dẫn sang trang Vai trò (spec §4.4). */
export function isRoleBound(state: StaffRoleState | undefined): boolean {
  return state === 'role' || state === 'drift'
}

/**
 * Dữ liệu danh sách nhân viên-vai trò ĐƯỢC PHÉP dùng để khoá/ghi quyền. React Query giữ `data` của lần thành công trước khi
 * refetch lỗi ⇒ sau khi tắt tính năng (ROLES_DISABLED) cache cũ vẫn còn. Query đang lỗi (mọi lỗi, kể cả ROLES_DISABLED) ⇒
 * KHÔNG có dữ liệu ⇒ coi mọi nhân viên là "Tuỳ chỉnh" (đường rollback: tắt = phân quyền từng người như cũ).
 */
export function usableStaffRoleRows<T>(query: { isError: boolean; data: readonly T[] | undefined }): readonly T[] | undefined {
  return query.isError ? undefined : query.data
}

/** Câu trên trang /staff-rights cho nhân viên thuộc vai trò: `role` ⇒ dùng Quyền thêm; `drift` ⇒ máy chủ từ chối Quyền thêm nên dẫn tới Áp lại / Gán lại. */
export function roleBoundNotice(state: StaffRoleState | undefined, roleName: string | null | undefined): string {
  const name = roleName?.trim() ? roleName.trim() : 'đã gán'
  if (state === 'drift') {
    return `Quyền của nhân viên đã lệch so với vai trò ${name}. Hãy Áp lại vai trò hoặc Gán lại vai trò (giữ quyền hiện có) ở trang Vai trò nhân viên trước khi sửa quyền.`
  }
  return `Nhân viên thuộc vai trò ${name} — sửa quyền ở trang Vai trò nhân viên hoặc dùng Quyền thêm.`
}

// ---------------------------------------------------------------------------------------------
// Xem trước khi chuyển vai trò
// ---------------------------------------------------------------------------------------------

export interface PreviewSummary {
  addCount: number
  /** Số quyền ngoài vai trò (Bớt + Mã lạ) — gom lại để nói "giữ" hoặc "gỡ". */
  outsideCount: number
  removeCount: number
  unknownCount: number
  /** Giữ quyền hiện có ⇒ số quyền thành quyền thêm (`keepAsExtra`); tắt ⇒ 0. */
  keptAsExtraCount: number
  /** Tắt giữ ⇒ số quyền sẽ bị gỡ (Bớt + Mã lạ); bật ⇒ 0. */
  removedCount: number
}

export function summarizePreview(preview: RolePreview, keepCurrentAsExtra: boolean): PreviewSummary {
  const removeCount = preview.remove.length
  const unknownCount = preview.unknown.length
  const outsideCount = removeCount + unknownCount
  return {
    addCount: preview.add.length,
    outsideCount,
    removeCount,
    unknownCount,
    keptAsExtraCount: keepCurrentAsExtra ? preview.keepAsExtra.length : 0,
    removedCount: keepCurrentAsExtra ? 0 : outsideCount,
  }
}

export function assignResultMessage(username: string, roleName: string): string {
  return `Đã chuyển ${username} sang vai trò ${roleName}.`
}

export function extrasResultMessage(username: string, extraCount: number): string {
  return `Đã lưu quyền thêm cho ${username} (${extraCount} quyền thêm).`
}
