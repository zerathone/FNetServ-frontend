// task report-shell — báo `ready()` cho vỏ (hợp đồng mục 5 + 9.6).
//
// `ready()` CHỈ được gọi sau khi một lời gọi REST CÓ PHIÊN, RẺ đã thành công, và đúng MỘT lần.
// Endpoint chọn: GET /system/version (SystemHandlers.cpp: ServerVersionRequestHandler)
//   - Rẻ: không chạm DB, chỉ đọc chuỗi phiên bản + mã hoá license đã có trong bộ nhớ.
//   - Có phiên: ta luôn gửi `Authorization: Bearer <token>`; gatekeeper HttpServ.cpp (nhánh mặc định) trả 401 khi
//     Bearer có mặt mà sai/hết hạn — kể cả từ loopback (task 2.16d: không hạ cấp thành anonymous).
//   - Đã có sẵn ở web (`getServerInfo`, MainLayout dùng) nên không thêm endpoint/handler mới phía C++.
// KHÔNG dùng /rptv2 hay báo cáo nặng nào: có thể vượt 5 giây ⇒ vỏ fallback browser.exe oan.

import { ApiError } from '../api/client'
import { getServerInfo } from '../api/system'
import type { FnetShell } from './fnetShell'
import { loadShellAdsScript } from './shellAds'

export type ReadyResult =
  | { ok: true }
  | { ok: false; reason: 'session' | 'network'; message: string }

let readySignalled = false
let inFlight: Promise<ReadyResult> | null = null

function describeFailure(error: unknown): ReadyResult & { ok: false } {
  if (error instanceof ApiError && error.httpStatus === 401) {
    return {
      ok: false,
      reason: 'session',
      message: 'Phiên làm việc đã hết hạn hoặc không còn hợp lệ.',
    }
  }
  const text = error instanceof Error && error.message ? error.message : 'Lỗi không xác định.'
  return { ok: false, reason: 'network', message: text }
}

/**
 * Gọi REST rẻ rồi `ready()`. Gọi nhiều lần (StrictMode, bấm "Thử lại") vẫn chỉ signal MỘT lần:
 * đã signal ⇒ trả ok luôn; đang bay ⇒ dùng chung lời gọi đang bay. Lỗi ⇒ KHÔNG gọi `ready()`.
 */
export function runReadyProbe(shell: FnetShell): Promise<ReadyResult> {
  if (readySignalled) return Promise.resolve({ ok: true })
  if (inFlight) return inFlight

  inFlight = getServerInfo()
    .then((): ReadyResult => {
      if (!readySignalled) {
        readySignalled = true
        try {
          shell.ready()
        } catch (error) {
          // Vỏ lỗi khi nhận message: không có gì để làm ở web, vỏ tự fallback sau 5 giây. Ghi để dò.
          console.error('[fnet-shell] ready() ném lỗi', error)
        }
        // task shell-ads (2026-12-16): SAU `ready()` mới nạp script ngoài (không await, không ảnh hưởng ReadyResult,
        // watchdog của Server.exe chỉ đo tới ready()). Chạy một lần; lỗi chỉ console.warn bên trong.
        try {
          void loadShellAdsScript(shell)
        } catch (error) {
          console.warn('[fnet-shell] ads script', error)
        }
      }
      return { ok: true }
    })
    .catch((error: unknown) => describeFailure(error))
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
