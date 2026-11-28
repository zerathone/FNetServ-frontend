import assert from 'node:assert/strict'
import test from 'node:test'
import type { RolePreview, RoleSummary, StaffRoleRow } from '../src/api/staffRoles.ts'
import {
  DRIFT_CODE,
  DRIFT_MESSAGE,
  INVALID_DESCRIPTION_FALLBACK,
  INVALID_NAME_FALLBACK,
  ROLES_DISABLED_CODE,
  SELF_DISABLED_REASON,
  fieldErrorFromServer,
  hasUnsafeChars,
  isDriftError,
  saveFailedWarning,
  roleBoundNotice,
  usableStaffRoleRows,
  asFlag,
  assignableRoles,
  deleteConfirmText,
  deleteResultMessage,
  describeRolesError,
  describeStaffState,
  filterStaffRows,
  formatPercent,
  hasDraftErrors,
  hasNextPage,
  isRoleBound,
  isRoleDraftDirty,
  isRolesDisabled,
  pageSlice,
  roleEditorFlags,
  roleListMeta,
  saveConfirmText,
  saveResultMessage,
  staffRowActions,
  summarizePreview,
  validateRoleDraft,
} from '../src/features/staff-roles/staffRolesModel.ts'

const role = (over: Partial<RoleSummary>): RoleSummary => ({
  roleId: 1,
  code: 'r',
  name: 'R',
  description: '',
  isSystem: 0,
  tier: 0,
  rightCount: 3,
  staffCount: 2,
  ...over,
})
const staff = (over: Partial<StaffRoleRow>): StaffRoleRow => ({
  staffId: 10,
  username: 'thungan1',
  state: 'custom',
  extraCount: 0,
  rightCount: 5,
  ...over,
})

class CodedError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

test('ROLES_DISABLED: nhận biết CHỈ bằng mã, không so message; không toast', () => {
  assert.equal(isRolesDisabled(new CodedError('roles disabled', ROLES_DISABLED_CODE)), true)
  assert.equal(isRolesDisabled(new CodedError('roles disabled')), false)
  assert.equal(isRolesDisabled(new CodedError('x', 'RBAC_DENIED')), false)
  assert.equal(isRolesDisabled('ROLES_DISABLED'), false)
  assert.equal(describeRolesError(new CodedError('msg', ROLES_DISABLED_CODE)), null)
  assert.equal(describeRolesError(new CodedError('Tên vai trò đã tồn tại')), 'Tên vai trò đã tồn tại')
  assert.match(describeRolesError(undefined) ?? '', /thử lại/)
})

test('asFlag: số hoặc bool đều chuẩn hoá được', () => {
  assert.equal(asFlag(1), true)
  assert.equal(asFlag(true), true)
  assert.equal(asFlag(0), false)
  assert.equal(asFlag(false), false)
  assert.equal(asFlag(undefined), false)
})

test('vai trò gán được: loại Quản lý (tier=1)', () => {
  const list = [role({ roleId: 1, tier: 1 }), role({ roleId: 2 }), role({ roleId: 3, isSystem: 1 })]
  assert.deepEqual(assignableRoles(list).map((r) => r.roleId), [2, 3])
})

test('cờ soạn vai trò: Quản lý chỉ đọc; hệ thống sửa được nhưng không xóa; tự tạo xóa được; tạo mới', () => {
  assert.deepEqual(roleEditorFlags(role({ tier: 1, isSystem: 1 })), { readOnly: true, canSave: false, canDelete: false })
  assert.deepEqual(roleEditorFlags(role({ isSystem: 1 })), { readOnly: false, canSave: true, canDelete: false })
  assert.deepEqual(roleEditorFlags(role({ isSystem: false })), { readOnly: false, canSave: true, canDelete: true })
  assert.deepEqual(roleEditorFlags(null), { readOnly: false, canSave: true, canDelete: false })
})

test('kiểm tên vai trò: bắt buộc, độ dài, ký tự; chấp nhận chữ có dấu', () => {
  assert.equal(hasDraftErrors(validateRoleDraft({ name: 'Thu ngân ca đêm_2', description: '' })), false)
  assert.match(validateRoleDraft({ name: '   ', description: '' }).name ?? '', /Nhập tên/)
  assert.match(validateRoleDraft({ name: 'a'.repeat(101), description: '' }).name ?? '', /100/)
  assert.match(validateRoleDraft({ name: "Tên'; DROP", description: '' }).name ?? '', /không được chứa/)
  assert.match(validateRoleDraft({ name: 'a<b', description: '' }).name ?? '', /chỉ gồm/)
})

test('kiểm mô tả: ≤255, chặn nháy đơn, gạch chéo ngược, ký tự điều khiển', () => {
  const ok = { name: 'A', description: 'Thu tiền, in phiếu' }
  assert.equal(hasDraftErrors(validateRoleDraft(ok)), false)
  assert.match(validateRoleDraft({ ...ok, description: 'a'.repeat(256) }).description ?? '', /255/)
  assert.match(validateRoleDraft({ ...ok, description: "it's" }).description ?? '', /nháy đơn/)
  assert.match(validateRoleDraft({ ...ok, description: 'a\\b' }).description ?? '', /gạch chéo/)
  assert.match(validateRoleDraft({ ...ok, description: 'a\nb' }).description ?? '', /điều khiển/)
})

test('kiểm ký tự: tên và mô tả đều chặn \' \\ " ` và ký tự điều khiển, thông báo nêu rõ ký tự', () => {
  for (const bad of ["a'b", 'a\\b', 'a"b', 'a`b', 'a\tb', 'a\u0001b', 'a\u007fb']) {
    assert.equal(hasUnsafeChars(bad), true, JSON.stringify(bad))
    const e = validateRoleDraft({ name: bad, description: bad })
    assert.match(e.name ?? '', /Tên vai trò không được chứa .*nháy đơn.*gạch chéo ngược.*nháy kép.*dấu huyền.*điều khiển/, JSON.stringify(bad))
    assert.match(e.description ?? '', /Mô tả không được chứa .*nháy kép.*dấu huyền/, JSON.stringify(bad))
  }
  assert.equal(hasUnsafeChars('Thu ngân ca đêm - 2, in phiếu (lẻ).'), false)
  assert.equal(hasDraftErrors(validateRoleDraft({ name: 'Thu ngân', description: 'In phiếu, thu tiền (ca đêm).' })), false)
})

test('INVALID_NAME / INVALID_DESCRIPTION: gắn đúng ô; dùng message máy chủ nếu có nghĩa, không thì câu cố định', () => {
  const nameFixed = fieldErrorFromServer(new CodedError('invalid_name', 'INVALID_NAME'))
  assert.deepEqual(nameFixed, { field: 'name', message: INVALID_NAME_FALLBACK })
  assert.equal(fieldErrorFromServer(new CodedError('INVALID_NAME', 'INVALID_NAME'))?.message, INVALID_NAME_FALLBACK)
  assert.equal(fieldErrorFromServer(new CodedError('', 'INVALID_NAME'))?.message, INVALID_NAME_FALLBACK)
  assert.deepEqual(fieldErrorFromServer(new CodedError('Tên có ký tự " không được dùng', 'INVALID_NAME')), {
    field: 'name',
    message: 'Tên có ký tự " không được dùng',
  })
  assert.deepEqual(fieldErrorFromServer(new CodedError('Mô tả có ký tự ` không được dùng', 'INVALID_DESCRIPTION')), {
    field: 'description',
    message: 'Mô tả có ký tự ` không được dùng',
  })
  assert.equal(fieldErrorFromServer(new CodedError('invalid description', 'INVALID_DESCRIPTION'))?.message, INVALID_DESCRIPTION_FALLBACK)
  // Mã khác / không phải lỗi ⇒ null (đi đường toast như cũ).
  assert.equal(fieldErrorFromServer(new CodedError('x', 'SAVE_FAILED')), null)
  assert.equal(fieldErrorFromServer(new CodedError('x')), null)
  assert.equal(fieldErrorFromServer('INVALID_NAME'), null)
})

test('DRIFT: nhận biết bằng mã; describeRolesError ra đúng câu tiếng Việt; không nhầm với lỗi khác', () => {
  assert.equal(isDriftError(new CodedError('drift', DRIFT_CODE)), true)
  assert.equal(isDriftError(new CodedError('drift')), false)
  assert.equal(isDriftError(new CodedError('x', 'ROLES_DISABLED')), false)
  assert.equal(isDriftError('DRIFT'), false)
  assert.equal(describeRolesError(new CodedError('drift', DRIFT_CODE)), DRIFT_MESSAGE)
  assert.equal(
    DRIFT_MESSAGE,
    'Quyền của nhân viên đã lệch so với vai trò vì có thay đổi từ nơi khác. Hãy Áp lại vai trò hoặc Gán lại vai trò (giữ quyền hiện có) trước khi sửa quyền thêm.',
  )
  // Tính năng tắt vẫn ưu tiên: không có thông báo nào.
  assert.equal(describeRolesError(new CodedError('x', ROLES_DISABLED_CODE)), null)
})

test('roles/save có failed: cảnh báo kèm tên nếu tra được, không thì mã; rỗng / máy chủ cũ (undefined) ⇒ null', () => {
  const names = new Map([[11, 'thungan1'], [12, 'kho']])
  assert.equal(saveFailedWarning(undefined, names), null)
  assert.equal(saveFailedWarning([], names), null)
  assert.equal(
    saveFailedWarning([11], names),
    'Đã lưu vai trò nhưng chưa áp được cho 1 nhân viên: thungan1. Hãy bấm Áp lại cho từng người.',
  )
  assert.equal(
    saveFailedWarning([11, 99, 12], names),
    'Đã lưu vai trò nhưng chưa áp được cho 3 nhân viên: thungan1, mã 99, kho. Hãy bấm Áp lại cho từng người.',
  )
  assert.equal(
    saveFailedWarning([5], new Map()),
    'Đã lưu vai trò nhưng chưa áp được cho 1 nhân viên: mã 5. Hãy bấm Áp lại cho từng người.',
  )
  // Toast lưu thường không đổi khi có failed (cảnh báo là thông báo riêng).
  assert.equal(saveResultMessage({ affected: 2, skippedDrift: 0 }), 'Đã lưu vai trò. Đã cập nhật 2 nhân viên.')
})

test('bản nháp thay đổi: tên/mô tả (cắt khoảng trắng) và tập mã (không phân biệt thứ tự)', () => {
  const base = { name: 'A', description: 'd', codes: new Set(['1', '2']) }
  assert.equal(isRoleDraftDirty(base, { ...base, name: ' A ', codes: new Set(['2', '1']) }), false)
  assert.equal(isRoleDraftDirty(base, { ...base, name: 'B' }), true)
  assert.equal(isRoleDraftDirty(base, { ...base, description: '' }), true)
  assert.equal(isRoleDraftDirty(base, { ...base, codes: new Set(['1']) }), true)
  assert.equal(isRoleDraftDirty(base, { ...base, codes: new Set(['1', '3']) }), true)
})

test('chuỗi vai trò: meta danh sách, xác nhận lưu, kết quả lưu, xóa', () => {
  assert.equal(roleListMeta(role({ rightCount: 12, staffCount: 3 })), '12 quyền · 3 nhân viên')
  assert.equal(roleListMeta(role({ tier: 1, staffCount: 1 })), 'Toàn quyền · 1 nhân viên')
  assert.match(saveConfirmText(4), /tối đa 4 nhân viên .*chỉnh tay.*không bị ghi đè/)
  assert.equal(saveResultMessage({ affected: 0, skippedDrift: 0 }), 'Đã lưu vai trò.')
  assert.equal(saveResultMessage({ affected: 5, skippedDrift: 0 }), 'Đã lưu vai trò. Đã cập nhật 5 nhân viên.')
  assert.equal(
    saveResultMessage({ affected: 3, skippedDrift: 2 }),
    'Đã lưu vai trò. Đã cập nhật 3 nhân viên. 2 nhân viên đã chỉnh tay, không bị ghi đè.',
  )
  assert.match(deleteConfirmText('Test', 2), /2 nhân viên.*Tuỳ chỉnh.*giữ nguyên quyền/)
  assert.match(deleteConfirmText('Test', 0), /Chưa có nhân viên/)
  assert.equal(deleteResultMessage(0), 'Đã xóa vai trò.')
  assert.match(deleteResultMessage(3), /3 nhân viên chuyển sang Tuỳ chỉnh/)
})

test('chip trạng thái: 4 trạng thái đúng nhãn đầy đủ, không viết tắt', () => {
  assert.deepEqual(describeStaffState(staff({ state: 'manager' })), { tone: 'info', label: 'Quản lý', locked: true, suggestion: null })
  assert.equal(describeStaffState(staff({ state: 'role', roleName: 'Thu ngân' })).label, 'Thu ngân')
  assert.equal(describeStaffState(staff({ state: 'role', roleName: 'Thu ngân', extraCount: 2 })).label, 'Thu ngân (+2 quyền thêm)')
  const drift = describeStaffState(staff({ state: 'drift', roleName: 'Thu ngân', extraCount: 1 }))
  assert.equal(drift.label, 'Thu ngân — đã chỉnh tay')
  assert.equal(drift.tone, 'warning')
  const custom = describeStaffState(staff({ state: 'custom' }))
  assert.equal(custom.label, 'Tuỳ chỉnh')
  assert.equal(custom.suggestion, null)
})

test('chip Tuỳ chỉnh: gợi ý "Giống <vai trò> N%"; thiếu tên vai trò vẫn có nhãn', () => {
  const c = describeStaffState(staff({ suggest: { roleId: 2, name: 'Thu ngân', percent: 91.6 } }))
  assert.deepEqual(c.suggestion, { roleId: 2, label: 'Giống Thu ngân 92%' })
  assert.equal(describeStaffState(staff({ state: 'role', roleName: null })).label, 'Vai trò')
  assert.equal(formatPercent(-5), '0%')
  assert.equal(formatPercent(250), '100%')
  assert.equal(formatPercent(Number.NaN), '0%')
})

test('hành động theo dòng: Quản lý ẩn; chính mình vô hiệu; Tuỳ chỉnh chỉ chuyển; role/drift có Quyền thêm + Tách; drift thêm Áp lại', () => {
  assert.equal(staffRowActions(staff({ state: 'manager' }), 1).hidden, true)
  const self = staffRowActions(staff({ state: 'role', staffId: 7 }), 7)
  assert.deepEqual(
    [self.canAssign, self.canExtras, self.canReapply, self.canDetach, self.disabledReason],
    [false, false, false, false, SELF_DISABLED_REASON],
  )
  const custom = staffRowActions(staff({ state: 'custom' }), 1)
  assert.deepEqual([custom.canAssign, custom.canExtras, custom.canReapply, custom.canDetach], [true, false, false, false])
  const role = staffRowActions(staff({ state: 'role' }), 1)
  assert.deepEqual([role.canAssign, role.canExtras, role.canReapply, role.canDetach], [true, true, false, true])
  const drift = staffRowActions(staff({ state: 'drift' }), null)
  assert.deepEqual([drift.canAssign, drift.canExtras, drift.canReapply, drift.canDetach], [true, true, true, true])
  assert.equal(drift.disabledReason, null)
})

test('tìm cục bộ + phân trang', () => {
  const rows = [staff({ username: 'Thungan1' }), staff({ username: 'kho' }), staff({ username: 'THUNGAN2' })]
  assert.deepEqual(filterStaffRows(rows, 'thungan').map((r) => r.username), ['Thungan1', 'THUNGAN2'])
  assert.equal(filterStaffRows(rows, '  ').length, 3)
  assert.equal(filterStaffRows(rows, 'xyz').length, 0)
  const many = Array.from({ length: 120 }, (_, i) => i)
  assert.equal(pageSlice(many, 0).length, 50)
  assert.equal(pageSlice(many, 2).length, 20)
  assert.equal(hasNextPage(120, 1), true)
  assert.equal(hasNextPage(120, 2), false)
  assert.equal(hasNextPage(50, 0), false)
})

test('rollback: query danh sách đang lỗi (kể cả ROLES_DISABLED) ⇒ BỎ data cache cũ, coi mọi nhân viên là Tuỳ chỉnh', () => {
  const cached = [staff({ staffId: 10, state: 'role', roleName: 'Thu ngân' })]
  // refetch lỗi nhưng React Query vẫn giữ data lần thành công trước ⇒ không được dùng để khoá nút Lưu.
  assert.equal(usableStaffRoleRows({ isError: true, data: cached }), undefined)
  assert.equal(usableStaffRoleRows({ isError: true, data: undefined }), undefined)
  // Không lỗi ⇒ dùng nguyên dữ liệu.
  assert.equal(usableStaffRoleRows({ isError: false, data: cached }), cached)
  assert.equal(usableStaffRoleRows({ isError: false, data: undefined }), undefined)
  // Kết hợp với isRoleBound: sau khi tắt tính năng ⇒ không khoá.
  const rows = usableStaffRoleRows({ isError: true, data: cached })
  assert.equal(isRoleBound(rows?.find((r) => r.staffId === 10)?.state), false)
})

test('banner /staff-rights: role ⇒ dùng Quyền thêm; drift ⇒ Áp lại / Gán lại (không nhắc Quyền thêm vì máy chủ từ chối)', () => {
  const role = roleBoundNotice('role', 'Thu ngân')
  assert.match(role, /thuộc vai trò Thu ngân/)
  assert.match(role, /Quyền thêm/)
  const drift = roleBoundNotice('drift', 'Thu ngân')
  assert.match(drift, /đã lệch so với vai trò Thu ngân/)
  assert.match(drift, /Áp lại vai trò/)
  assert.match(drift, /Gán lại vai trò \(giữ quyền hiện có\)/)
  assert.ok(!/Quyền thêm/.test(drift))
  assert.match(roleBoundNotice('role', null), /vai trò đã gán/)
  assert.match(roleBoundNotice('drift', '  '), /vai trò đã gán/)
})

test('isRoleBound: chỉ role/drift khoá nút Lưu của /staff-rights', () => {
  assert.equal(isRoleBound('role'), true)
  assert.equal(isRoleBound('drift'), true)
  assert.equal(isRoleBound('custom'), false)
  assert.equal(isRoleBound('manager'), false)
  assert.equal(isRoleBound(undefined), false)
})

test('tóm tắt xem trước: bật giữ ⇒ thành quyền thêm; tắt ⇒ bị gỡ (Bớt + Mã lạ)', () => {
  const preview: RolePreview = {
    add: [{ code: 21, name: 'Tạo hội viên' }],
    remove: [{ code: 43, name: 'Hoàn tiền' }, { code: 41, name: 'Xóa nhật ký' }],
    unknown: ['9999'],
    keepAsExtra: [43, 41, '9999'],
  }
  assert.deepEqual(summarizePreview(preview, true), {
    addCount: 1,
    outsideCount: 3,
    removeCount: 2,
    unknownCount: 1,
    keptAsExtraCount: 3,
    removedCount: 0,
  })
  const off = summarizePreview(preview, false)
  assert.equal(off.keptAsExtraCount, 0)
  assert.equal(off.removedCount, 3)
})
