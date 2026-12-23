import type { Booking } from '../../api/onlineBooking'
import type { WorkstationRuntime } from '../../api/workstations'

// Cảnh báo "Máy đặt trước đang dùng" trên trang Máy trạm (user chốt 2026-12-23): đơn đặt máy ĐÃ DUYỆT mà tới gần giờ chủ đơn
// được vào máy, máy VẪN có người khác đang dùng. Server không đá phiên đang chơi (DESIGN_ONLINE_BOOKING §12.7 R1, rủi ro
// đã chấp nhận) nên đây là chỗ duy nhất nhân viên được nhắc để kịp đổi máy cho chủ đơn hoặc xử lý người đang ngồi.
// Model THUẦN (không React, không gọi mạng) để kiểm bằng node --test; import kiểu thôi.

/** Báo trước bấy nhiêu phút so với mốc SỚM NHẤT chủ đơn vào được máy (giờ bắt đầu − vào sớm). Một hằng duy nhất. */
export const OCCUPIED_ALERT_LEAD_MIN = 15

/** Server cũ không trả `earlyLoginMin`: dùng 60 — đúng giá trị server tự dùng khi dòng cấu hình thiếu / hỏng. */
export const DEFAULT_EARLY_LOGIN_MIN = 60

const MS_PER_MIN = 60_000

export type OccupiedBookingAlert = {
  bookId: number
  bookCode: string
  pc: string
  /** Tên tài khoản chủ đơn. */
  member: string
  fromMs: number
  toMs: number
  /** Mốc bắt đầu báo = giờ bắt đầu − vào sớm − OCCUPIED_ALERT_LEAD_MIN. */
  alertFromMs: number
  /** Người đang ngồi máy ("Admin" khi userId = 0). */
  occupant: string
}

/** Mốc bắt đầu báo cho một đơn. */
export function occupiedAlertStartMs(fromMs: number, earlyLoginMin: number): number {
  return fromMs - (Math.max(0, earlyLoginMin) + OCCUPIED_ALERT_LEAD_MIN) * MS_PER_MIN
}

/**
 * Các đơn cần báo, sắp theo giờ bắt đầu tăng dần.
 *  - Chỉ đơn `confirmed` (chủ đơn chưa vào máy; `in_use` = đã vào, hết đơn là rời danh sách tự nhiên).
 *  - Trong cửa sổ [alertFrom, to): kéo dài qua giờ bắt đầu cho tới khi máy trống / đơn đổi trạng thái (no_show, huỷ, đổi máy).
 *  - Máy có phiên của người KHÁC chủ đơn. Người đang dùng dự kiến hết TRƯỚC giờ bắt đầu (hội viên còn ít giờ) thì không báo;
 *    không biết giờ hết (vãng lai trả sau, admin) thì báo — cùng quy tắc `bookingAttention` ở trang Lịch theo máy.
 * `nowMs` và `serverTimeMs` cùng quy về GIỜ MÁY CHỦ (serverTimeMs = giờ server lúc chụp danh sách máy; thời gian còn lại
 * của phiên tính từ mốc đó).
 */
export function findOccupiedBookingAlerts(
  bookings: readonly Booking[],
  machines: readonly WorkstationRuntime[],
  earlyLoginMin: number,
  nowMs: number,
  serverTimeMs: number,
): OccupiedBookingAlert[] {
  const byPc = new Map(machines.map((machine) => [machine.hostName.toLowerCase(), machine]))
  const alerts: OccupiedBookingAlert[] = []
  for (const booking of bookings) {
    if (booking.status !== 'confirmed') continue
    const fromMs = Date.parse(booking.from)
    const toMs = Date.parse(booking.to)
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) continue
    const alertFromMs = occupiedAlertStartMs(fromMs, earlyLoginMin)
    if (nowMs < alertFromMs || nowMs >= toMs) continue

    const machine = byPc.get(booking.pc.toLowerCase())
    const session = machine?.session
    if (!machine || !session) continue
    // Chính chủ đơn đang ngồi (đơn chưa kịp đổi sang in_use) thì không phải "bị chiếm".
    if (machine.userName && machine.userName.toLowerCase() === booking.member.username.toLowerCase()) continue
    if (session.remainingSeconds != null && serverTimeMs + session.remainingSeconds * 1000 <= fromMs) continue

    alerts.push({
      bookId: booking.bookId,
      bookCode: booking.bookCode,
      pc: booking.pc,
      member: booking.member.username,
      fromMs,
      toMs,
      alertFromMs,
      occupant: machine.userId === 0 ? 'Admin' : machine.userName || 'Người dùng khác',
    })
  }
  return alerts.sort((a, b) => a.fromMs - b.fromMs || a.pc.localeCompare(b.pc))
}
