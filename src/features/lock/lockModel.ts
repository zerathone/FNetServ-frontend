// task session-lock-fe — phần thuần (không React, không store) của tính năng Tạm khóa: phân loại lỗi + định dạng.
import { ApiError } from '../../api/client'
import type { ShiftIntakePending } from '../../api/shift'

/** Khóa quá ngần này phút mà còn đơn chờ duyệt ⇒ đổi màu cảnh báo (chỉ nhắc, không tự làm gì — design S4). */
export const LOCK_WARN_MINUTES = 30

/** Server cũ chưa có route: Poco trả 404/501 (HttpServ.cpp), hoặc server mới nhưng không hỗ trợ ⇒ LOCK_NOT_SUPPORTED. */
export function isLockUnsupported(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  return error.httpStatus === 404 || error.httpStatus === 501 || error.code === 'LOCK_NOT_SUPPORTED'
}

/** Thông điệp ngắn của lỗi khi KHÓA (để ghép "Không khóa được: …"). Lỗi mạng của fetch ("Failed to fetch") đổi sang tiếng Việt. */
export function lockErrorText(error: unknown): string {
  if (error instanceof ApiError) return error.message || 'máy chủ từ chối'
  return 'không kết nối được máy chủ'
}

export type UnlockFailure =
  /** Sai mật khẩu; `lastAttempt` = lần sai thứ 4 (còn đúng 1 lần nữa là bị đá). */
  | { kind: 'wrong'; lastAttempt: boolean }
  /** Lần sai thứ 5: máy chủ đã xoá phiên. `message` là câu của máy chủ. */
  | { kind: 'kicked'; message: string }
  /** Máy chủ đang kiểm tra yêu cầu khác của phiên này. */
  | { kind: 'busy'; retryAfterSec: number }
  | { kind: 'empty' }
  /** 401: client.ts đã logout() — màn hình khóa sẽ tự biến mất. */
  | { kind: 'session-dead' }
  /** Lỗi mạng / 5xx / mã lạ ⇒ GIỮ KHÓA. */
  | { kind: 'network' }

function detailsRecord(error: ApiError): Record<string, unknown> {
  const details = error.details
  return details !== null && typeof details === 'object' ? (details as Record<string, unknown>) : {}
}

export function classifyUnlockError(error: unknown): UnlockFailure {
  if (!(error instanceof ApiError)) return { kind: 'network' }
  if (error.httpStatus === 401) return { kind: 'session-dead' }
  switch (error.code) {
    case 'INVALID_PASSWORD':
      return { kind: 'wrong', lastAttempt: detailsRecord(error).lastAttempt === true }
    case 'UNLOCK_KICKED':
      return {
        kind: 'kicked',
        message:
          error.message ||
          'Sai mật khẩu 5 lần, phiên đã đăng xuất. Ca làm việc vẫn mở — đăng nhập lại để tiếp tục',
      }
    case 'UNLOCK_BUSY': {
      const raw = Number(detailsRecord(error).retryAfter)
      const retryAfterSec = Number.isFinite(raw) && raw >= 1 ? Math.min(Math.ceil(raw), 5) : 1
      return { kind: 'busy', retryAfterSec }
    }
    case 'BAD_REQUEST':
      return { kind: 'empty' }
    default:
      // gồm cả LOCK_NOT_SUPPORTED lúc mở khóa: không có đường nào khác ⇒ giữ khóa, báo như mất kết nối.
      return { kind: 'network' }
  }
}

/** "2026-12-23 10:02:15" -> "10:02" (cắt chuỗi, KHÔNG đổi múi giờ). Sai định dạng ⇒ null. */
export function lockedAtClock(lockedAt: string | null): string | null {
  if (!lockedAt) return null
  const m = /[ T](\d{2}):(\d{2})/.exec(lockedAt)
  return m ? `${m[1]}:${m[2]}` : null
}

/** Tổng số đơn đang chờ duyệt (đơn món chính + combo + đơn QR đã trả chưa xác nhận). Chỉ lấy SỐ, không lấy dữ liệu đơn. */
export function pendingOrderTotal(pending: ShiftIntakePending | null | undefined): number {
  if (!pending) return 0
  const sum = (Number(pending.service) || 0) + (Number(pending.combo) || 0) + (Number(pending.qrPaid) || 0)
  return sum > 0 ? sum : 0
}
