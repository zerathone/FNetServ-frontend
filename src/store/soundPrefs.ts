import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { SoundCue } from '../features/sound/soundCues'
import {
  clampVolume,
  DEFAULT_SOUND_PREFS,
  initialSoundPrefs,
  NOTIFICATION_PREFS_STORAGE_KEY,
  sanitizeSoundPrefs,
  SOUND_PREFS_STORAGE_KEY,
  type SoundPrefs,
  type SoundVoiceGender,
  type SoundVoiceRegion,
} from '../features/sound/soundPrefsModel'

/**
 * task sound-web S1 — cấu hình âm thanh, lưu theo máy thu ngân (localStorage `fnet-sound-prefs-v1`): mỗi quầy một loa.
 * Chỉ lưu DỮ LIỆU (logic nằm ở `features/sound/soundPrefsModel.ts`, thuần, có test).
 *
 * Store thông báo cũ (`fnet-notification-prefs-v1`) KHÔNG bị sửa/xoá — nó vẫn là nguồn của toast. Migration một lần (chỉ khi chưa
 * có khoá mới): xem `migrateFromNotificationPrefs`. Zustand `persist` không tự ghi khoá khi chưa có thay đổi nên kết quả
 * migration được ghi bằng một `setState` ngay sau khi tạo store.
 */
type SoundPrefsState = SoundPrefs & {
  setEnabled: (value: boolean | null) => void
  setPack: (pack: string | null) => void
  setVolume: (volume: number) => void
  setCue: (cue: SoundCue, value: boolean) => void
  setBookingInfo: (value: boolean) => void
  setVoice: (voice: { gender?: SoundVoiceGender; region?: SoundVoiceRegion }) => void
  reset: () => void
}

function readRawStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

// Đọc localStorage THÔ một lần lúc tạo store (migration cần biết khoá mới đã có chưa).
const hadNewKey = readRawStorage(SOUND_PREFS_STORAGE_KEY) !== null
const initial = initialSoundPrefs(readRawStorage(NOTIFICATION_PREFS_STORAGE_KEY), hadNewKey)
const migrated = !hadNewKey && initial.enabled === true

export const useSoundPrefs = create<SoundPrefsState>()(
  persist(
    (set) => ({
      ...initial,
      setEnabled: (value) => set({ enabled: value }),
      setPack: (pack) => set({ pack }),
      setVolume: (volume) => set({ volume: clampVolume(volume) }),
      setCue: (cue, value) => set((state) => ({ cues: { ...state.cues, [cue]: value } })),
      setBookingInfo: (value) => set({ bookingInfo: value }),
      setVoice: (voice) => set((state) => ({ voice: { ...state.voice, ...voice } })),
      reset: () => set({ ...DEFAULT_SOUND_PREFS, cues: {}, voice: { ...DEFAULT_SOUND_PREFS.voice } }),
    }),
    {
      name: SOUND_PREFS_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      // Chỉ lưu dữ liệu, không lưu hàm action.
      partialize: (state) => ({
        enabled: state.enabled,
        pack: state.pack,
        volume: state.volume,
        cues: state.cues,
        bookingInfo: state.bookingInfo,
        voice: state.voice,
      }),
      // Dữ liệu đọc ra có thể hỏng / từ phiên bản khác ⇒ làm sạch trước khi trộn vào state.
      // Chưa có gì được lưu (`persisted` undefined) ⇒ giữ nguyên `current` (chính là kết quả migration / mặc định).
      merge: (persisted, current) => (persisted ? { ...current, ...sanitizeSoundPrefs(persisted) } : current),
    },
  ),
)

// Ghi khoá mới ngay khi vừa migration (nếu không, khoá chỉ xuất hiện ở lần người dùng đổi gì đó).
if (migrated) useSoundPrefs.setState({ enabled: initial.enabled })
