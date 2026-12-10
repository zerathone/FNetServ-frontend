import { ApiError, apiGet, apiPost } from './client'
import { ruleFromClientRuntime, savedRuleOrRequested } from '../features/settings/failsafeModel'
import { getClientRuntime, updateClientRuntime } from './settings'

/**
 * task ws-failsafe (Track B1) — "Chống ngắt kết nối máy chủ": máy trạm đang có phiên mà quá N phút không nhận được tín
 * hiệu hợp lệ từ máy chủ tiền thì tự khởi động lại. Hợp đồng REST: handoff/HANDOFF_ws_failsafe.md mục 5.3 / 5.4 / 0A.
 * Cả hai route /failsafe/* chỉ dành cho ADMIN (máy chủ trả "forbidden" cho người khác).
 */

/** `keyState`: "none" (chưa có khoá định danh máy chủ) | "ok". Giá trị lạ vẫn giữ nguyên chuỗi để model hiển thị an toàn. */
export interface FailsafeStatus {
  /** Số phút của luật (0 = tắt). */
  ruleMin: number
  /** Số phút bảo trì còn lại (0 = không có bảo trì). */
  maintRemainingMin: number
  keyState: string
  /** Mã nhận dạng ngắn của khoá máy chủ (16 ký tự hex), rỗng khi chưa có khoá. */
  kid: string
  /** Số máy trạm đang kết nối và đủ phiên bản để áp dụng. */
  capableClients: number
  totalClients: number
  minClientVersion: string
}

/** Kết quả `POST /failsafe/maintenance`. `applied = false` + `note = "rule_off"` khi luật đang tắt (200, không có tác dụng). */
export interface FailsafeMaintenanceResult {
  applied: boolean
  minutes: number
  ruleMin: number
  maintRemainingMin: number
  note: string
  /** Số máy đã được báo / không báo được ngay lúc bấm. */
  sent: number
  failed: number
}

/** Chỉ ADMIN. Máy chủ cũ chưa có route ⇒ 404 (nơi dùng báo "Cần cập nhật Server"). */
export const getFailsafeStatus = () => apiGet<FailsafeStatus>('/failsafe/status')

/** Chỉ ADMIN. `minutes` nguyên 0..480; 0 = hủy bảo trì. Đặt lại (không cộng dồn) nếu đang bảo trì. */
export const setFailsafeMaintenance = (minutes: number) =>
  apiPost<FailsafeMaintenanceResult, { minutes: number }>('/failsafe/maintenance', { minutes })

/**
 * Đọc số phút của luật qua `GET /settings/client-runtime` (trường `failsafeResetMinutes`). Máy chủ cũ không có trường
 * này ⇒ coi như máy chủ chưa hỗ trợ (404) để khối hiện "Cần cập nhật Server" thay vì ghi nhầm.
 */
export async function getFailsafeRule(): Promise<number> {
  const rule = ruleFromClientRuntime(await getClientRuntime())
  if (rule === undefined) throw new ApiError('not found', { httpStatus: 404 })
  return rule
}

/**
 * Ghi luật qua đường cài đặt hiện có `PUT /settings/client-runtime` — gửi RIÊNG `failsafeResetMinutes`, máy chủ chỉ ghi
 * trường có trong body nên không đụng ba cờ máy trạm còn lại. 0 hoặc 3..120, ngoài khoảng ⇒ HTTP 400
 * `INVALID_FAILSAFE_RESET_MIN`; không lưu được khoá định danh ⇒ HTTP 500 `FAILSAFE_KEY_ERROR` (khi đó KHÔNG ghi và KHÔNG bật).
 * Trả về số phút máy chủ đã lưu.
 */
export async function setFailsafeRule(minutes: number): Promise<number> {
  return savedRuleOrRequested(await updateClientRuntime({ failsafeResetMinutes: minutes }), minutes)
}
