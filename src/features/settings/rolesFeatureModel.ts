// task staff-roles (SR-3, công tắc trên trang Cài đặt) — logic THUẦN (không React, không fetch), test bằng `node --test`
// (tests/roles-feature-model.test.ts). Hợp đồng BE: GET /settings/roles → {enabled, cashierRightsCount};
// POST /settings/roles {enabled} → {enabled}. FE không đổi hợp đồng; mapping bên dưới chỉ chịu được dữ liệu lệch kiểu.
export const ROLES_FEATURE_MALFORMED = 'Máy chủ trả dữ liệu vai trò nhân viên không hợp lệ.'

/** `enabled` hợp đồng là boolean; nhận thêm 0/1 vì cờ trong DB là TINYINT. Kiểu khác ⇒ null (không đoán). */
function asBool(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 0 || value === 1) return value === 1
  return null
}

/**
 * Chuẩn hoá response GET. Thiếu/sai `enabled` ⇒ null (coi là lỗi, không bật/tắt theo phỏng đoán).
 * `cashierRightsCount` thiếu hoặc không phải số hữu hạn ≥ 0 ⇒ null ("chưa biết" — KHÔNG coi là 0, để không cảnh báo nhầm).
 */
export function normalizeRolesFeature(raw: unknown): { enabled: boolean; cashierRightsCount: number | null } | null {
  if (raw === null || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const enabled = asBool(record.enabled)
  if (enabled === null) return null
  const count = record.cashierRightsCount
  const cashierRightsCount = typeof count === 'number' && Number.isFinite(count) && count >= 0 ? Math.floor(count) : null
  return { enabled, cashierRightsCount }
}

// ---------------------------------------------------------------------------------------------
// Lỗi (BE 6998975): GET và POST /settings/roles đều Admin-only; không phải Admin ⇒ status "0" + message `forbidden`
// (không phải data rỗng). POST có thể trả data.code `SAVE_FAILED` | `INVALID_REQUEST` (ApiError.code lấy từ data.code).
// Đọc theo cấu trúc (message / code / httpStatus) để không kéo `api/client` (store, fetch) vào test thuần.
// ---------------------------------------------------------------------------------------------

type ErrorFields = { message: string; code: string | undefined; httpStatus: number | undefined }

function readError(error: unknown): ErrorFields | null {
  if (!(error instanceof Error)) return null
  const e = error as { code?: unknown; httpStatus?: unknown }
  return {
    message: error.message,
    code: typeof e.code === 'string' ? e.code : undefined,
    httpStatus: typeof e.httpStatus === 'number' ? e.httpStatus : undefined,
  }
}

/** Không đủ quyền ADMIN: `forbidden` (status "0"), mã FORBIDDEN, hoặc HTTP 403. ⇒ khối tự ẩn, không toast đỏ. */
export function isForbiddenError(error: unknown): boolean {
  const e = readError(error)
  if (e === null) return false
  return e.httpStatus === 403 || /^forbidden$/i.test(e.message.trim()) || /^forbidden$/i.test(e.code ?? '')
}

export const FORBIDDEN_MESSAGE = 'Chỉ quản trị viên được đổi cài đặt này.'
export const SAVE_FAILED_MESSAGE =
  'Máy chủ không lưu được cài đặt vai trò nhân viên. Hãy thử lại; nếu vẫn lỗi, kiểm tra kết nối cơ sở dữ liệu của máy chủ.'
export const INVALID_REQUEST_MESSAGE =
  'Máy chủ không hiểu yêu cầu bật/tắt vai trò nhân viên. Hãy tải lại trang rồi thử lại.'

/** Thông báo tiếng Việt cho lỗi GHI (toast). Mã đã biết ⇒ câu cố định (không phụ thuộc message tiếng Anh của máy chủ). */
export function describeRolesFeatureSaveError(error: unknown): string {
  const e = readError(error)
  if (e === null) return 'Không lưu được cài đặt vai trò nhân viên. Vui lòng thử lại.'
  if (e.code === 'SAVE_FAILED') return SAVE_FAILED_MESSAGE
  if (e.code === 'INVALID_REQUEST') return INVALID_REQUEST_MESSAGE
  if (isForbiddenError(error)) return FORBIDDEN_MESSAGE
  return e.message.trim() !== '' ? e.message : 'Không lưu được cài đặt vai trò nhân viên. Vui lòng thử lại.'
}

export type RolesFeatureState ={ enabled: boolean; cashierRightsCount: number | null }

/**
 * Cảnh báo "Thu ngân chưa có quyền nào": chỉ khi công tắc đang BẬT (đang lưu hoặc vừa gạt) và máy chủ báo đúng 0.
 * Chưa biết số (null) hoặc đang tắt ⇒ không cảnh báo.
 */
export function shouldWarnEmptyCashier(enabled: boolean, cashierRightsCount: number | null): boolean {
  return enabled && cashierRightsCount === 0
}

export const EMPTY_CASHIER_WARNING =
  'Vai trò Thu ngân chưa có quyền nào — hãy thiết lập bộ quyền cho Thu ngân trước khi gán cho nhân viên.'

/** Bản nháp khác giá trị đang lưu? (chưa có dữ liệu ⇒ không có gì để lưu) */
export function isRolesFeatureDirty(saved: boolean | undefined, draft: boolean | null): boolean {
  return saved !== undefined && draft !== null && draft !== saved
}

/** Sau POST (chỉ trả `enabled`): giữ số quyền Thu ngân đã biết, thay cờ bật/tắt bằng giá trị máy chủ xác nhận. */
export function mergeSaveResult(
  previous: RolesFeatureState | undefined,
  result: { enabled: boolean },
): RolesFeatureState {
  return { enabled: result.enabled, cashierRightsCount: previous?.cashierRightsCount ?? null }
}

/** Các hậu quả hiện trong hộp xác nhận trước khi TẮT. Bật không cần hỏi (chỉ mở thêm chức năng, không đổi quyền ai). */
export const DISABLE_CONSEQUENCES: readonly string[] = [
  'Trang Vai trò nhân viên ngừng hoạt động và báo "Tính năng vai trò chưa được bật"; không tạo, sửa, xoá hay gán vai trò được nữa.',
  'Nhân viên đã gán vai trò VẪN GIỮ NGUYÊN quyền hiện có — không ai mất quyền khi tắt.',
  'Sửa vai trò không còn áp xuống nhân viên. Phân quyền từng người ở trang Phân quyền nhân viên vẫn dùng bình thường.',
  'Bật lại là dùng tiếp với các vai trò và nhân viên đã gán; nhân viên nào bị chỉnh tay trong lúc tắt sẽ hiện "đã chỉnh tay".',
]

export function enabledSummary(state: RolesFeatureState): string {
  const cashier =
    state.cashierRightsCount === null ? '' : `; vai trò Thu ngân hiện có ${state.cashierRightsCount} quyền`
  return `Trạng thái đang lưu trên máy chủ: ${state.enabled ? 'đang bật' : 'đang tắt'}${cashier}.`
}
