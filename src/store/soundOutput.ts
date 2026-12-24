import { create } from 'zustand'
import { getSoundSettings, type SoundSettings } from '../api/sound'
import { syncSoundClips } from '../features/sound/soundClipRuntime'
import { normalizeSoundOutput, resolveEffectiveEnabled, type SoundOutput } from '../features/sound/soundPrefsModel'
import { isFullShell } from '../shell/fnetShell'
import { useSoundPrefs } from './soundPrefs'

/**
 * task sound-web S1 — NƠI PHÁT âm thanh (`GET /settings/sound` ⇒ `output`). KHÔNG persist: luôn đọc lại từ server.
 * `server` = máy cài FNet Server (MFC) phát qua loa của nó (MẶC ĐỊNH) ⇒ mọi web im. `unknown` = chưa nạp / lỗi mạng / server
 * cũ chưa có route / parse hỏng.
 */
type SoundOutputState = {
  output: SoundOutput
  /** Đã có ít nhất một lần nạp xong (thành công hay lỗi) — UI phân biệt "đang nạp" với "unknown vì lỗi". */
  loaded: boolean
  // task sound-web S7: toàn bộ `GET /settings/sound` lần nạp thành công gần nhất (khối ADMIN đọc `serverCanPlay`, `clips`). null = chưa có.
  settings: SoundSettings | null
  setOutput: (output: SoundOutput) => void
  setSettings: (settings: SoundSettings) => void
  reset: () => void
}

export const useSoundOutput = create<SoundOutputState>()((set) => ({
  output: 'unknown',
  loaded: false,
  settings: null,
  setOutput: (output) => set({ output, loaded: true }),
  setSettings: (settings) => set({ settings }),
  // reset: () => set({ output: 'unknown', loaded: false }),
  reset: () => set({ output: 'unknown', loaded: false, settings: null }),
}))

let warned = false
let requestSeq = 0
let inFlight: Promise<SoundOutput> | null = null

/**
 * Nạp lại `output` từ server. Gọi: khi có token, mỗi `hello` WS, khi mở thẻ âm thanh. Nhiều lần gọi chồng nhau dùng chung một
 * request đang chạy. Mọi lỗi ⇒ `unknown` (+ `console.warn` MỘT lần), không ném ra ngoài.
 */
// task sound-web S7: tham số `force` (sau khi ADMIN đổi nơi phát / tải / xoá tệp phải đọc lại NGAY, không dùng request đang chạy dở
// có thể đã cũ). Request cũ vẫn bị bỏ nhờ `requestSeq`. Mặc định false ⇒ hành vi cũ.
// export function refreshSoundOutput(): Promise<SoundOutput> {
export function refreshSoundOutput(force = false): Promise<SoundOutput> {
  if (inFlight && !force) return inFlight
  const seq = ++requestSeq
  const mine: Promise<SoundOutput> = (async () => {
    let next: SoundOutput = 'unknown'
    let failed = false
    try {
      const settings = await getSoundSettings()
      next = normalizeSoundOutput(settings?.output)
      // task sound-web S7: cùng MỘT lần GET dùng cho nơi phát + đồng bộ tệp riêng (nền, không chặn). Server cũ không có `clips` ⇒ bỏ qua.
      if (seq === requestSeq && settings) {
        useSoundOutput.getState().setSettings(settings)
        // Parity: máy chưa bật âm thanh không tải gì thêm — trừ khi người dùng đang mở thẻ cài đặt (`force`).
        const wantsAudio = resolveEffectiveEnabled({
          enabled: useSoundPrefs.getState().enabled,
          output: next,
          fullShell: isFullShell(),
        })
        if (force || wantsAudio) void syncSoundClips(settings)
      }
    } catch (error) {
      failed = true
      if (!warned) {
        warned = true
        console.warn('[sound] khong doc duoc /settings/sound (server cu hoac loi mang) -> output=unknown', error)
      }
    }
    // Lệch nhẹ so với handoff 4.5 (an toàn hơn): lỗi THOÁNG QUA không xoá giá trị đã biết (`server`/`desktop`) — nếu xoá, một lần
    // rớt mạng giữa chừng sẽ biến `server` thành `unknown` và web (đã bật) kêu đôi với loa server. Chưa từng biết thì vẫn `unknown`.
    const current = useSoundOutput.getState().output
    if (seq === requestSeq && !(failed && current !== 'unknown')) useSoundOutput.getState().setOutput(next)
    return failed && current !== 'unknown' ? current : next
  })().finally(() => {
    if (inFlight === mine) inFlight = null
  })
  inFlight = mine
  return mine
}
