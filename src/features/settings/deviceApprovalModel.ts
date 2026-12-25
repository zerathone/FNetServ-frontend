import type { DeviceAction, WebDevice } from '../../api/devices'

/** task device-approval-fe — phần thuần (không React) của màn duyệt thiết bị + thông báo trang đăng nhập. */

// ===== Trang đăng nhập: 5 mã máy chủ trả khi bật duyệt thiết bị (đọc từ ApiError.message) =====
const LOGIN_DEVICE_MESSAGES: Record<string, string> = {
  device_pending: 'Thiết bị này đang chờ quản trị viên chấp nhận. Sau khi được chấp nhận, bấm Đăng nhập lại.',
  device_blocked: 'Thiết bị này đã bị quản trị viên từ chối. Liên hệ quản trị viên.',
  device_required: 'Không đọc được mã thiết bị của trình duyệt. Tải lại trang rồi thử lại.',
  device_queue_full: 'Có quá nhiều thiết bị đang chờ duyệt. Nhờ quản trị viên xử lý danh sách chờ.',
  device_check_failed: 'Không kiểm tra được thiết bị. Thử lại sau ít phút.',
}

/** Mã thiết bị ⇒ câu tiếng Việt; mã khác ⇒ null (nơi gọi giữ hành vi cũ, in nguyên thông điệp). */
export function describeLoginDeviceError(message: string): string | null {
  return LOGIN_DEVICE_MESSAGES[message.trim()] ?? null
}

/** `device_pending` là trạng thái chờ (không phải lỗi mật khẩu) ⇒ hiện giọng thông tin thay vì đỏ lỗi. */
export function isDevicePendingMessage(message: string): boolean {
  return message.trim() === 'device_pending'
}

// ===== Màn quản trị =====
export const DEVICE_NAME_MAX = 100

/** Tên 1–100 ký tự, không chứa `'` và `\` (máy chủ cũng kiểm lại). Trả câu lỗi hoặc null nếu hợp lệ. */
export function validateDeviceName(raw: string): string | null {
  const name = raw.trim()
  if (name.length === 0) return 'Nhập tên thiết bị.'
  if (name.length > DEVICE_NAME_MAX) return `Tên thiết bị tối đa ${DEVICE_NAME_MAX} ký tự.`
  if (/['\\]/.test(name)) return 'Tên thiết bị không được chứa dấu nháy đơn (\') hoặc dấu gạch chéo ngược (\\).'
  return null
}

export function limitReachedText(maxApproved: number): string {
  return `Đã đủ ${maxApproved} thiết bị được duyệt. Thu hồi bớt một thiết bị để chấp nhận thiết bị mới.`
}

/** Mã lỗi máy chủ ⇒ câu tiếng Việt. Mã lạ ⇒ in nguyên thông điệp (không nuốt lỗi). */
export function describeDeviceError(message: string, maxApproved?: number, context?: 'enable'): string {
  switch (message.trim()) {
    case 'device_limit_reached':
      if (context === 'enable') {
        const full = maxApproved ? `Đã đủ ${maxApproved} thiết bị được duyệt` : 'Đã đủ số thiết bị được duyệt'
        return `${full} nên chưa thể tự duyệt máy này để bật tính năng. Thu hồi bớt một thiết bị, hoặc bật từ máy chủ.`
      }
      return maxApproved
        ? limitReachedText(maxApproved)
        : 'Đã đủ số thiết bị được duyệt. Thu hồi bớt một thiết bị để chấp nhận thiết bị mới.'
    case 'cannot_target_current':
      return 'Không thể đăng xuất hoặc thu hồi thiết bị bạn đang dùng. Hãy dùng nút Đăng xuất thông thường.'
    case 'invalid_state':
      return 'Trạng thái thiết bị vừa thay đổi (có thể quản trị viên khác đã xử lý). Danh sách đã được làm mới.'
    case 'not_found':
      return 'Thiết bị không còn trong danh sách (có thể đã bị thu hồi).'
    case 'invalid_name':
      return 'Tên thiết bị không hợp lệ: 1 đến 100 ký tự, không chứa dấu nháy đơn hoặc dấu gạch chéo ngược.'
    case 'save_failed':
      return 'Máy chủ không lưu được thay đổi. Thử lại.'
    case 'db_error':
      return 'Máy chủ gặp lỗi cơ sở dữ liệu. Thử lại sau ít phút.'
    case 'forbidden':
      return 'Chỉ quản trị viên được quản lý thiết bị.'
    default:
      return message
  }
}

/** Chờ duyệt lên đầu ⇒ đang trực tuyến ⇒ lần thấy gần nhất giảm dần (chuỗi giờ máy chủ so sánh được theo chữ). */
export function sortDevices(devices: readonly WebDevice[]): WebDevice[] {
  const rank = (d: WebDevice) => (d.status === 0 ? 0 : d.sessionCount > 0 ? 1 : 2)
  return [...devices].sort((a, b) => {
    const byRank = rank(a) - rank(b)
    if (byRank !== 0) return byRank
    const seenA = a.lastSeenAt ?? ''
    const seenB = b.lastSeenAt ?? ''
    if (seenA !== seenB) return seenA < seenB ? 1 : -1
    return b.id - a.id
  })
}

export type ConfirmableAction = Exclude<DeviceAction, 'approve'>

export function confirmTitle(action: ConfirmableAction, name: string): string {
  switch (action) {
    case 'reject':
      return `Từ chối thiết bị “${name}”?`
    case 'signout':
      return `Đăng xuất thiết bị “${name}”?`
    case 'revoke':
      return `Thu hồi thiết bị “${name}”?`
  }
}

export function confirmConsequences(action: ConfirmableAction, device: WebDevice): string[] {
  switch (action) {
    case 'reject':
      return [
        'Thiết bị bị chặn, không đăng nhập được cho tới khi bạn bấm Chấp nhận lại.',
        'Người dùng trên máy này sẽ thấy thông báo thiết bị đã bị từ chối.',
      ]
    case 'signout':
      return [
        'Mọi phiên đang đăng nhập trên thiết bị này bị đăng xuất ngay.',
        'Thiết bị vẫn được tin cậy: lần đăng nhập sau không cần duyệt lại.',
      ]
    case 'revoke':
      return device.status === 2
        ? ['Thiết bị bị xóa khỏi danh sách.', 'Lần đăng nhập sau máy này phải xin duyệt lại.']
        : [
            'Máy này sẽ bị đăng xuất và phải xin duyệt lại.',
            'Suất thiết bị được duyệt của máy này được giải phóng cho thiết bị khác.',
          ]
  }
}

export function confirmLabel(action: ConfirmableAction, device: WebDevice): string {
  if (action === 'reject') return 'Từ chối'
  if (action === 'signout') return 'Đăng xuất thiết bị'
  return device.status === 2 ? 'Xóa thiết bị' : 'Thu hồi'
}

export const SIGNOUT_CURRENT_HINT = 'Dùng nút Đăng xuất thường'
