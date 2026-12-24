// task sound-web S1/T2 — sinh gói `chime` (5 chuông, WAV PCM16 mono 24 kHz) bằng Node thuần, KHÔNG dependency.
// Chạy:  node fnet-web/tools/sound-pack/make-chime.mjs        (công cụ build MỘT LẦN, KHÔNG chạy khi build web)
// Ghi:   fnet-web/public/sounds/chime/{money,order,message,alert,station}.wav + manifest.json  (file đầu ra được commit)
//
// Chuông theo nhóm (thiết kế 4.3 / handoff 4.6):
//   money   tiền/nợ     — trầm, 2 nốt đi xuống
//   order   đơn hàng    — sáng, 2 nốt đi lên
//   message tin nhắn    — 1 nốt nhẹ
//   alert   cảnh báo    — 3 nốt gấp
//   station máy trạm    — 1 nốt ngắn
// Mỗi file 0,3–0,6 s, có fade-in/out ~8 ms (không click). Chuẩn hoá cùng mức to với gói mfc-classic (TARGET_RMS_DB).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { activeRmsDb, applyFade, encodeWavMono16, normalize, peakDb, rmsDb } from './wav.mjs'

export const SAMPLE_RATE = 24_000
/** Mức to chung của MỌI file chuông + mfc-classic (RMS đoạn có tiếng, dBFS) và trần đỉnh. Ba file MFC gốc lệch nhau nhiều. */
export const TARGET_RMS_DB = -16
export const PEAK_CEILING_DB = -1.5

const OUT_DIR = fileURLToPath(new URL('../../public/sounds/chime/', import.meta.url))

/** Một "nốt chuông": sin + vài hài, bắt đầu nhanh (5 ms), tắt dần theo hàm mũ. */
function addNote(buffer, startSec, freq, durSec, { decay = 7, gain = 1, partials = [[1, 1], [2, 0.32], [3, 0.12]] } = {}) {
  const start = Math.round(startSec * SAMPLE_RATE)
  const length = Math.round(durSec * SAMPLE_RATE)
  const attack = Math.round(0.005 * SAMPLE_RATE)
  for (let i = 0; i < length && start + i < buffer.length; i += 1) {
    const t = i / SAMPLE_RATE
    const env = Math.min(1, i / attack) * Math.exp((-decay * t) / durSec)
    let value = 0
    for (const [mult, amp] of partials) value += amp * Math.sin(2 * Math.PI * freq * mult * t)
    buffer[start + i] += gain * env * value
  }
}

function silence(seconds) {
  return new Float32Array(Math.round(seconds * SAMPLE_RATE))
}

const BELLS = {
  // Trầm, 2 nốt xuống: E4 -> B3
  money: () => {
    const b = silence(0.56)
    addNote(b, 0.0, 329.63, 0.3, { decay: 5 })
    addNote(b, 0.25, 246.94, 0.31, { decay: 5 })
    return b
  },
  // Sáng, 2 nốt lên: E5 -> A5
  order: () => {
    const b = silence(0.48)
    addNote(b, 0.0, 659.25, 0.26, { decay: 6 })
    addNote(b, 0.2, 880.0, 0.28, { decay: 6 })
    return b
  },
  // 1 nốt nhẹ: G5, ít hài
  message: () => {
    const b = silence(0.4)
    addNote(b, 0.0, 783.99, 0.4, { decay: 5, partials: [[1, 1], [2, 0.15]] })
    return b
  },
  // 3 nốt gấp: Bb5 x3, nhiều hài hơn cho gắt
  alert: () => {
    const b = silence(0.54)
    addNote(b, 0.0, 932.33, 0.2, { decay: 6, partials: [[1, 1], [2, 0.45], [3, 0.3]] })
    addNote(b, 0.17, 932.33, 0.2, { decay: 6, partials: [[1, 1], [2, 0.45], [3, 0.3]] })
    addNote(b, 0.34, 932.33, 0.2, { decay: 6, partials: [[1, 1], [2, 0.45], [3, 0.3]] })
    return b
  },
  // 1 nốt ngắn trung tính: C5
  station: () => {
    const b = silence(0.32)
    addNote(b, 0.0, 523.25, 0.32, { decay: 8 })
    return b
  },
}

/** Ánh xạ cue -> file (phải khớp FALLBACK_MANIFESTS.chime trong src/features/sound/soundPacks.ts — có test đối chiếu). */
export const CHIME_CUES = {
  service_debt: 'money.wav',
  service_order: 'order.wav',
  combo_order: 'order.wav',
  booking: 'order.wav',
  chat: 'message.wav',
  alert: 'alert.wav',
  reserved_in_use: 'alert.wav',
  login: 'station.wav',
  shutdown: 'station.wav',
}

function fmt(db) {
  return Number.isFinite(db) ? db.toFixed(1).padStart(6) : '  -inf'
}

mkdirSync(OUT_DIR, { recursive: true })
const rows = []
let total = 0
for (const [name, make] of Object.entries(BELLS)) {
  const raw = applyFade(make(), SAMPLE_RATE, 8)
  const normalized = applyFade(normalize(raw, SAMPLE_RATE, TARGET_RMS_DB, PEAK_CEILING_DB), SAMPLE_RATE, 8)
  const wav = encodeWavMono16(normalized, SAMPLE_RATE)
  writeFileSync(join(OUT_DIR, `${name}.wav`), wav)
  total += wav.length
  rows.push({
    file: `${name}.wav`,
    seconds: (normalized.length / SAMPLE_RATE).toFixed(2),
    rmsBefore: fmt(rmsDb(raw)),
    activeBefore: fmt(activeRmsDb(raw, SAMPLE_RATE)),
    rmsAfter: fmt(rmsDb(normalized)),
    activeAfter: fmt(activeRmsDb(normalized, SAMPLE_RATE)),
    peakAfter: fmt(peakDb(normalized)),
    bytes: wav.length,
  })
}
writeFileSync(
  join(OUT_DIR, 'manifest.json'),
  `${JSON.stringify({ id: 'chime', version: 1, cues: CHIME_CUES }, null, 2)}\n`,
)

console.log(`chime -> ${OUT_DIR}`)
console.log('file          sec   RMS truoc  RMS(tieng) truoc  RMS sau  RMS(tieng) sau  dinh sau   byte')
for (const r of rows) {
  console.log(
    `${r.file.padEnd(13)} ${r.seconds}  ${r.rmsBefore}     ${r.activeBefore}          ${r.rmsAfter}   ${r.activeAfter}         ${r.peakAfter}   ${r.bytes}`,
  )
}
console.log(`tong dung luong chime: ${total} byte`)
