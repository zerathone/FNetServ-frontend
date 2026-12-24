// task sound-web S6 — tiếng `reserved_in_use` (máy đặt trước đang có người dùng) kêu từ MỌI trang. MODULE THUẦN (đồng hồ được tiêm
// vào) để `node --test` chạy được. Nguồn tín hiệu là danh sách `findOccupiedBookingAlerts` (đã có cho nút ở trang Máy trạm);
// tiếng bắt MỘT LẦN khi một cảnh báo MỚI xuất hiện, khoá `bookId + pc + occupant` (đúng khoá `sameAlerts` của hook cũ).
import type { OccupiedBookingAlert } from '../workstations/bookingOccupiedModel.ts'

/** Cảnh báo biến mất rồi hiện lại trong khoảng này (nhấp nháy do dữ liệu chập chờn) KHÔNG coi là cảnh báo mới. */
export const OCCUPIED_FORGET_MS = 60_000

type AlertKeyParts = Pick<OccupiedBookingAlert, 'bookId' | 'pc' | 'occupant'>

export function occupiedAlertKey(alert: AlertKeyParts): string {
  return `${alert.bookId}|${alert.pc.toLowerCase()}|${alert.occupant}`
}

/**
 * Có cần theo dõi (poll) đơn đặt máy ở mức toàn cục không? CHỈ khi đã đăng nhập, âm thanh hiệu lực đang bật (gồm cổng `output`)
 * VÀ cue `reserved_in_use` đang bật. Không bật ⇒ không thêm truy vấn nào so với trước S6.
 */
export function occupiedSoundActive(input: { hasToken: boolean; effectiveEnabled: boolean; cueEnabled: boolean }): boolean {
  return input.hasToken && input.effectiveEnabled && input.cueEnabled
}

export type OccupiedAlertTracker = {
  /**
   * Gọi mỗi lần có danh sách cảnh báo MỚI TÍNH từ dữ liệu đã tải đủ. Trả các cảnh báo vừa xuất hiện (cần kêu).
   * Lần gọi ĐẦU TIÊN chỉ ghi nhận hiện trạng (không kêu): đang mở máy/vừa bật tiếng mà đã có cảnh báo cũ thì thu ngân đã thấy nút
   * ở trang Máy trạm; kêu ngay lúc khởi động sẽ gây ồn mỗi lần tải lại trang.
   */
  observe(alerts: readonly AlertKeyParts[], nowMs: number): AlertKeyParts[]
  /** Quên hết (tắt cue / đăng xuất): bật lại sẽ ghi nhận hiện trạng như lần đầu. */
  reset(): void
}

export function createOccupiedAlertTracker(forgetMs: number = OCCUPIED_FORGET_MS): OccupiedAlertTracker {
  // key → thời điểm bắt đầu vắng mặt (undefined = đang hiện diện)
  const known = new Map<string, { missingSince: number | undefined }>()
  let initialized = false

  return {
    observe(alerts, nowMs) {
      const present = new Set<string>()
      const fresh: AlertKeyParts[] = []
      for (const alert of alerts) {
        const key = occupiedAlertKey(alert)
        if (present.has(key)) continue
        present.add(key)
        const entry = known.get(key)
        const wasPresent = entry !== undefined && (entry.missingSince === undefined || nowMs - entry.missingSince < forgetMs)
        if (!wasPresent && initialized) fresh.push(alert)
        known.set(key, { missingSince: undefined })
      }
      for (const [key, entry] of known) {
        if (present.has(key)) continue
        if (entry.missingSince === undefined) entry.missingSince = nowMs
        else if (nowMs - entry.missingSince >= forgetMs) known.delete(key)
      }
      initialized = true
      return fresh
    },

    reset() {
      known.clear()
      initialized = false
    },
  }
}
