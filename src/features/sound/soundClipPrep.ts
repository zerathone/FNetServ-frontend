// task sound-web S7c — chuẩn bị tệp âm thanh riêng TRƯỚC khi gửi lên máy chủ (module thuần, không đụng DOM/Web Audio).
// Chuỗi: kiểm cỡ nguồn (≤ 2 MB, TRƯỚC khi giải mã) → giải mã (lỗi ⇒ từ chối) → kiểm thời lượng (≤ 8 giây) → về mono 24 kHz
// → cân độ to (RMS đoạn có tiếng ≈ −16 dBFS, gainDb ∈ [−12, +6], đỉnh < 0 dB) → WAV PCM16 mono 24 kHz (≤ 1 MB) → base64.
// Phần phụ thuộc trình duyệt (decodeAudioData, OfflineAudioContext) được TIÊM qua `ClipPrepDeps` để test bằng dữ liệu giả.
// Hằng số bám hợp đồng server (handoff backend 4.2): WAV PCM16 mono ≤ 48 kHz ≤ 8 giây.

export const MAX_SOURCE_BYTES = 2 * 1024 * 1024
export const MAX_SECONDS = 8
export const TARGET_RATE = 24000
export const MAX_FRAMES = MAX_SECONDS * TARGET_RATE
export const MAX_WAV_BYTES = 1024 * 1024
export const TARGET_RMS_DB = -16
export const PEAK_CEILING_DB = -1
export const GAIN_MIN_DB = -12
export const GAIN_MAX_DB = 6
/** Dung sai làm tròn khi giải mã (mp3/ogg thường dài hơn danh nghĩa vài ms). */
const DURATION_TOLERANCE_S = 0.001

export type ClipPrepErrorCode = 'too_large' | 'decode_failed' | 'too_long' | 'empty' | 'silent' | 'wav_too_large' | 'unsupported'

export class ClipPrepError extends Error {
  readonly code: ClipPrepErrorCode
  constructor(code: ClipPrepErrorCode, message: string) {
    super(message)
    this.name = 'ClipPrepError'
    this.code = code
  }
}

/** Âm thanh đã giải mã (nhiều kênh, tần số gốc của bộ giải mã). */
export interface DecodedAudio {
  sampleRate: number
  channels: Float32Array[]
}

export interface ClipPrepDeps {
  /** Giải mã byte của tệp. Ném lỗi (bất kỳ) nếu trình duyệt không đọc được định dạng. */
  decode(bytes: ArrayBuffer): Promise<DecodedAudio>
  /** Trộn về MONO và đổi sang 24 kHz (trình duyệt: OfflineAudioContext(1, frames, 24000)). Trả đúng `frames` mẫu. */
  renderMono24k(audio: DecodedAudio, frames: number): Promise<Float32Array>
}

export interface PreparedClip {
  /** Tên hiển thị gửi lên server (tên tệp gốc). */
  name: string
  mime: 'audio/wav'
  wav: Uint8Array
  dataBase64: string
  durationMs: number
  /** Độ to ĐÃ áp (dB), kẹp [−12, +6]; 0 khi giữ nguyên độ to gốc. */
  gainDb: number
  peakDb: number
  rmsDb: number
}

export interface PrepareOptions {
  /** Ô "Giữ nguyên độ to gốc": không cân độ to (gainDb = 0). Bộ giới hạn đỉnh vẫn chạy để đỉnh < 0 dB. */
  keepOriginal?: boolean
}

export function formatSeconds(seconds: number): string {
  const rounded = Math.round(seconds * 10) / 10
  return String(rounded).replace('.', ',')
}

export function formatMegabytes(bytes: number): string {
  const mb = Math.round((bytes / (1024 * 1024)) * 10) / 10
  return String(mb).replace('.', ',')
}

export function toDb(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : Number.NEGATIVE_INFINITY
}

export function peakDb(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
  return toDb(peak)
}

/** RMS CHỈ trên cửa sổ 10 ms có tiếng (công suất > −50 dBFS) — cùng thước đo với tools/sound-pack/wav.mjs. */
export function activeRmsDb(samples: Float32Array, sampleRate: number, gateDb = -50): number {
  const win = Math.max(1, Math.round(sampleRate * 0.01))
  const gate = 10 ** (gateDb / 10)
  let sum = 0
  let count = 0
  for (let start = 0; start < samples.length; start += win) {
    const end = Math.min(samples.length, start + win)
    let power = 0
    for (let i = start; i < end; i += 1) power += samples[i] * samples[i]
    if (power / (end - start) > gate) {
      sum += power
      count += end - start
    }
  }
  return count === 0 ? Number.NEGATIVE_INFINITY : toDb(Math.sqrt(sum / count))
}

/** Hệ số tăng/giảm (dB) để RMS đoạn có tiếng đạt mục tiêu, kẹp [−12, +6]. −∞ (không có tiếng) ⇒ 0. */
export function computeGainDb(currentRmsDb: number, keepOriginal: boolean): number {
  if (keepOriginal || !Number.isFinite(currentRmsDb)) return 0
  const wanted = TARGET_RMS_DB - currentRmsDb
  const clamped = Math.min(GAIN_MAX_DB, Math.max(GAIN_MIN_DB, wanted))
  return Math.round(clamped * 10) / 10
}

/** Nhân hệ số rồi giới hạn mềm (tanh) để đỉnh luôn < trần. Chỉ chạm mẫu vượt 70% trần ⇒ file hiền gần như không đổi dạng. */
export function applyGainAndLimit(samples: Float32Array, gainDb: number, ceilingDb = PEAK_CEILING_DB): Float32Array {
  const gain = 10 ** (gainDb / 20)
  const ceiling = 10 ** (ceilingDb / 20)
  const knee = ceiling * 0.7
  const out = new Float32Array(samples.length)
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] * gain
    const a = Math.abs(x)
    if (a <= knee) {
      out[i] = x
    } else {
      out[i] = Math.sign(x) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)))
    }
  }
  return out
}

/** WAV PCM16 mono. Mẫu ngoài [−1, 1] bị kẹp (lưới cuối; bộ giới hạn đỉnh đã chạy trước). */
export function encodeWavPcm16Mono(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataSize = samples.length * 2
  const bytes = new Uint8Array(44 + dataSize)
  const view = new DataView(bytes.buffer)
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i)
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(36, 'data')
  view.setUint32(40, dataSize, true)
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(v < 0 ? v * 32768 : v * 32767), true)
  }
  return bytes
}

export interface WavHeader {
  tag: number
  channels: number
  sampleRate: number
  bits: number
  dataSize: number
  seconds: number
}

/** Header của WAV đã ghi (dùng để test: PCM, mono, 24 kHz, 16 bit). */
export function readWavHeader(bytes: Uint8Array): WavHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ascii = (offset: number) => String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
  if (bytes.byteLength < 44 || ascii(0) !== 'RIFF' || ascii(8) !== 'WAVE') throw new Error('Không phải tệp RIFF/WAVE')
  const tag = view.getUint16(20, true)
  const channels = view.getUint16(22, true)
  const sampleRate = view.getUint32(24, true)
  const bits = view.getUint16(34, true)
  const dataSize = view.getUint32(40, true)
  return { tag, channels, sampleRate, bits, dataSize, seconds: dataSize / (sampleRate * channels * (bits / 8)) }
}

/** base64 theo từng khúc (tránh tràn ngăn xếp của String.fromCharCode với mảng lớn). */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)))
  }
  return btoa(binary)
}

function frameCount(audio: DecodedAudio): number {
  let frames = 0
  for (const channel of audio.channels) frames = Math.max(frames, channel.length)
  return frames
}

/**
 * Chuẩn bị tệp. Ném `ClipPrepError` (thông báo tiếng Việt, nói rõ lý do) khi không hợp lệ.
 * `sourceBytes` do người gọi đọc từ File; `sourceSize` cho phép kiểm cỡ TRƯỚC khi đọc/giải mã.
 */
export async function prepareClip(
  input: { name: string; size: number; read(): Promise<ArrayBuffer> },
  deps: ClipPrepDeps,
  options: PrepareOptions = {},
): Promise<PreparedClip> {
  if (input.size > MAX_SOURCE_BYTES) {
    throw new ClipPrepError('too_large', `Tệp nặng ${formatMegabytes(input.size)} MB, tối đa ${formatMegabytes(MAX_SOURCE_BYTES)} MB.`)
  }
  if (input.size <= 0) throw new ClipPrepError('empty', 'Tệp rỗng, hãy chọn tệp âm thanh khác.')

  const source = await input.read()
  if (source.byteLength > MAX_SOURCE_BYTES) {
    throw new ClipPrepError('too_large', `Tệp nặng ${formatMegabytes(source.byteLength)} MB, tối đa ${formatMegabytes(MAX_SOURCE_BYTES)} MB.`)
  }

  let decoded: DecodedAudio
  try {
    decoded = await deps.decode(source)
  } catch {
    throw new ClipPrepError('decode_failed', 'Trình duyệt không đọc được tệp này. Hãy dùng tệp WAV, MP3 hoặc OGG hợp lệ.')
  }
  const frames = frameCount(decoded)
  if (frames <= 0 || decoded.channels.length === 0 || !(decoded.sampleRate > 0)) {
    throw new ClipPrepError('empty', 'Tệp không có dữ liệu âm thanh.')
  }

  const seconds = frames / decoded.sampleRate
  if (seconds > MAX_SECONDS + DURATION_TOLERANCE_S) {
    throw new ClipPrepError('too_long', `Tệp dài ${formatSeconds(seconds)} giây, tối đa ${MAX_SECONDS} giây.`)
  }

  const outFrames = Math.min(MAX_FRAMES, Math.max(1, Math.ceil(seconds * TARGET_RATE)))
  let mono: Float32Array
  try {
    mono = await deps.renderMono24k(decoded, outFrames)
  } catch {
    throw new ClipPrepError('unsupported', 'Không xử lý được tệp này. Hãy thử tệp âm thanh khác.')
  }

  const currentRms = activeRmsDb(mono, TARGET_RATE)
  if (!Number.isFinite(currentRms)) {
    throw new ClipPrepError('silent', 'Tệp gần như không có tiếng, hãy chọn tệp khác.')
  }
  const gainDb = computeGainDb(currentRms, options.keepOriginal === true)
  const leveled = applyGainAndLimit(mono, gainDb)

  const wav = encodeWavPcm16Mono(leveled, TARGET_RATE)
  if (wav.byteLength > MAX_WAV_BYTES) {
    throw new ClipPrepError('wav_too_large', `Sau khi xử lý tệp nặng ${formatMegabytes(wav.byteLength)} MB, tối đa ${formatMegabytes(MAX_WAV_BYTES)} MB.`)
  }

  return {
    name: input.name,
    mime: 'audio/wav',
    wav,
    dataBase64: bytesToBase64(wav),
    durationMs: Math.round((leveled.length / TARGET_RATE) * 1000),
    gainDb,
    peakDb: peakDb(leveled),
    rmsDb: activeRmsDb(leveled, TARGET_RATE),
  }
}
