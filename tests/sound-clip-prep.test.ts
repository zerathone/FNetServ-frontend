import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ClipPrepError,
  GAIN_MAX_DB,
  GAIN_MIN_DB,
  MAX_SOURCE_BYTES,
  MAX_WAV_BYTES,
  TARGET_RATE,
  activeRmsDb,
  encodeWavPcm16Mono,
  peakDb,
  prepareClip,
  readWavHeader,
} from '../src/features/sound/soundClipPrep.ts'
import type { ClipPrepDeps, DecodedAudio } from '../src/features/sound/soundClipPrep.ts'

// Bộ tiêm giả: không có Web Audio ở Node. `renderMono24k` trộn kênh + lấy mẫu gần nhất về 24 kHz.
function makeDeps(audio: DecodedAudio | Error): ClipPrepDeps & { decodeCalls: number } {
  const deps = {
    decodeCalls: 0,
    async decode() {
      deps.decodeCalls += 1
      if (audio instanceof Error) throw audio
      return audio
    },
    async renderMono24k(source: DecodedAudio, frames: number) {
      const out = new Float32Array(frames)
      const ratio = source.sampleRate / TARGET_RATE
      for (let i = 0; i < frames; i += 1) {
        const at = Math.min(source.channels[0].length - 1, Math.floor(i * ratio))
        let sum = 0
        for (const channel of source.channels) sum += channel[at] ?? 0
        out[i] = sum / source.channels.length
      }
      return out
    },
  }
  return deps
}

function sine(seconds: number, rate: number, amplitude: number, freq = 440): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate))
  for (let i = 0; i < out.length; i += 1) out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / rate)
  return out
}

function input(size: number, onRead?: () => void) {
  return {
    name: 'tieng-bao.mp3',
    size,
    async read() {
      onRead?.()
      return new ArrayBuffer(size)
    },
  }
}

function dbToAmp(db: number): number {
  return 10 ** (db / 20)
}

test('tep nguon > 2 MB bi tu choi TRUOC khi doc va giai ma', async () => {
  const deps = makeDeps({ sampleRate: TARGET_RATE, channels: [sine(1, TARGET_RATE, 0.3)] })
  let reads = 0
  await assert.rejects(
    () => prepareClip(input(MAX_SOURCE_BYTES + 1, () => (reads += 1)), deps),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'too_large' && /MB/.test(error.message),
  )
  assert.equal(deps.decodeCalls, 0)
  assert.equal(reads, 0)
  // đúng 2 MB thì nhận
  const ok = await prepareClip(input(MAX_SOURCE_BYTES), deps)
  assert.equal(ok.mime, 'audio/wav')
})

test('giai ma loi => tu choi, noi ro ly do', async () => {
  const deps = makeDeps(new Error('EncodingError'))
  await assert.rejects(
    () => prepareClip(input(1000), deps),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'decode_failed' && /không đọc được/.test(error.message),
  )
})

test('dai 9 giay bi tu choi, dai 8 giay thi nhan', async () => {
  const nine = makeDeps({ sampleRate: TARGET_RATE, channels: [sine(9, TARGET_RATE, 0.3)] })
  await assert.rejects(
    () => prepareClip(input(1000), nine),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'too_long' && /9 giây/.test(error.message) && /8 giây/.test(error.message),
  )
  const eight = makeDeps({ sampleRate: TARGET_RATE, channels: [sine(8, TARGET_RATE, 0.3)] })
  const ok = await prepareClip(input(1000), eight)
  assert.ok(ok.durationMs <= 8000)
  assert.ok(ok.wav.byteLength <= MAX_WAV_BYTES)
})

test('nguon 48 kHz 8 giay van ra dung <= 192000 mau 24 kHz', async () => {
  const deps = makeDeps({ sampleRate: 48000, channels: [sine(8, 48000, 0.3)] })
  const ok = await prepareClip(input(1000), deps)
  const header = readWavHeader(ok.wav)
  assert.equal(header.sampleRate, TARGET_RATE)
  assert.ok(header.dataSize / 2 <= 8 * TARGET_RATE)
})

test('WAV ra la PCM16 mono 24 kHz, <= 1 MB, base64 khop byte', async () => {
  const deps = makeDeps({ sampleRate: 44100, channels: [sine(3, 44100, 0.2), sine(3, 44100, 0.2, 660)] })
  const ok = await prepareClip(input(5000), deps)
  const header = readWavHeader(ok.wav)
  assert.equal(header.tag, 1)
  assert.equal(header.channels, 1)
  assert.equal(header.sampleRate, 24000)
  assert.equal(header.bits, 16)
  assert.equal(header.dataSize, ok.wav.byteLength - 44)
  assert.ok(ok.wav.byteLength <= MAX_WAV_BYTES)
  assert.ok(Math.abs(header.seconds * 1000 - ok.durationMs) < 2)
  assert.deepEqual(new Uint8Array(Buffer.from(ok.dataBase64, 'base64')), ok.wav)
})

test('tep nho tieng duoc tang toi da +6 dB, tep qua to bi ha toi da -12 dB (kep [-12, +6])', async () => {
  const quiet = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [sine(1, TARGET_RATE, dbToAmp(-40))] }))
  assert.equal(quiet.gainDb, GAIN_MAX_DB)
  const loud = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [sine(1, TARGET_RATE, 0.99)] }))
  assert.equal(loud.gainDb, GAIN_MIN_DB)
  for (const result of [quiet, loud]) {
    assert.ok(result.gainDb >= GAIN_MIN_DB && result.gainDb <= GAIN_MAX_DB)
    assert.ok(result.peakDb < 0, `dinh ${result.peakDb} phai < 0 dB`)
  }
})

test('tep da dung muc to (RMS ~ -16 dBFS) giu gan nhu nguyen, trong +-1 dB', async () => {
  // Sin biên độ A có RMS = A/√2 ⇒ −16 dBFS khi A = 10^(−16/20)·√2.
  const amp = dbToAmp(-16) * Math.SQRT2
  const ok = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [sine(2, TARGET_RATE, amp)] }))
  assert.ok(Math.abs(ok.gainDb) <= 0.2, `gainDb=${ok.gainDb}`)
  assert.ok(Math.abs(ok.rmsDb - -16) <= 1, `rmsDb=${ok.rmsDb}`)
})

test('can do to trong khoang: RMS sau xu ly gan -16 dBFS', async () => {
  const amp = dbToAmp(-20) * Math.SQRT2 // RMS −20 ⇒ cần +4 dB (trong dải)
  const ok = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [sine(2, TARGET_RATE, amp)] }))
  assert.ok(Math.abs(ok.gainDb - 4) <= 0.2, `gainDb=${ok.gainDb}`)
  assert.ok(Math.abs(ok.rmsDb - -16) <= 1, `rmsDb=${ok.rmsDb}`)
})

test('giu nguyen do to goc: gainDb = 0, nhung dinh van < 0 dB', async () => {
  const hot = new Float32Array(24000).fill(1) // vuông bão hoà 0 dBFS
  for (let i = 0; i < hot.length; i += 40) hot.fill(-1, i, i + 20)
  const ok = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [hot] }), { keepOriginal: true })
  assert.equal(ok.gainDb, 0)
  assert.ok(ok.peakDb < 0, `dinh ${ok.peakDb}`)
})

test('dinh sau can do to luon < 0 dB ke ca tep xung nhon', async () => {
  const spiky = sine(1, TARGET_RATE, 0.05)
  for (let i = 0; i < spiky.length; i += 2000) spiky[i] = 1
  const ok = await prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [spiky] }))
  assert.ok(ok.peakDb < 0, `dinh ${ok.peakDb}`)
})

test('tep im lang / rong bi tu choi, khong gui len', async () => {
  await assert.rejects(
    () => prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [new Float32Array(24000)] })),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'silent',
  )
  await assert.rejects(
    () => prepareClip(input(100), makeDeps({ sampleRate: TARGET_RATE, channels: [new Float32Array(0)] })),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'empty',
  )
  await assert.rejects(
    () => prepareClip(input(0), makeDeps({ sampleRate: TARGET_RATE, channels: [sine(1, TARGET_RATE, 0.3)] })),
    (error: unknown) => error instanceof ClipPrepError && error.code === 'empty',
  )
})

test('encode/readWavHeader khop va do RMS/dinh dung', () => {
  const samples = sine(0.5, TARGET_RATE, 0.5)
  const wav = encodeWavPcm16Mono(samples, TARGET_RATE)
  assert.equal(wav.byteLength, 44 + samples.length * 2)
  const header = readWavHeader(wav)
  assert.equal(header.dataSize, samples.length * 2)
  assert.ok(Math.abs(peakDb(samples) - -6.02) < 0.05)
  assert.ok(Math.abs(activeRmsDb(samples, TARGET_RATE) - -9.03) < 0.1)
})
