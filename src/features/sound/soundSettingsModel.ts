// task sound-web S3 — mô hình hiển thị cho thẻ "Âm thanh" (thuần: không import react/zustand/AudioContext, `node --test` chạy được).
// Thẻ (`features/notifications/SoundSettingsCard.tsx`) chỉ là lớp vẽ mỏng phía trên các hàm này. Nguồn: handoff mục 4.7 (UI).
import { SOUND_CUES } from './soundCues.ts'
import type { CueGroup, SoundCue, SoundCueDef } from './soundCues.ts'
import type { PackInfo } from './soundPacks.ts'
import type { SoundOutput, SoundVoiceGender, SoundVoiceRegion } from './soundPrefsModel.ts'

/** Giá trị "ảo" của ô chọn gói khi người dùng chọn kiểu "Giọng nói" (gói thật = một trong các gói `kind:'voice'`). */
export const VOICE_CHOICE = '__voice__'

export const CUE_GROUP_TITLE: Record<CueGroup, string> = {
  basic: 'Cơ bản — các tiếng bản MFC đã có (mặc định bật)',
  advanced: 'Nâng cao — tiếng mới (mặc định tắt)',
}

export function cuesOfGroup(group: CueGroup): readonly SoundCueDef[] {
  return SOUND_CUES.filter((def) => def.group === group)
}

/** Giá trị tường minh mà công tắc tổng ĐANG HIỂN THỊ: đã chọn thì theo lựa chọn; chưa chọn (`null`) thì theo mặc định của nơi chạy. */
export function masterSwitchOn(enabled: boolean | null, output: SoundOutput, fullShell: boolean): boolean {
  if (enabled !== null) return enabled
  return output === 'desktop' && fullShell
}

/** Ghi chú ngắn dưới nhãn của từng dòng cue (tiếng Việt đầy đủ). Mảng rỗng = không có ghi chú. */
export function cueNotes(def: Pick<SoundCueDef, 'id' | 'availability'>): string[] {
  const notes: string[] = []
  if (def.availability === 'planned') notes.push('Chưa hoạt động ở bản này.')
  if (def.availability === 'needsServer') notes.push('Cần máy chủ bản mới hơn để phân biệt với đơn dịch vụ.')
  if (def.id === 'alert') notes.push('Tin Nghiêm trọng luôn kêu.')
  if (def.id === 'login' || def.id === 'shutdown') notes.push('Hay kêu ở tiệm đông.')
  // task sound-web S2/S6: web không phân biệt được khách tự đăng nhập với nhân viên mở máy hộ (cùng chuyển trạng thái) ⇒ nói thật.
  if (def.id === 'login') notes.push('Kêu cả khi nhân viên mở máy cho khách.')
  if (def.id === 'reserved_in_use') notes.push('Máy này tự kiểm tra đơn đặt máy khi bật tiếng này.')
  return notes
}

/** Mô tả ngắn cho gói đã biết; gói lạ (do `packs.json` mới thêm) không có mô tả. */
export function packDescription(pack: PackInfo): string | undefined {
  if (pack.id === 'beep') return 'Một hoặc hai tiếng bíp như trước đây.'
  if (pack.id === 'chime') return 'Chuông nhẹ, mỗi loại tin một âm sắc.'
  if (pack.id === 'mfc-classic') return 'Giống tiếng của phần mềm máy chủ bản MFC.'
  return undefined
}

export function hasVoicePacks(catalog: readonly PackInfo[]): boolean {
  return catalog.some((pack) => pack.kind === 'voice')
}

/** Các gói hiện ngay thành thẻ chọn (không gồm gói giọng — gói giọng gom thành một lựa chọn "Giọng nói"). */
export function plainPacks(catalog: readonly PackInfo[]): PackInfo[] {
  return catalog.filter((pack) => pack.kind !== 'voice')
}

export function isVoicePackId(catalog: readonly PackInfo[], id: string): boolean {
  return catalog.some((pack) => pack.id === id && pack.kind === 'voice')
}

/** Gói giọng khớp giới tính × miền; thiếu tổ hợp thì lấy cùng giới tính, rồi gói giọng đầu tiên; không có gói giọng ⇒ null. */
export function voicePackFor(catalog: readonly PackInfo[], gender: SoundVoiceGender, region: SoundVoiceRegion): PackInfo | null {
  const voices = catalog.filter((pack) => pack.kind === 'voice')
  return (
    voices.find((pack) => pack.gender === gender && pack.region === region) ??
    voices.find((pack) => pack.gender === gender) ??
    voices[0] ??
    null
  )
}

export function volumePercent(volume: number): number {
  return Math.round(Math.min(1, Math.max(0, volume)) * 100)
}

/** Cue có nhãn trong bảng (dùng cho `aria-label` nút nghe thử). */
export function cueLabel(cue: SoundCue): string {
  return SOUND_CUES.find((def) => def.id === cue)?.label ?? cue
}
