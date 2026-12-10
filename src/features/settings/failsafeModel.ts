// task ws-failsafe (Track B1) — luật thuần (không React) cho khối "Chống ngắt kết nối máy chủ": miền số phút, định dạng
// đếm ngược bảo trì, chữ hiển thị trạng thái khoá, chuẩn hoá dữ liệu máy chủ trả. Máy chủ vẫn kiểm cứng lại mọi thứ.

import type { FailsafeMaintenanceResult, FailsafeStatus } from '../../api/failsafe'

/** Luật: 0 (tắt) hoặc 3..120 phút. Gợi ý thực tế 5..10. */
export const FAILSAFE_RULE_MIN_MINUTES = 3
export const FAILSAFE_RULE_MAX_MINUTES = 120
export const FAILSAFE_RULE_SUGGESTED = '5 đến 10'

/** Bảo trì: 0 (hủy) hoặc 1..480 phút; giao diện chỉ cho chọn các mốc dưới đây. */
export const FAILSAFE_MAINT_MAX_MINUTES = 480
export const FAILSAFE_MAINT_OPTIONS: readonly number[] = [15, 30, 60, 120, 240, 480]
export const FAILSAFE_MAINT_DEFAULT_MINUTES = 30

/** Trang Cài đặt mở thì hỏi trạng thái nhẹ theo chu kỳ này (ms); tab ẩn thì React Query tự dừng. */
export const FAILSAFE_STATUS_POLL_MS = 15_000

/** Số phút luật nằm trong miền máy chủ nhận ghi: 0 hoặc nguyên 3..120. */
export function isFailsafeRuleInDomain(minutes: number): boolean {
  return (
    Number.isInteger(minutes) &&
    (minutes === 0 || (minutes >= FAILSAFE_RULE_MIN_MINUTES && minutes <= FAILSAFE_RULE_MAX_MINUTES))
  )
}

/**
 * Ô nhập chữ (có thể dán/gõ bậy) → số nguyên không âm, hoặc `null` nếu không phải số nguyên thập phân thuần
 * ("", "5.5", "-1", "1e1", "abc" đều null). Cắt khoảng trắng hai đầu.
 */
export function parseFailsafeRuleText(text: string): number | null {
  const trimmed = text.trim()
  // Chỉ chữ số ASCII (\d không khớp chữ số full-width); quá 15 chữ số thì không còn biểu diễn chính xác ⇒ null.
  if (!/^\d{1,15}$/.test(trimmed)) return null
  return Number(trimmed)
}

/** Câu lỗi hiện ngay trên ô nhập, hoặc `null` nếu hợp lệ. */
export function validateFailsafeRuleText(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return 'Hãy nhập số phút (0 để tắt).'
  // Toàn chữ số nhưng quá lớn/ngoài miền ⇒ báo đúng miền, không báo "không phải số nguyên".
  if (!/^\d+$/.test(trimmed)) return 'Số phút phải là số nguyên không âm.'
  const value = parseFailsafeRuleText(trimmed)
  if (value === null || !isFailsafeRuleInDomain(value)) {
    const range = `0 (tắt) hoặc từ ${FAILSAFE_RULE_MIN_MINUTES} đến ${FAILSAFE_RULE_MAX_MINUTES}`
    return value === null || value > FAILSAFE_RULE_MAX_MINUTES
      ? `Số phút quá lớn, chỉ được nhập ${range}.`
      : `Số phút phải là ${range}.`
  }
  return null
}

/** "45 phút", "1 giờ", "1 giờ 15 phút". Âm/không hữu hạn ⇒ "0 phút". */
export function formatMinutesVi(minutes: number): string {
  const total = Number.isFinite(minutes) ? Math.max(0, Math.trunc(minutes)) : 0
  if (total < 60) return `${total} phút`
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`
}

/** Dòng đếm ngược bảo trì; `null` khi không có bảo trì. */
export function formatMaintCountdown(remainingMin: number): string | null {
  if (!Number.isFinite(remainingMin) || remainingMin <= 0) return null
  return `Đang bảo trì, còn ${formatMinutesVi(remainingMin)}`
}

export type FailsafeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

/** Trạng thái khoá định danh máy chủ (`keyState`) bằng chữ tiếng Việt. Chỉ có "none" | "ok"; giá trị lạ không đoán. */
export function keyStateInfo(keyState: string): { label: string; hint: string; tone: FailsafeTone } {
  if (keyState === 'ok') {
    return {
      label: 'Khóa định danh máy chủ đã sẵn sàng',
      hint: 'Máy chủ dùng khóa này để ký tín hiệu gửi cho máy trạm.',
      tone: 'success',
    }
  }
  if (keyState === 'none') {
    return {
      label: 'Chưa có khóa định danh máy chủ',
      hint: 'Khóa được tạo tự động khi bật tính năng lần đầu.',
      tone: 'neutral',
    }
  }
  return {
    label: 'Không xác định được trạng thái khóa',
    hint: 'Máy chủ trả về giá trị chưa biết. Hãy cập nhật giao diện web hoặc Server cho khớp phiên bản.',
    tone: 'warning',
  }
}

/** "3/10 máy hỗ trợ". */
export function clientSupportText(capable: number, total: number): string {
  return `${capable}/${total} máy hỗ trợ`
}

/** Số máy đang kết nối nhưng phiên bản cũ nên KHÔNG tự khởi động lại được (không âm). */
export function unsupportedClientCount(capable: number, total: number): number {
  return Math.max(0, total - capable)
}

function toInt(value: unknown, fallback = 0): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : fallback
}

/** Máy chủ có thể trả số dạng chuỗi hoặc thiếu trường ⇒ chuẩn về đúng kiểu để giao diện không vỡ. */
export function normalizeFailsafeStatus(raw: unknown): FailsafeStatus {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    ruleMin: Math.max(0, toInt(r.ruleMin)),
    maintRemainingMin: Math.max(0, toInt(r.maintRemainingMin)),
    keyState: typeof r.keyState === 'string' ? r.keyState : '',
    kid: typeof r.kid === 'string' ? r.kid : '',
    capableClients: Math.max(0, toInt(r.capableClients)),
    totalClients: Math.max(0, toInt(r.totalClients)),
    minClientVersion: typeof r.minClientVersion === 'string' ? r.minClientVersion : '',
  }
}

/** Số phút luật trong thân `GET /settings/client-runtime`; thiếu/không phải số (máy chủ cũ) ⇒ `undefined`. */
export function ruleFromClientRuntime(data: { failsafeResetMinutes?: unknown } | null | undefined): number | undefined {
  const value = data?.failsafeResetMinutes
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Số phút máy chủ đã lưu theo thân trả về của PUT; thân không có trường này thì tin giá trị vừa gửi. */
export function savedRuleOrRequested(data: { failsafeResetMinutes?: unknown } | null | undefined, requested: number): number {
  return ruleFromClientRuntime(data) ?? requested
}

/** Các hậu quả hiện trong hộp xác nhận khi bật luật (> 0). */
export function failsafeEnableConsequences(minutes: number): string[] {
  return [
    `Máy trạm đang có phiên mà quá ${minutes} phút không nhận được tín hiệu hợp lệ từ máy chủ sẽ tự khởi động lại.`,
    'Chỉ áp dụng cho máy đang có phiên. Không áp dụng cho máy đang chờ và tài khoản quản trị.',
    `Muốn dừng máy chủ lâu hơn ${minutes} phút phải bấm “Bảo trì” trước, nếu không các máy đang chơi sẽ tự khởi động lại.`,
    'Chỉ máy trạm đã cập nhật phần mềm mới áp dụng được; máy chưa cập nhật không bị ảnh hưởng.',
  ]
}

/** Kết quả bấm Bảo trì / Hủy bảo trì → thông điệp + màu toast. `rule_off` không phải lỗi (HTTP 200, applied=false). */
export function maintenanceOutcome(
  result: FailsafeMaintenanceResult,
  requestedMinutes: number,
): { tone: 'success' | 'warning' | 'info'; message: string } {
  // Máy chủ thật khi chưa có khóa trả `applied: true` + `note: "no_key"` + `sent = 0`: bảo trì đã ghi trong chính sách của
  // máy chủ nhưng KHÔNG gửi tin nào cho máy trạm ⇒ phải kiểm TRƯỚC `applied`, không được báo thành công.
  if (result.note === 'no_key') {
    return {
      tone: 'warning',
      message:
        requestedMinutes === 0
          ? 'Máy chủ đã ghi nhận hủy bảo trì nhưng chưa có khóa định danh nên chưa gửi được tới máy trạm.'
          : 'Bảo trì đã được ghi nhận trên máy chủ nhưng máy chủ chưa có khóa định danh nên chưa gửi được tới máy trạm.',
    }
  }
  if (!result.applied) {
    if (result.note === 'rule_off') {
      return { tone: 'warning', message: 'Chưa bật tính năng, bảo trì chưa có tác dụng.' }
    }
    return { tone: 'warning', message: 'Máy chủ chưa áp dụng bảo trì.' }
  }
  const base =
    requestedMinutes === 0 || result.maintRemainingMin <= 0
      ? 'Đã hủy bảo trì.'
      : `Đã bật bảo trì ${formatMinutesVi(result.maintRemainingMin)}.`
  if (result.failed > 0) {
    return {
      tone: 'warning',
      message: `${base} ${result.failed} máy chưa nhận được ngay, sẽ nhận ở lần gửi kế tiếp.`,
    }
  }
  return { tone: 'success', message: base }
}

/** Lấy mã lỗi ngắn (`error` hoặc `code`) từ thân phản hồi lỗi của máy chủ, nếu có. */
export function failsafeErrorCode(details: unknown): string | undefined {
  if (!details || typeof details !== 'object') return undefined
  const d = details as Record<string, unknown>
  if (typeof d.error === 'string' && d.error) return d.error
  if (typeof d.code === 'string' && d.code) return d.code
  return undefined
}

/** Lỗi API → câu tiếng Việt dễ hiểu. Mã lạ ⇒ giữ thông điệp gốc của máy chủ. */
export function failsafeErrorMessage(error: { message: string; details?: unknown }): string {
  const code = failsafeErrorCode(error.details)
  if (code === 'FAILSAFE_KEY_ERROR') {
    return 'Không lưu được khóa định danh máy chủ vào cơ sở dữ liệu nên chưa bật tính năng. Hãy thử lại; nếu vẫn lỗi, kiểm tra cơ sở dữ liệu của máy chủ.'
  }
  if (code === 'INVALID_FAILSAFE_RESET_MIN') {
    return `Số phút phải là 0 (tắt) hoặc từ ${FAILSAFE_RULE_MIN_MINUTES} đến ${FAILSAFE_RULE_MAX_MINUTES}.`
  }
  if (code === 'INVALID_MINUTES') {
    return `Số phút bảo trì phải từ 0 đến ${FAILSAFE_MAINT_MAX_MINUTES}.`
  }
  if (/forbidden/i.test(error.message)) return 'Chỉ quản trị viên được đổi cấu hình này.'
  return error.message
}
