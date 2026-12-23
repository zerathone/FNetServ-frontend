import { apiPost } from './client'

// task session-lock-fe — Tạm khóa phiên (hợp đồng: handoff/HANDOFF_session-lock-BE.md mục 4).
// Lỗi nghiệp vụ đi qua `ApiError.code` (HTTP 200 + status "0"): LOCK_NOT_SUPPORTED, INVALID_PASSWORD, UNLOCK_KICKED,
// UNLOCK_BUSY, BAD_REQUEST. KHÔNG dùng 401 cho sai mật khẩu (client.ts sẽ logout cả phiên).

export type LockSessionResult = {
  locked: boolean
  /** false = phiên đã khóa từ trước (idempotent, không ghi nhật ký thêm). */
  changed: boolean
  /** "YYYY-MM-DD HH:MM:SS" — giờ máy chủ. */
  lockedAt: string
}

export type UnlockSessionResult = {
  unlocked: boolean
  wasLocked: boolean
  lockedAt: string | null
}

/** Khóa phiên ở máy chủ. Chỉ khi thành công web mới được khóa giao diện. */
export function lockSession() {
  return apiPost<LockSessionResult, Record<string, never>>('/session/lock', {})
}

/**
 * Mở khóa bằng mật khẩu của chính nhân viên đang đăng nhập (máy chủ lấy tên đăng nhập từ phiên, không nhận từ body).
 * Mật khẩu CHỈ đi qua tham số này: không lưu store/storage, không log.
 */
export function unlockSession(password: string) {
  return apiPost<UnlockSessionResult, { password: string }>('/session/unlock', { password })
}
