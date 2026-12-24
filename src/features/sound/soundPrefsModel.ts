// task sound-web S1/T1 — mô hình cấu hình âm thanh (thuần: không import react/zustand/localStorage). Store zustand
// `src/store/soundPrefs.ts` chỉ là lớp mỏng lưu/đọc dữ liệu này. Nguồn: handoff mục 4.5 + 4.7.
import { getCueDef, isCueDefaultOn, SOUND_CUES, SOUND_CUE_IDS } from './soundCues.ts'
import type { SoundCue, SoundVariant } from './soundCues.ts'

export type SoundVoiceGender = 'female' | 'male'
export type SoundVoiceRegion = 'north' | 'south'

export type SoundPrefs = {
  /**
   * Công tắc tổng, BA trạng thái: `null` = chưa từng chọn (bật hay tắt tuỳ nơi chạy — xem `resolveEffectiveEnabled`),
   * `true`/`false` = người dùng đã chọn tường minh.
   */
  enabled: boolean | null
  /** `null` = chưa chọn: `mfc-classic` ở vỏ Electron, `beep` ở nơi khác. */
  pack: string | null
  /** 0–1. */
  volume: number
  /** Công tắc từng cue; vắng = mặc định ở bảng cue. */
  cues: Partial<Record<SoundCue, boolean>>
  /** Cờ con của cue `booking`: kêu cả đơn đã xác nhận / đã huỷ. */
  bookingInfo: boolean
  /** Dành cho gói giọng (S5) — S1 chưa có gói giọng nên chỉ lưu. */
  voice: { gender: SoundVoiceGender; region: SoundVoiceRegion }
}

export const DEFAULT_SOUND_VOLUME = 0.7
export const SOUND_PREFS_STORAGE_KEY = 'fnet-sound-prefs-v1'
export const NOTIFICATION_PREFS_STORAGE_KEY = 'fnet-notification-prefs-v1'

export const DEFAULT_SOUND_PREFS: SoundPrefs = {
  enabled: null,
  pack: null,
  volume: DEFAULT_SOUND_VOLUME,
  cues: {},
  bookingInfo: false,
  voice: { gender: 'female', region: 'north' },
}

/** `server`: máy cài FNet Server (MFC) phát qua loa — MẶC ĐỊNH; `desktop`: web phát; `unknown`: chưa biết / lỗi / server cũ. */
export type SoundOutput = 'server' | 'desktop' | 'unknown'

/** `GET /settings/sound` ⇒ `output`. Giá trị lạ / thiếu ⇒ `unknown`. */
export function normalizeSoundOutput(value: unknown): SoundOutput {
  if (value === 'server' || value === 'desktop') return value
  return 'unknown'
}

/**
 * Công tắc tổng HIỆU LỰC (handoff 4.5):
 * - `output === 'server'` ⇒ IM (server đang phát; không kêu đôi) — kể cả khi `enabled === true`, ở mọi loại client.
 * - `enabled === true` ⇒ bật (`desktop`/`unknown`); `enabled === false` ⇒ tắt.
 * - `enabled === null` ⇒ chỉ bật khi `output === 'desktop'` VÀ đang chạy trong vỏ Electron đầy đủ; còn lại tắt
 *   (trình duyệt thường, `ManageShellApp`, server cũ ⇒ y như trước khi có tính năng này).
 */
export function resolveEffectiveEnabled(input: {
  enabled: boolean | null
  output: SoundOutput
  fullShell: boolean
}): boolean {
  if (input.output === 'server') return false
  if (input.enabled === false) return false
  if (input.enabled === true) return true
  return input.output === 'desktop' && input.fullShell
}

/** Gói mặc định khi `prefs.pack == null`. */
export function defaultPackId(fullShell: boolean): string {
  return fullShell ? 'mfc-classic' : 'beep'
}

export function resolvePackId(prefs: Pick<SoundPrefs, 'pack'>, fullShell: boolean): string {
  return prefs.pack ?? defaultPackId(fullShell)
}

/**
 * Cue này được bật chưa (chưa tính công tắc tổng / output). Cue `planned` ⇒ luôn tắt. Biến thể `critical` của `alert` LUÔN
 * kêu (kể cả khi công tắc cue `alert` đang tắt) — tin mất tiền, chỉ công tắc tổng mới tắt được.
 */
export function isCueEnabled(prefs: Pick<SoundPrefs, 'cues'>, cue: SoundCue, variant: SoundVariant = 'normal'): boolean {
  const def = getCueDef(cue)
  if (def.availability === 'planned') return false
  if (cue === 'alert' && variant === 'critical') return true
  const chosen = prefs.cues[cue]
  return typeof chosen === 'boolean' ? chosen : isCueDefaultOn(cue)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SOUND_VOLUME
  return Math.min(1, Math.max(0, value))
}

/** Làm sạch dữ liệu đọc từ localStorage (có thể hỏng / từ phiên bản khác): trường nào sai thì rơi về mặc định. */
export function sanitizeSoundPrefs(raw: unknown): SoundPrefs {
  const source = isRecord(raw) ? raw : {}
  const cues: Partial<Record<SoundCue, boolean>> = {}
  if (isRecord(source.cues)) {
    for (const id of SOUND_CUE_IDS) {
      const value = source.cues[id]
      if (typeof value === 'boolean') cues[id] = value
    }
  }
  const voiceSource = isRecord(source.voice) ? source.voice : {}
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : null,
    pack: typeof source.pack === 'string' && source.pack.trim() !== '' ? source.pack : null,
    volume: source.volume === undefined ? DEFAULT_SOUND_VOLUME : clampVolume(source.volume),
    cues,
    bookingInfo: source.bookingInfo === true,
    voice: {
      gender: voiceSource.gender === 'male' ? 'male' : 'female',
      region: voiceSource.region === 'south' ? 'south' : 'north',
    },
  }
}

/** Cue mới (không có nguồn từ thông báo cũ): migration không bật. */
const MIGRATION_SKIP_CUES: readonly SoundCue[] = ['login', 'shutdown', 'reserved_in_use']

/**
 * Migration một lần từ store cũ (`fnet-notification-prefs-v1`). `rawOld` là chuỗi thô của localStorage (hoặc null).
 * Chỉ khi: CHƯA có khoá mới VÀ `sound === true` VÀ `enabled !== false` (công tắc tổng toast cũ đang bật — user chốt 2026-12-24)
 * ⇒ `enabled=true`, `pack='beep'`, `volume=1` (bíp cũ không có âm lượng; 0,7 sẽ nhỏ hơn hôm nay), mọi cue có nguồn
 * (`ready`/`needsServer`) bật (trừ `bookingInfo`) để người đã tự bật âm trước đây nghe như cũ.
 * Công tắc nhóm/từng loại của store cũ KHÔNG chuyển sang (lệch có chủ ý). Không có migration ⇒ `null`. Raw hỏng ⇒ `null`, không ném.
 */
export function migrateFromNotificationPrefs(rawOld: string | null | undefined, hasNewKey: boolean): SoundPrefs | null {
  if (hasNewKey) return null
  if (typeof rawOld !== 'string' || rawOld === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(rawOld)
  } catch {
    return null
  }
  // zustand persist lưu `{ state: {...}, version }`.
  const state = isRecord(parsed) ? (isRecord(parsed.state) ? parsed.state : parsed) : null
  if (!state) return null
  if (state.sound !== true) return null
  if (state.enabled === false) return null
  const cues: Partial<Record<SoundCue, boolean>> = {}
  for (const def of SOUND_CUES) {
    // task sound-web S2/S6: login/shutdown/reserved_in_use nay đã `ready` nhưng KHÔNG đến từ thông báo cũ ⇒ người đã tự bật âm
    // trước đây không được tự bật thêm các tiếng mới này (mặc định tắt).
    // if (def.availability !== 'planned') cues[def.id] = true
    if (def.availability !== 'planned' && !MIGRATION_SKIP_CUES.includes(def.id)) cues[def.id] = true
  }
  return {
    ...DEFAULT_SOUND_PREFS,
    enabled: true,
    pack: 'beep',
    volume: 1,
    cues,
    bookingInfo: false,
    voice: { ...DEFAULT_SOUND_PREFS.voice },
  }
}

/** Giá trị khởi tạo của store: migration nếu có, không thì mặc định (`enabled = null`). */
export function initialSoundPrefs(rawOld: string | null | undefined, hasNewKey: boolean): SoundPrefs {
  return migrateFromNotificationPrefs(rawOld, hasNewKey) ?? { ...DEFAULT_SOUND_PREFS, voice: { ...DEFAULT_SOUND_PREFS.voice }, cues: {} }
}
