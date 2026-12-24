// task sound-web S2 — tiếng `login` / `shutdown` từ WS `workstation.update`. MODULE THUẦN (không react/zustand/AudioContext/đồng hồ thật:
// `nowMs` được tiêm vào) để `node --test` chạy được. Nguồn: ARCHITECT/DESIGN_NOTIFICATION_SOUNDS.md mục 3.3 + 5.6; handoff
// HANDOFF_sound-frontend-S2-S6-S7.md.
//
// ĐÃ ĐỌC code server (Listener.cpp / WebSocketManager.cpp, 2026-12-24) — payload thật của `workstation.update`:
//   { event: "connect"|"disconnect"|"warning"|"time"|"pause"|..., workstation: { hostName, ip, status, userId, userGroupType,
//     machineGroupId, flagMask } }   (`status`: 0 INIT_INFO, 1 AVAILABLE, 2 DISCONNECT, 3 ONLINE, 4 WARNING).
// `connect` được phát ở NHIỀU chỗ: máy về AVAILABLE (OnMsgAvailable, cả khi khách đăng xuất / reconnect), khách vào ONLINE
// (OnMsgOnline — cả khi máy NỐI LẠI phiên cũ sau rớt mạng, `bChangeStatus=false`), REST mở phiên… ⇒ chỉ cái TÊN sự kiện không đủ;
// phải so TRẠNG THÁI trước/sau theo `hostName`:
//   • login  = AVAILABLE(1) → ONLINE(3). (DISCONNECT/WARNING → ONLINE là máy NỐI LẠI phiên cũ, KHÔNG phải khách mới.)
//   • tắt máy = (AVAILABLE|ONLINE) → DISCONNECT(2), rồi xác nhận sau SHUTDOWN_CONFIRM_MS mà máy KHÔNG chuyển WARNING (server ping
//     máy 5 s sau khi TCP đóng; máy còn bật ⇒ phát `warning` status 4 ⇒ đó là rớt mạng, việc của cue `alert`, không phải "tắt máy").
// GIỚI HẠN đã biết: payload không cho biết AI mở phiên ⇒ nhân viên mở máy hộ khách (AVAILABLE→ONLINE) cũng kêu `login`.

export const WS_STATUS_INIT = 0
export const WS_STATUS_AVAILABLE = 1
export const WS_STATUS_DISCONNECT = 2
export const WS_STATUS_ONLINE = 3
export const WS_STATUS_WARNING = 4

/** Chờ chừng này sau khi TCP đóng (server ping sau 5 s) rồi mới kêu `shutdown`; có `warning` trong khoảng này ⇒ huỷ. */
export const SHUTDOWN_CONFIRM_MS = 8000

export type WorkstationUpdate = {
  event: string
  hostName: string
  status: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Payload WS `workstation.update` ⇒ phần cần dùng; sai hình ⇒ null (bỏ qua, không ném lỗi). */
export function parseWorkstationUpdate(data: unknown): WorkstationUpdate | null {
  if (!isRecord(data) || !isRecord(data.workstation)) return null
  const { hostName, status } = data.workstation
  if (typeof hostName !== 'string' || hostName.trim() === '') return null
  if (typeof status !== 'number' || !Number.isFinite(status)) return null
  return { event: typeof data.event === 'string' ? data.event : '', hostName: hostName.trim(), status }
}

function hostKey(hostName: string): string {
  return hostName.trim().toLowerCase()
}

export type WorkstationSoundTracker = {
  /** Điền trạng thái nền từ ảnh chụp (`/workstations/runtime`) cho máy CHƯA biết; không ghi đè trạng thái đã thấy qua WS. */
  seed(items: Iterable<{ hostName: string; status: number }>): void
  /** Xử lý một `workstation.update`. `login: true` ⇒ phải kêu `login`. Có thể đặt một ca `shutdown` chờ xác nhận. */
  observe(update: WorkstationUpdate, nowMs: number): { login: boolean }
  /**
   * Các máy `shutdown` đã chờ đủ và vẫn còn DISCONNECT, không có cảnh báo `workstation_warning` đang mở. Mỗi ca chỉ trả một lần.
   */
  collectDueShutdowns(nowMs: number, hasActiveWarning: (hostName: string) => boolean): string[]
  /** Số ca `shutdown` đang chờ xác nhận (để provider biết có cần hẹn giờ không). */
  pendingCount(): number
  /** Quên hết (WS `hello`: sau reconnect trạng thái được nạp lại). */
  clear(): void
}

export function createWorkstationSoundTracker(): WorkstationSoundTracker {
  const statuses = new Map<string, number>()
  const pending = new Map<string, { hostName: string; dueMs: number }>()

  return {
    seed(items) {
      for (const item of items) {
        if (typeof item.hostName !== 'string' || typeof item.status !== 'number' || !Number.isFinite(item.status)) continue
        const key = hostKey(item.hostName)
        if (key !== '' && !statuses.has(key)) statuses.set(key, item.status)
      }
    },

    observe(update, nowMs) {
      const key = hostKey(update.hostName)
      const previous = statuses.get(key)
      statuses.set(key, update.status)
      // Máy không còn DISCONNECT (nối lại / chuyển WARNING = còn bật) ⇒ huỷ ca `shutdown` đang chờ.
      if (update.status !== WS_STATUS_DISCONNECT) pending.delete(key)

      // Chưa biết trạng thái trước (vừa mở trang / sau hello, chưa seed) ⇒ chỉ ghi nhận, KHÔNG đoán.
      if (previous === undefined) return { login: false }

      if (update.status === WS_STATUS_ONLINE && previous === WS_STATUS_AVAILABLE) return { login: true }

      if (
        update.status === WS_STATUS_DISCONNECT &&
        (previous === WS_STATUS_AVAILABLE || previous === WS_STATUS_ONLINE)
      ) {
        pending.set(key, { hostName: update.hostName, dueMs: nowMs + SHUTDOWN_CONFIRM_MS })
      }
      return { login: false }
    },

    collectDueShutdowns(nowMs, hasActiveWarning) {
      const due: string[] = []
      for (const [key, entry] of pending) {
        if (entry.dueMs > nowMs) continue
        pending.delete(key)
        if (statuses.get(key) !== WS_STATUS_DISCONNECT) continue
        if (hasActiveWarning(entry.hostName)) continue
        due.push(entry.hostName)
      }
      return due
    },

    pendingCount() {
      return pending.size
    },

    clear() {
      statuses.clear()
      pending.clear()
    },
  }
}

type WarningLike = { type?: unknown; hostName?: unknown; state?: unknown; cleared?: unknown }

/** Máy này đang có thông báo `workstation_warning` chưa xử lý xong (đã có `alert` ⇒ không kêu thêm `shutdown`). */
export function hasActiveWorkstationWarning(items: readonly WarningLike[] | undefined, hostName: string): boolean {
  if (!items) return false
  const key = hostKey(hostName)
  return items.some(
    (item) =>
      item.type === 'workstation_warning' &&
      typeof item.hostName === 'string' &&
      hostKey(item.hostName) === key &&
      item.state !== 'resolved' &&
      item.cleared !== true,
  )
}
