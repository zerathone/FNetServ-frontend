// task sound-web S7d — mô hình hiển thị cho khối ADMIN "Âm thanh dùng chung (máy chủ)" (thuần: không import react/zustand/api,
// `node --test` chạy được). Khối (`features/notifications/SoundSharedSection.tsx`) chỉ là lớp vẽ mỏng phía trên các hàm này.
import { SOUND_CUES } from './soundCues.ts'
import type { SoundCue, SoundCueDef } from './soundCues.ts'
import { formatSeconds } from './soundClipPrep.ts'

export type SharedClipInfo = {
  cue: string
  name: string
  durationMs: number
}

export type SharedClipAction = 'upload' | 'delete' | 'test' | 'output'

export type SharedClipErrorInput = {
  message?: string
  /** `data.code` / `code` của máy chủ (`invalid_request`, `too_long`, `db_error`, …). */
  code?: string
  /** task sound-web S7 fix: `data.reason` của lỗi `invalid_request` khi PUT clip (not_mono, sample_rate, too_long_duration, …). */
  reason?: string
  /** task sound-web S7 fix: `data.field` (`mime`, `dataBase64`, …). */
  field?: string
  httpStatus?: number
  /** Người gọi tính từ `isForbiddenError(error)` (api/client). */
  forbidden?: boolean
  /** Lỗi mạng (fetch ném TypeError) — không có phản hồi từ máy chủ. */
  network?: boolean
}

export const SHARED_FOOTER_TEXT = 'Chỉ dùng tệp bạn có quyền sử dụng.'
export const SHARED_NON_ADMIN_TEXT = 'Chỉ quản trị viên được đổi âm thanh dùng chung. Bạn vẫn nghe thử được.'
export const SERVER_ONLY_DESKTOP_TEXT = 'Chỉ có khi phát tại máy fnet-desktop.'

const ACTION_FAILED: Record<SharedClipAction, string> = {
  upload: 'Không tải được tệp lên máy chủ.',
  delete: 'Không xóa được tệp riêng.',
  test: 'Máy chủ không phát thử được.',
  output: 'Không đổi được nơi phát.',
}

const WAV_BROKEN =
  'Máy chủ từ chối: tệp âm thanh bị hỏng hoặc không đọc được. Hãy chọn tệp khác hoặc xuất lại tệp rồi thử lại.'

/** task sound-web S7 fix: `reason` thật ở `core/notify/SoundClip.cpp` (+ `base64` ở SoundSettingsHandlers.cpp). Lạ/vắng ⇒ null. */
function describeWavReason(reason: string | undefined, field: string | undefined): string | null {
  switch ((reason ?? '').toLowerCase()) {
    case 'too_long_duration':
      return 'Máy chủ từ chối: tệp dài quá 8 giây. Hãy cắt ngắn tệp.'
    case 'sample_rate':
      return 'Máy chủ từ chối: tần số lấy mẫu phải nằm trong khoảng 8.000 đến 48.000 Hz. Hãy chọn tệp khác.'
    case 'not_mono':
      return 'Máy chủ từ chối: tệp phải là âm thanh một kênh (mono).'
    case 'not_16bit':
      return 'Máy chủ từ chối: tệp phải là WAV 16 bit.'
    case 'not_pcm':
      return 'Máy chủ từ chối: tệp phải là WAV không nén (PCM).'
    case 'empty':
      return 'Máy chủ từ chối: tệp không có dữ liệu âm thanh.'
    case 'base64':
      return 'Máy chủ từ chối: dữ liệu tệp gửi lên bị lỗi mã hóa. Hãy thử tải lại tệp.'
    case 'too_short':
    case 'not_wav':
    case 'riff_size':
    case 'chunk_size':
    case 'dup_fmt':
    case 'fmt_size':
    case 'data_before_fmt':
    case 'no_fmt':
    case 'no_data':
    case 'fmt_inconsistent':
    case 'data_size':
      return WAV_BROKEN
    default:
      // mime sai (không có reason, field = mime)
      if ((field ?? '') === 'mime') return 'Máy chủ từ chối: loại tệp phải là âm thanh WAV.'
      return null
  }
}

/** Câu lỗi tiếng Việt đầy đủ, nói rõ lý do + cách xử lý. Không bao giờ in mã kỹ thuật thô. */
export function describeSharedClipError(input: SharedClipErrorInput, action: SharedClipAction): string {
  const head = ACTION_FAILED[action]
  if (input.forbidden || /^forbidden$/i.test((input.message ?? '').trim()) || input.httpStatus === 403) {
    return 'Chỉ quản trị viên được đổi âm thanh dùng chung.'
  }
  if (input.network) return `${head} Kiểm tra kết nối tới máy chủ rồi thử lại.`
  if (input.httpStatus === 404) return `${head} Máy chủ chưa hỗ trợ tệp âm thanh riêng, hãy cập nhật máy chủ.`
  if (input.httpStatus === 413) return `${head} Tệp quá lớn so với giới hạn của máy chủ.`
  switch ((input.code ?? '').toLowerCase()) {
    case 'invalid_request': {
      // task sound-web S7 fix: map `data.reason` thật của máy chủ; vắng/lạ ⇒ câu chung như cũ.
      const specific = action === 'upload' ? describeWavReason(input.reason, input.field) : null
      if (specific) return specific
      return action === 'upload'
        ? 'Máy chủ từ chối tệp này (sai định dạng hoặc thông số). Hãy chọn tệp khác.'
        : `${head} Yêu cầu không hợp lệ.`
    }
    case 'too_long':
      // task sound-web S7 fix: cũ `return 'Máy chủ từ chối: tệp dài quá 8 giây. Hãy cắt ngắn tệp.'` — SAI: máy chủ dùng
      // `too_long` cho DUNG LƯỢNG (WAV tối đa 1 MB) hoặc cấu hình âm thanh vượt giới hạn lưu; quá 8 giây là `invalid_request`.
      return action === 'upload'
        ? 'Máy chủ từ chối: tệp quá lớn (tối đa 1 MB sau khi chuyển đổi). Hãy chọn tệp ngắn hơn hoặc nhỏ hơn.'
        : `${head} Dữ liệu cấu hình âm thanh vượt giới hạn lưu của máy chủ.`
    case 'io_error':
      return `${head} Máy chủ không ghi được tệp vào thư mục âm thanh riêng. Hãy kiểm tra quyền ghi thư mục âm thanh trên máy chủ (hoặc chạy phần mềm máy chủ bằng quyền quản trị) rồi thử lại.`
    case 'db_error':
      return `${head} Máy chủ không ghi được dữ liệu, hãy thử lại sau.`
    default:
      return `${head} Hãy thử lại.`
  }
}

export function clipForCue<T extends { cue: string }>(clips: readonly T[] | undefined, cue: SoundCue): T | null {
  if (!clips) return null
  // Hợp đồng clip dùng TÊN WEB, nhưng chấp nhận `message` (tên cũ của server) cho cue `chat` để không mất dòng.
  return clips.find((clip) => clip.cue === cue || (cue === 'chat' && clip.cue === 'message')) ?? null
}

export type SharedCueRowView = {
  cue: SoundCue
  label: string
  /** `custom` = có tệp riêng; `default` = dùng âm mặc định của gói. */
  kind: 'default' | 'custom'
  statusText: string
  /** `reserved_in_use` khi máy chủ phát: không có tín hiệu này ở máy chủ ⇒ dòng mờ + ghi chú. */
  dimmed: boolean
  note: string | null
  canServerTest: boolean
}

/** Tín hiệu mà server KHÔNG có (chỉ web/desktop tự sinh). */
export function isDesktopOnlyCue(cue: SoundCue): boolean {
  return cue === 'reserved_in_use'
}

export function sharedCueRows(
  clips: readonly SharedClipInfo[] | undefined,
  output: 'server' | 'desktop' | 'unknown',
  serverCanPlay: boolean,
): SharedCueRowView[] {
  return SOUND_CUES.map((def: SoundCueDef) => {
    const clip = clipForCue(clips, def.id)
    const desktopOnly = isDesktopOnlyCue(def.id)
    return {
      cue: def.id,
      label: def.label,
      kind: clip ? 'custom' : 'default',
      statusText: clip ? `Tệp riêng: ${clip.name} · ${formatSeconds(clip.durationMs / 1000)} giây` : 'Mặc định',
      dimmed: desktopOnly && output === 'server',
      note: desktopOnly && output === 'server' ? SERVER_ONLY_DESKTOP_TEXT : null,
      canServerTest: output === 'server' && serverCanPlay && !desktopOnly,
    }
  })
}

/** Máy chủ phát được không ⇒ lý do hiện dưới thẻ "Máy chủ" khi bị khoá. */
export const SERVER_CANNOT_PLAY_TEXT = 'Máy chủ này chưa phát được âm thanh (không có loa hoặc chạy ở chế độ nền).'
