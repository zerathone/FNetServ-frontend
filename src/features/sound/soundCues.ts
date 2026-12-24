// task sound-web S1/T1 — bảng 9 tín hiệu (cue) âm thanh. Dữ liệu thuần, không import react/zustand/AudioContext
// để `node --test` chạy được. Nguồn: handoff/HANDOFF_sound-web-S1-S3.md mục 4.1,
// ARCHITECT/DESIGN_NOTIFICATION_SOUNDS.md mục 2 + 4.

export type SoundCue =
  | 'chat'
  | 'service_order'
  | 'combo_order'
  | 'service_debt'
  | 'booking'
  | 'alert'
  | 'reserved_in_use'
  | 'login'
  | 'shutdown'

/** `normal`: phát 1 lần. `critical`: phát 2 lần liên tiếp (hoặc bíp 2 tiếng ở gói `beep`). */
export type SoundVariant = 'normal' | 'critical'

export type SoundSeverity = 'info' | 'attention' | 'urgent' | 'critical'

/**
 * `ready`: hoạt động. `needsServer`: engine/resolver đã sẵn nhưng cần server bản mới hơn (UI vẫn cho bật).
 * `planned`: CHƯA có nguồn — UI hiện dòng khoá, engine KHÔNG BAO GIỜ phát cue này.
 */
export type CueAvailability = 'ready' | 'needsServer' | 'planned'

export type CueGroup = 'basic' | 'advanced'

export type StormRule = {
  /** Số sự kiện (kể cả lần bị cooldown chặn) trong `windowMs` thì coi là bão. */
  max: number
  windowMs: number
  /** Sau khi hạ cấp 1 tiếng thì im chừng này. */
  silenceMs: number
  /** Im lặng chừng này kể từ lần `hello` WS gần nhất (reconnect hàng loạt không phải khách thật). */
  quietAfterHelloMs: number
}

export type SoundCueDef = {
  id: SoundCue
  /** Nhãn UI — tiếng Việt đầy đủ, không viết tắt. */
  label: string
  group: CueGroup
  /** Số nhỏ = ưu tiên cao. Biến thể `critical` của `alert` luôn là 1 (xem `cuePriority`). */
  priority: number
  /** 0 = không cooldown. */
  cooldownMs: number
  defaultOn: boolean
  availability: CueAvailability
  storm?: StormRule
}

/** Luật chống bão dùng cho `login`/`shutdown` (thiết kế 3.3). */
export const STORM_RULE: StormRule = {
  max: 5,
  windowMs: 10_000,
  silenceMs: 60_000,
  quietAfterHelloMs: 20_000,
}

export const SOUND_CUES: readonly SoundCueDef[] = [
  { id: 'chat', label: 'Tin nhắn từ khách', group: 'basic', priority: 4, cooldownMs: 1500, defaultOn: true, availability: 'ready' },
  { id: 'service_order', label: 'Đơn dịch vụ mới', group: 'basic', priority: 3, cooldownMs: 1000, defaultOn: true, availability: 'ready' },
  {
    id: 'combo_order',
    label: 'Đơn combo mới (tiền mặt, chờ thu)',
    group: 'basic',
    priority: 3,
    cooldownMs: 1000,
    defaultOn: true,
    availability: 'needsServer',
  },
  { id: 'service_debt', label: 'Khách rời máy còn nợ dịch vụ', group: 'basic', priority: 2, cooldownMs: 2000, defaultOn: true, availability: 'ready' },
  { id: 'booking', label: 'Đặt máy trước', group: 'advanced', priority: 4, cooldownMs: 2000, defaultOn: false, availability: 'ready' },
  { id: 'alert', label: 'Cảnh báo', group: 'advanced', priority: 2, cooldownMs: 2000, defaultOn: false, availability: 'ready' },
  {
    id: 'reserved_in_use',
    label: 'Máy đặt trước đang có người dùng',
    group: 'advanced',
    priority: 3,
    cooldownMs: 0,
    defaultOn: false,
    // task sound-web S6: nguồn đã có (provider toàn cục `useOccupiedBookingSound`) ⇒ `ready` (trước đây `planned`).
    // availability: 'planned',
    availability: 'ready',
  },
  {
    id: 'login',
    label: 'Khách mới đăng nhập',
    group: 'advanced',
    priority: 5,
    cooldownMs: 4000,
    defaultOn: false,
    // task sound-web S2: nguồn `workstation.update` (workstationSoundModel) ⇒ `ready` (trước đây `planned`).
    // availability: 'planned',
    availability: 'ready',
    storm: STORM_RULE,
  },
  {
    id: 'shutdown',
    label: 'Khách tắt máy / mất kết nối',
    group: 'advanced',
    priority: 5,
    cooldownMs: 4000,
    defaultOn: false,
    // availability: 'planned',
    availability: 'ready',
    storm: STORM_RULE,
  },
]

export const SOUND_CUE_IDS: readonly SoundCue[] = SOUND_CUES.map((def) => def.id)

const CUE_BY_ID: ReadonlyMap<string, SoundCueDef> = new Map(SOUND_CUES.map((def) => [def.id, def]))

export function isSoundCue(value: unknown): value is SoundCue {
  return typeof value === 'string' && CUE_BY_ID.has(value)
}

export function getCueDef(cue: SoundCue): SoundCueDef {
  const def = CUE_BY_ID.get(cue)
  if (!def) throw new Error(`Unknown sound cue: ${cue}`)
  return def
}

/** Ưu tiên thực tế của một lần phát: `alert` biến thể `critical` = 1 (cao nhất), còn lại theo bảng. */
export function cuePriority(cue: SoundCue, variant: SoundVariant): number {
  if (cue === 'alert' && variant === 'critical') return 1
  return getCueDef(cue).priority
}

/** Mặc định bật/tắt của cue khi người dùng chưa chọn gì. Cue `planned` luôn tắt. */
export function isCueDefaultOn(cue: SoundCue): boolean {
  const def = getCueDef(cue)
  return def.availability === 'planned' ? false : def.defaultOn
}

/** Severity mẫu khi nghe thử cue (thiết kế 4.7): `alert` ⇒ `urgent`, còn lại `attention`. */
export function previewSeverity(cue: SoundCue): SoundSeverity {
  return cue === 'alert' ? 'urgent' : 'attention'
}
