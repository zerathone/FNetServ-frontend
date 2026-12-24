import { getSoundClip } from '../../api/sound'
import type { SoundSettings } from '../../api/sound'
import { useSoundClips } from '../../store/soundClips'
import { getClipStore } from './soundClipCache'
import { hydrateFromCache, runClipSync } from './soundClipSync'
import type { ClipDownloadResult } from './soundClipSync'

// task sound-web S7a — lớp NỐI (có mạng/IndexedDB/store) cho `soundClipSync` (thuần). Không bao giờ ném lỗi ra ngoài.

let warned = false
function warnOnce(message: string, error?: unknown) {
  if (warned) return
  warned = true
  console.warn(`[sound] ${message}`, error ?? '')
}

/** SHA-256 hex bằng Web Crypto; HTTP không phải secure context (LAN IP) không có `crypto.subtle` ⇒ undefined (bỏ bước kiểm băm). */
function getSha256Hex(): ((bytes: ArrayBuffer) => Promise<string>) | undefined {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (!subtle) return undefined
  return async (bytes) => {
    const digest = await subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
}

/** Khởi động: đọc cache NGAY (không chờ mạng) và đưa clip phát được vào store. */
export async function hydrateSoundClips(): Promise<void> {
  try {
    const effective = await hydrateFromCache(getClipStore())
    // Đồng bộ mạng có thể đã xong trước (hiếm) — không ghi đè bằng bản cache cũ hơn.
    if (!useSoundClips.getState().hydrated) useSoundClips.getState().setClips(effective)
  } catch (error) {
    warnOnce('khong doc duoc cache am thanh rieng', error)
  } finally {
    useSoundClips.getState().markHydrated()
  }
}

let running: Promise<void> | null = null
let queued: SoundSettings | null = null

function takeQueued(): SoundSettings | null {
  const next = queued
  queued = null
  return next
}

async function syncOnce(settings: SoundSettings): Promise<void> {
  try {
    const outcome = await runClipSync(settings, {
      store: getClipStore(),
      sha256Hex: getSha256Hex(),
      fetchClip: async (cue): Promise<ClipDownloadResult> => {
        const result = await getSoundClip(cue)
        return result.status === 'ok' ? { status: 'ok', bytes: result.bytes, sha256: result.sha256 } : result
      },
    })
    if (outcome.kind === 'synced') {
      useSoundClips.getState().setClips(outcome.effective, outcome.version)
      useSoundClips.getState().markHydrated()
    } else if (outcome.kind === 'cache_error') {
      warnOnce('cache am thanh rieng loi -> dung goi dong san')
    }
    // 'skipped' = server cũ chưa có `clips` ⇒ giữ nguyên cache, không đụng gì.
  } catch (error) {
    warnOnce('dong bo am thanh rieng that bai (giu cache)', error)
  }
}

/**
 * Đồng bộ clip theo kết quả `GET /settings/sound` vừa nhận. Chạy NỀN, không chặn ai. Gọi chồng nhau ⇒ chỉ lần mới nhất được chạy
 * tiếp sau lần đang chạy.
 */
export function syncSoundClips(settings: SoundSettings): Promise<void> {
  if (running) {
    queued = settings
    return running
  }
  running = (async () => {
    let next: SoundSettings | null = settings
    while (next) {
      await syncOnce(next)
      next = takeQueued()
    }
  })().finally(() => {
    running = null
  })
  return running
}
