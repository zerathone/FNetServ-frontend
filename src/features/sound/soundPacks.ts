// task sound-web S1/T1 — gói âm thanh + chuỗi tìm tiếng. THUẦN (không fetch/AudioContext). Nguồn: handoff mục 4.6.
//
// Chuỗi tìm tiếng cho một cue: clip của gói đang chọn → clip `chime` của cue → bíp sin. Cue VẮNG trong manifest thì rơi xuống
// bước kế, không sửa code khi thêm gói thiếu cue (S5 thêm gói giọng chỉ là thêm thư mục + một dòng `packs.json`).
//
// Danh sách gói + manifest viết cứng bên dưới là LƯỚI AN TOÀN: `packs.json`/`manifest.json` nhận về HTML (vỏ Electron trả
// index.html 200 cho file thiếu) hoặc parse hỏng ⇒ dùng bản này. Phải khớp `public/sounds/**` (có test đối chiếu).
import type { SoundCue, SoundSeverity } from './soundCues.ts'
import { isSoundCue } from './soundCues.ts'

export type PackKind = 'builtin' | 'file' | 'voice'

export type PackInfo = {
  id: string
  label: string
  kind: PackKind
  gender?: 'female' | 'male'
  region?: 'north' | 'south'
}

export type PackManifest = {
  id: string
  version: number
  cues: Partial<Record<SoundCue, string>>
}

export type ClipStep = { pack: string; file: string }
export type BeepStep = { beep: SoundSeverity }
/** task sound-web S7: tệp riêng do quản lý đặt ở server (đã cache IndexedDB, khoá `sha256`). Đứng ĐẦU chuỗi khi cue có tệp riêng. */
export type ServerClipStep = { server: SoundCue; sha256: string }
// export type ChainStep = ClipStep | BeepStep
export type ChainStep = ClipStep | BeepStep | ServerClipStep

export const BEEP_PACK_ID = 'beep'
export const CHIME_PACK_ID = 'chime'
export const MFC_CLASSIC_PACK_ID = 'mfc-classic'

export const FALLBACK_PACKS: readonly PackInfo[] = [
  { id: BEEP_PACK_ID, label: 'Bíp cũ', kind: 'builtin' },
  { id: CHIME_PACK_ID, label: 'Chỉ chuông', kind: 'file' },
  { id: MFC_CLASSIC_PACK_ID, label: 'Kiểu MFC cũ', kind: 'file' },
]

/** `chime`: tiền/nợ (trầm, 2 nốt xuống) · đơn hàng (sáng, 2 nốt lên) · tin nhắn (1 nốt nhẹ) · cảnh báo (3 nốt gấp) · máy trạm (1 nốt ngắn). */
export const FALLBACK_MANIFESTS: Readonly<Record<string, PackManifest>> = {
  [CHIME_PACK_ID]: {
    id: CHIME_PACK_ID,
    version: 1,
    cues: {
      service_debt: 'money.wav',
      service_order: 'order.wav',
      combo_order: 'order.wav',
      booking: 'order.wav',
      chat: 'message.wav',
      alert: 'alert.wav',
      reserved_in_use: 'alert.wav',
      login: 'station.wav',
      shutdown: 'station.wav',
    },
  },
  // 3 wav MFC. `combo_order → order.wav`: MFC hôm nay cho combo kêu order.wav (lệch nhẹ so với thiết kế 5.1 — chủ ý, handoff 4.6).
  // Các cue còn lại VẮNG ⇒ rơi xuống chuông `chime` của cue đó.
  [MFC_CLASSIC_PACK_ID]: {
    id: MFC_CLASSIC_PACK_ID,
    version: 1,
    cues: {
      chat: 'new_message.wav',
      service_order: 'order.wav',
      service_debt: 'order_exit.wav',
      combo_order: 'order.wav',
    },
  },
}

/**
 * Chuỗi các bước thử lần lượt cho một cue. Luôn kết thúc bằng một bước bíp ⇒ không bao giờ im vì thiếu file.
 * Gói `beep` chỉ có bước bíp ⇒ giữ ĐÚNG hành vi cũ (`attention` 1 tiếng 740 Hz, `urgent/critical` 2 tiếng 988 Hz).
 * `severity` quyết định số tiếng bíp. Id gói không có manifest ⇒ bỏ qua bước của gói, thử `chime` rồi bíp.
 */
export function resolveClipChain(
  pack: string,
  cue: SoundCue,
  manifests: Readonly<Record<string, PackManifest | undefined>>,
  severity: SoundSeverity,
  // task sound-web S7: tệp riêng của server (cue → sha256 đã có đủ byte trong cache). Vắng/không có cue ⇒ chuỗi y như trước S7.
  serverClips?: Readonly<Partial<Record<SoundCue, { sha256: string }>>>,
): ChainStep[] {
  const chain: ChainStep[] = []
  const custom = serverClips?.[cue]
  if (custom) chain.push({ server: cue, sha256: custom.sha256 })
  if (pack !== BEEP_PACK_ID) {
    const own = manifests[pack]?.cues[cue]
    if (own) chain.push({ pack, file: own })
    if (pack !== CHIME_PACK_ID) {
      const chime = manifests[CHIME_PACK_ID]?.cues[cue]
      if (chime) chain.push({ pack: CHIME_PACK_ID, file: chime })
    }
  }
  chain.push({ beep: severity })
  return chain
}

export function isBeepStep(step: ChainStep): step is BeepStep {
  return 'beep' in step
}

export function isServerClipStep(step: ChainStep): step is ServerClipStep {
  return 'server' in step
}

/** Bước tệp của GÓI (không phải bíp, không phải tệp riêng của server). */
export function isPackClipStep(step: ChainStep): step is ClipStep {
  return 'pack' in step
}

/**
 * Đi lần lượt các bước; `runStep` trả `true` = bước này đã phát được ⇒ dừng. Bước ném lỗi / trả `false` (clip hỏng, không giải mã
 * được, thiếu file…) ⇒ sang bước kế, KHÔNG im lặng. Trả bước đã phát được (hoặc `null` nếu không bước nào — chuỗi luôn có bíp nên
 * thực tế chỉ xảy ra khi WebAudio không có). Thuần: bước thật (fetch/giải mã/phát) được tiêm vào.
 */
export async function walkChain(
  chain: readonly ChainStep[],
  runStep: (step: ChainStep) => Promise<boolean> | boolean,
): Promise<ChainStep | null> {
  for (const step of chain) {
    try {
      if (await runStep(step)) return step
    } catch {
      // bước hỏng ⇒ bước kế
    }
  }
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Kiểm cứng `manifest.json` nhận về (có thể là HTML / JSON sai hình). Sai ⇒ null (người gọi dùng `FALLBACK_MANIFESTS`). */
export function parseManifest(raw: unknown): PackManifest | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || raw.id === '') return null
  if (!isRecord(raw.cues)) return null
  const cues: Partial<Record<SoundCue, string>> = {}
  for (const [key, value] of Object.entries(raw.cues)) {
    if (!isSoundCue(key)) continue // cue lạ (gói mới hơn app) — bỏ qua, không phải lỗi
    if (typeof value !== 'string' || value === '') continue
    // Chỉ chấp nhận tên file trơn: không `/`, `\`, `..` (manifest không được trỏ ra ngoài thư mục gói).
    if (/[\\/]/.test(value) || value.includes('..')) continue
    cues[key] = value
  }
  return { id: raw.id, version: typeof raw.version === 'number' ? raw.version : 1, cues }
}

/** Kiểm `packs.json`. Không phải mảng / không có gói hợp lệ ⇒ null. Id trùng ⇒ giữ bản đầu. */
export function parsePacksIndex(raw: unknown): PackInfo[] | null {
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  const packs: PackInfo[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const { id, label, kind } = item
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id) || seen.has(id)) continue
    if (typeof label !== 'string' || label === '') continue
    if (kind !== 'builtin' && kind !== 'file' && kind !== 'voice') continue
    seen.add(id)
    const info: PackInfo = { id, label, kind }
    if (item.gender === 'female' || item.gender === 'male') info.gender = item.gender
    if (item.region === 'north' || item.region === 'south') info.region = item.region
    packs.push(info)
  }
  return packs.length > 0 ? packs : null
}
