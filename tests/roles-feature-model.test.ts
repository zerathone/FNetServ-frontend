import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DISABLE_CONSEQUENCES,
  EMPTY_CASHIER_WARNING,
  FORBIDDEN_MESSAGE,
  INVALID_REQUEST_MESSAGE,
  SAVE_FAILED_MESSAGE,
  describeRolesFeatureSaveError,
  enabledSummary,
  isForbiddenError,
  isRolesFeatureDirty,
  mergeSaveResult,
  normalizeRolesFeature,
  shouldWarnEmptyCashier,
} from '../src/features/settings/rolesFeatureModel.ts'
import { SETTINGS_SEARCH_ENTRIES, SETTINGS_SECTIONS } from '../src/features/settings/settingsCatalog.ts'

test('mapping response GET: đúng hợp đồng {enabled, cashierRightsCount}', () => {
  assert.deepEqual(normalizeRolesFeature({ enabled: true, cashierRightsCount: 12 }), { enabled: true, cashierRightsCount: 12 })
  assert.deepEqual(normalizeRolesFeature({ enabled: false, cashierRightsCount: 0 }), { enabled: false, cashierRightsCount: 0 })
})

test('mapping: enabled 0/1 (TINYINT) nhận được; kiểu khác ⇒ null, không đoán bật/tắt', () => {
  assert.equal(normalizeRolesFeature({ enabled: 1, cashierRightsCount: 3 })?.enabled, true)
  assert.equal(normalizeRolesFeature({ enabled: 0, cashierRightsCount: 3 })?.enabled, false)
  assert.equal(normalizeRolesFeature({ enabled: 'true', cashierRightsCount: 3 }), null)
  assert.equal(normalizeRolesFeature({ enabled: 2, cashierRightsCount: 3 }), null)
  assert.equal(normalizeRolesFeature({ cashierRightsCount: 3 }), null)
  assert.equal(normalizeRolesFeature(null), null)
  assert.equal(normalizeRolesFeature(undefined), null)
  assert.equal(normalizeRolesFeature('x'), null)
})

test('mapping: cashierRightsCount thiếu / sai kiểu / âm ⇒ null ("chưa biết", KHÔNG coi là 0)', () => {
  assert.equal(normalizeRolesFeature({ enabled: true })?.cashierRightsCount, null)
  assert.equal(normalizeRolesFeature({ enabled: true, cashierRightsCount: '5' })?.cashierRightsCount, null)
  assert.equal(normalizeRolesFeature({ enabled: true, cashierRightsCount: -1 })?.cashierRightsCount, null)
  assert.equal(normalizeRolesFeature({ enabled: true, cashierRightsCount: Number.NaN })?.cashierRightsCount, null)
  assert.equal(normalizeRolesFeature({ enabled: true, cashierRightsCount: 4.9 })?.cashierRightsCount, 4)
})

test('cảnh báo Thu ngân rỗng: chỉ khi BẬT và số quyền đúng bằng 0', () => {
  assert.equal(shouldWarnEmptyCashier(true, 0), true)
  assert.equal(shouldWarnEmptyCashier(true, 1), false)
  assert.equal(shouldWarnEmptyCashier(true, 25), false)
  assert.equal(shouldWarnEmptyCashier(false, 0), false) // đang tắt ⇒ chưa cần nhắc
  assert.equal(shouldWarnEmptyCashier(true, null), false) // chưa biết ⇒ không cảnh báo nhầm
  assert.equal(shouldWarnEmptyCashier(false, null), false)
})

test('chuỗi cảnh báo đúng câu user chốt', () => {
  assert.equal(
    EMPTY_CASHIER_WARNING,
    'Vai trò Thu ngân chưa có quyền nào — hãy thiết lập bộ quyền cho Thu ngân trước khi gán cho nhân viên.',
  )
})

test('bản nháp thay đổi: chỉ khi đã có dữ liệu đang lưu và gạt khác giá trị đó', () => {
  assert.equal(isRolesFeatureDirty(undefined, true), false)
  assert.equal(isRolesFeatureDirty(false, null), false)
  assert.equal(isRolesFeatureDirty(false, false), false)
  assert.equal(isRolesFeatureDirty(false, true), true)
  assert.equal(isRolesFeatureDirty(true, false), true)
})

test('sau POST (chỉ trả enabled): giữ số quyền Thu ngân đã biết, cờ lấy theo máy chủ xác nhận', () => {
  assert.deepEqual(mergeSaveResult({ enabled: false, cashierRightsCount: 0 }, { enabled: true }), {
    enabled: true,
    cashierRightsCount: 0,
  })
  assert.deepEqual(mergeSaveResult(undefined, { enabled: false }), { enabled: false, cashierRightsCount: null })
})

test('tóm tắt trạng thái đang lưu + hậu quả khi tắt: nói rõ nhân viên giữ nguyên quyền', () => {
  assert.equal(
    enabledSummary({ enabled: true, cashierRightsCount: 7 }),
    'Trạng thái đang lưu trên máy chủ: đang bật; vai trò Thu ngân hiện có 7 quyền.',
  )
  assert.equal(enabledSummary({ enabled: false, cashierRightsCount: null }), 'Trạng thái đang lưu trên máy chủ: đang tắt.')
  assert.ok(DISABLE_CONSEQUENCES.some((line) => /GIỮ NGUYÊN quyền/.test(line)))
})

class FakeApiError extends Error {
  code?: string
  httpStatus?: number
  constructor(message: string, code?: string, httpStatus?: number) {
    super(message)
    this.code = code
    this.httpStatus = httpStatus
  }
}

test('forbidden (không phải Admin): nhận ra bằng message `forbidden` (status "0"), mã FORBIDDEN hoặc HTTP 403 ⇒ ẩn khối', () => {
  assert.equal(isForbiddenError(new FakeApiError('forbidden')), true)
  assert.equal(isForbiddenError(new FakeApiError(' Forbidden ')), true)
  assert.equal(isForbiddenError(new FakeApiError('x', 'FORBIDDEN')), true)
  assert.equal(isForbiddenError(new FakeApiError('Bạn không có quyền', undefined, 403)), true)
  // Lỗi khác KHÔNG ẩn khối (máy chủ cũ 404, mất mạng, dữ liệu sai ⇒ vẫn hiện trạng thái lỗi có nút thử lại).
  assert.equal(isForbiddenError(new FakeApiError('not found', undefined, 404)), false)
  assert.equal(isForbiddenError(new FakeApiError('Failed to fetch')), false)
  assert.equal(isForbiddenError(new FakeApiError('forbidden by policy xyz')), false)
  assert.equal(isForbiddenError('forbidden'), false)
  assert.equal(isForbiddenError(undefined), false)
})

test('lỗi ghi: SAVE_FAILED / INVALID_REQUEST ra câu tiếng Việt cố định; lỗi khác giữ message máy chủ', () => {
  assert.equal(describeRolesFeatureSaveError(new FakeApiError('save failed', 'SAVE_FAILED')), SAVE_FAILED_MESSAGE)
  assert.equal(describeRolesFeatureSaveError(new FakeApiError('invalid request', 'INVALID_REQUEST')), INVALID_REQUEST_MESSAGE)
  assert.equal(describeRolesFeatureSaveError(new FakeApiError('forbidden')), FORBIDDEN_MESSAGE)
  assert.equal(describeRolesFeatureSaveError(new FakeApiError('Không kết nối được')), 'Không kết nối được')
  assert.match(describeRolesFeatureSaveError(new FakeApiError('')), /Vui lòng thử lại/)
  assert.match(describeRolesFeatureSaveError('lỗi lạ'), /Vui lòng thử lại/)
  // Câu tiếng Việt, không lộ mã kỹ thuật.
  for (const m of [SAVE_FAILED_MESSAGE, INVALID_REQUEST_MESSAGE]) assert.ok(!/SAVE_FAILED|INVALID_REQUEST/.test(m))
})

test('catalog: công tắc vai trò ở tab Thiết lập chung; thời hạn hoàn tiền chuyển sang Phương thức thanh toán', () => {
  const find = (anchor: string) => SETTINGS_SEARCH_ENTRIES.find((e) => e.anchor === anchor)
  assert.equal(find('roles-feature')?.section, 'general')
  assert.ok(find('roles-feature')?.keywords.includes('thu ngân'))
  assert.ok(find('roles-feature')?.keywords.includes('phân quyền'))
  // Thời hạn hoàn tiền (khối riêng RefundSection) đã chuyển; anchor + từ khoá giữ nguyên.
  assert.equal(find('refund-timeout')?.section, 'payment')
  assert.ok(find('refund-timeout')?.keywords.includes('hoàn tiền'))
  // Hai công tắc hoàn tiền online/offline nằm TRONG form "Quy tắc hệ thống" ⇒ ở lại Thiết lập chung.
  assert.equal(find('refund-online')?.section, 'general')
  assert.equal(find('refund-offline')?.section, 'general')
  // Mọi mục có section phải trỏ tới tab tồn tại.
  const ids = new Set(SETTINGS_SECTIONS.map((s) => s.id))
  for (const entry of SETTINGS_SEARCH_ENTRIES) {
    if (entry.section !== null) assert.ok(ids.has(entry.section), entry.label)
  }
})
