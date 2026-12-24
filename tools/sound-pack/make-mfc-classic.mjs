// task sound-web S1/T2 — sinh gói `mfc-classic` từ 3 file WAV của MFC (order, order_exit, new_message). Node thuần, KHÔNG dependency.
// Chạy:  node fnet-web/tools/sound-pack/make-mfc-classic.mjs [--src <thu muc chua 3 wav>] [--ref <thu muc doi chieu hash>]
//   mặc định  --src = <root BILLING>/FUBillingD/sound   --ref = <root BILLING>/ServerSide_ai/Debug/sound   (CHỈ ĐỌC cả hai)
// Ghi:   fnet-web/public/sounds/mfc-classic/{order,order_exit,new_message}.wav + manifest.json (file đầu ra được commit)
//
// Mỗi file: đọc WAV PCM16 (mono/stereo, mọi tần số, bỏ qua chunk LIST) -> trộn mono -> hạ tần số xuống <= 24 kHz (không nâng tần
// số) -> cắt lặng đầu/cuối -> chuẩn hoá cùng mức to với gói chime -> fade 8 ms -> WAV PCM16 mono.
// Định dạng KHÁC PCM16 ⇒ DỪNG và báo (WavFormatError), không đoán.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { activeRmsDb, applyFade, encodeWavMono16, normalize, parseWav, peakDb, resample, rmsDb, trimSilence } from './wav.mjs'

// Cùng hằng với make-chime.mjs (không import để tránh chạy lại make-chime — file đó thực thi ngay khi nạp).
const TARGET_RMS_DB = -16
const PEAK_CEILING_DB = -1.5
const MAX_RATE = 24_000

const OUT_DIR = fileURLToPath(new URL('../../public/sounds/mfc-classic/', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}

const SRC_DIR = arg('--src', join(ROOT, 'FUBillingD', 'sound'))
const REF_DIR = arg('--ref', join(ROOT, 'ServerSide_ai', 'Debug', 'sound'))

/** Ánh xạ cue -> file (phải khớp FALLBACK_MANIFESTS['mfc-classic'] trong src/features/sound/soundPacks.ts — có test đối chiếu). */
const MFC_CUES = {
  chat: 'new_message.wav',
  service_order: 'order.wav',
  service_debt: 'order_exit.wav',
  // MFC hôm nay cho combo kêu order.wav — chọn order.wav để khách chuyển từ MFC nghe đúng tiếng quen (lệch nhẹ thiết kế 5.1).
  combo_order: 'order.wav',
}
const FILES = ['order.wav', 'order_exit.wav', 'new_message.wav']

const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 12)
const fmt = (db) => (Number.isFinite(db) ? db.toFixed(1).padStart(6) : '  -inf')

mkdirSync(OUT_DIR, { recursive: true })
const rows = []
let total = 0
for (const name of FILES) {
  const srcPath = join(SRC_DIR, name)
  if (!existsSync(srcPath)) throw new Error(`Khong thay file nguon: ${srcPath}`)
  const srcBuf = readFileSync(srcPath)
  const refPath = join(REF_DIR, name)
  let refNote = 'khong co ban doi chieu'
  if (existsSync(refPath)) refNote = sha(readFileSync(refPath)) === sha(srcBuf) ? 'hash khop ban doi chieu' : 'LECH hash so voi ban doi chieu'

  const wav = parseWav(srcBuf) // ném WavFormatError nếu không phải PCM16
  const targetRate = Math.min(wav.sampleRate, MAX_RATE)
  let samples = resample(wav.samples, wav.sampleRate, targetRate)
  samples = trimSilence(samples, targetRate)
  applyFade(samples, targetRate, 8)
  const normalized = applyFade(normalize(samples, targetRate, TARGET_RMS_DB, PEAK_CEILING_DB), targetRate, 8)
  const out = encodeWavMono16(normalized, targetRate)
  writeFileSync(join(OUT_DIR, name), out)
  total += out.length
  rows.push({
    name,
    srcRate: wav.sampleRate,
    srcCh: wav.channels,
    outRate: targetRate,
    srcBytes: srcBuf.length,
    outBytes: out.length,
    seconds: (normalized.length / targetRate).toFixed(2),
    rmsBefore: fmt(rmsDb(wav.samples)),
    activeBefore: fmt(activeRmsDb(wav.samples, wav.sampleRate)),
    rmsAfter: fmt(rmsDb(normalized)),
    activeAfter: fmt(activeRmsDb(normalized, targetRate)),
    peakBefore: fmt(peakDb(wav.samples)),
    peakAfter: fmt(peakDb(normalized)),
    refNote,
  })
}
writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify({ id: 'mfc-classic', version: 1, cues: MFC_CUES }, null, 2)}\n`)

console.log(`mfc-classic <- ${SRC_DIR}\n            -> ${OUT_DIR}`)
console.log('file             goc(Hz,kenh,byte)      ra(Hz,byte)   sec   RMS truoc  RMS(tieng) truoc  dinh truoc  RMS sau  RMS(tieng) sau  dinh sau   doi chieu')
for (const r of rows) {
  console.log(
    `${r.name.padEnd(16)} ${`${r.srcRate},${r.srcCh},${r.srcBytes}`.padEnd(22)} ${`${r.outRate},${r.outBytes}`.padEnd(13)} ${r.seconds}  ${r.rmsBefore}     ${r.activeBefore}          ${r.peakBefore}     ${r.rmsAfter}   ${r.activeAfter}         ${r.peakAfter}   ${r.refNote}`,
  )
}
console.log(`tong dung luong mfc-classic: ${total} byte`)
