// task sound-web S1/T1 — "tin nào ⇒ cue nào". HÀM THUẦN (không import react/zustand/AudioContext) để `node --test`
// chạy được. Luật theo `type` chứ KHÔNG theo severity (thiết kế P3), trừ `critical` luôn ra `alert`/`critical`.
// Nguồn: handoff/HANDOFF_sound-web-S1-S3.md mục 4.2 + 4.4.
import type { OperationNotification } from '../../api/notifications'
import type { SoundCue, SoundSeverity, SoundVariant } from './soundCues.ts'

export type ResolvedCue = {
  cue: SoundCue
  variant: SoundVariant
  /**
   * Severity của tin (`chat.message` không có ⇒ `attention`). Gói `beep` và bước bíp dự phòng chọn SỐ TIẾNG theo severity
   * như bản cũ: `workstation_warning` có cả `urgent` lẫn `attention` mà chung một cue `alert`, chỉ cue thì không biết
   * kêu 1 hay 2 tiếng.
   */
  severity: SoundSeverity
}

/** Chỉ phần prefs mà resolver cần (giữ resolver không phụ thuộc cả `SoundPrefs`). */
export type CueResolverPrefs = { bookingInfo: boolean }

const BOOKING_ALWAYS = new Set(['online_booking_wait_approval'])
/** Đơn đã xác nhận / đã huỷ: cờ con `bookingInfo` của cue `booking` (mặc định tắt). */
const BOOKING_INFO = new Set(['online_booking_confirmed', 'online_booking_cancelled'])
const ALERT_TYPES = new Set([
  'workstation_warning',
  'workstation_mass_disconnect',
  'qr_payment_failed',
  'qr_no_signal',
  // user chốt 2026-12-24: tin tiền GIỮ ở cue `alert` (mặc định tắt) — không đưa vào nhóm Cơ bản.
  'charge_request',
  'online_booking_money_anomaly',
  'online_booking_deposit_kept',
])

function isSeverity(value: unknown): value is SoundSeverity {
  return value === 'info' || value === 'attention' || value === 'urgent' || value === 'critical'
}

/** `critical` (mất tiền) ưu tiên hơn mọi dòng; `type` khác chưa ánh xạ thì chỉ `attention`/`urgent` mới kêu (giữ hành vi cũ). */
export function resolveNotificationCue(
  n: Pick<OperationNotification, 'type' | 'severity' | 'meta'>,
  prefs: CueResolverPrefs = { bookingInfo: false },
): ResolvedCue | null {
  const severity: SoundSeverity = isSeverity(n.severity) ? n.severity : 'attention'

  if (severity === 'critical') return { cue: 'alert', variant: 'critical', severity }

  const type = n.type
  if (type === 'service_request') {
    // Server cũ không gửi `meta` ⇒ `service_order`.
    const isCombo = n.meta?.orderKind === 'combo'
    return { cue: isCombo ? 'combo_order' : 'service_order', variant: 'normal', severity }
  }
  if (type === 'service_debit') return { cue: 'service_debt', variant: 'normal', severity }
  if (type === 'client_message') return { cue: 'chat', variant: 'normal', severity }
  if (BOOKING_ALWAYS.has(type)) return { cue: 'booking', variant: 'normal', severity }
  if (BOOKING_INFO.has(type)) {
    return prefs.bookingInfo ? { cue: 'booking', variant: 'normal', severity } : null
  }
  if (ALERT_TYPES.has(type)) return { cue: 'alert', variant: 'normal', severity }

  // Loại chưa ánh xạ: giữ hành vi cũ "từ Cần để ý trở lên đều kêu". `info` (kể cả `workstation_offline` — việc của S2) ⇒ im.
  if (severity === 'attention' || severity === 'urgent') return { cue: 'alert', variant: 'normal', severity }
  return null
}

/**
 * WS `chat.message`: `data.dir` là SỐ — enum `Dir { StaffToClient = 1, ClientToStaff = 2 }`
 * (ServerSide_ai/core/chat/chat_types.h:18; phát ở FNetHttp/ChatBridge.cpp:445-453). `dir === 2` ⇒ khách gửi cho thu ngân ⇒ `chat`
 * (mọi `kind`: chat / cash_request / online_request / order_check). `dir === 1`, thiếu, hoặc chuỗi `'in'` (premise cũ sai) ⇒ null.
 */
export function resolveChatCue(data: unknown): ResolvedCue | null {
  if (!data || typeof data !== 'object') return null
  const dir = (data as { dir?: unknown }).dir
  if (dir !== 2) return null
  return { cue: 'chat', variant: 'normal', severity: 'attention' }
}

/**
 * Cổng `count` (P4): sự kiện `updated` chỉ coi là "lần xảy ra mới" khi `count` TĂNG so với bản đã biết.
 * Không biết bản cũ (vừa reconnect/tải lại) ⇒ KHÔNG kêu (tránh bão sau `hello`). `count` không đổi (ack/claim/resolve do
 * thu ngân khác bấm) ⇒ không kêu. Server tăng `count` ở MỌI nhánh gộp (NotificationStore.cpp:224).
 */
export function shouldSoundOnUpdate(
  prevCount: number | undefined,
  n: Pick<OperationNotification, 'count'>,
): boolean {
  if (prevCount === undefined) return false
  if (typeof n.count !== 'number' || !Number.isFinite(n.count)) return false
  return n.count > prevCount
}

/**
 * Bảng `id → count` đã thấy (đặt trong `useRef` của provider). Cắt bớt khi vượt `limit` (xoá các mục cũ nhất theo thứ tự chèn)
 * để không phình vô hạn. `hello` ⇒ `clear()` (sau reconnect các id được nạp lại).
 */
export function createCountTracker(limit = 2000) {
  const map = new Map<string, number>()
  return {
    get(id: string): number | undefined {
      return map.get(id)
    },
    set(id: string, count: number) {
      // Xoá rồi chèn lại để id vừa hoạt động nằm cuối (cũ nhất bị cắt trước).
      map.delete(id)
      map.set(id, count)
      while (map.size > limit) {
        const oldest = map.keys().next()
        if (oldest.done) break
        map.delete(oldest.value)
      }
    },
    clear() {
      map.clear()
    },
    get size() {
      return map.size
    },
  }
}

export type CountTracker = ReturnType<typeof createCountTracker>
