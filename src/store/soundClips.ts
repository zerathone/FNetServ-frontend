import { create } from 'zustand'
import type { EffectiveClips } from '../features/sound/soundClipSync'

/**
 * task sound-web S7 — tệp âm thanh riêng ĐANG CÓ THỂ PHÁT trên máy này (index cache + đủ byte trong IndexedDB). KHÔNG persist ở
 * đây (bản gốc nằm ở IndexedDB `fnet-sound-cache-v1`); nạp lại từ cache lúc khởi động, cập nhật sau mỗi lần đồng bộ.
 */
type SoundClipsState = {
  clips: EffectiveClips
  /** `version` của server ở lần đồng bộ thành công gần nhất (null = chưa từng). */
  version: number | null
  hydrated: boolean
  setClips: (clips: EffectiveClips, version?: number | null) => void
  markHydrated: () => void
  reset: () => void
}

export const useSoundClips = create<SoundClipsState>()((set) => ({
  clips: {},
  version: null,
  hydrated: false,
  setClips: (clips, version) => set((state) => ({ clips, version: version === undefined ? state.version : version })),
  markHydrated: () => set({ hydrated: true }),
  reset: () => set({ clips: {}, version: null, hydrated: false }),
}))
