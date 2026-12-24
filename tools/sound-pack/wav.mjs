// task sound-web S1/T2 — tiện ích WAV thuần Node (KHÔNG dependency) dùng chung cho make-chime.mjs / make-mfc-classic.mjs.
// Đọc WAV PCM16 (mono/stereo, mọi tần số, bỏ qua chunk LIST/…); định dạng khác PCM16 ⇒ NÉM LỖI (không đoán).
// Ghi WAV PCM16 mono. Đổi tần số bằng windowed-sinc (có lọc chống răng cưa khi hạ tần số). Đo RMS/đỉnh dBFS.

export class WavFormatError extends Error {}

/** @returns {{ sampleRate: number, channels: number, samples: Float32Array }} samples = trộn về MONO, biên độ −1..1 */
export function parseWav(buffer) {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new WavFormatError('Khong phai file RIFF/WAVE')
  }
  let fmt = null
  let data = null
  let pos = 12
  while (pos + 8 <= buffer.length) {
    const id = buffer.toString('ascii', pos, pos + 4)
    let size = buffer.readUInt32LE(pos + 4)
    const bodyStart = pos + 8
    if (bodyStart + size > buffer.length) size = buffer.length - bodyStart // file bi cat cuoi: lay phan con lai
    if (id === 'fmt ') {
      fmt = {
        tag: buffer.readUInt16LE(bodyStart),
        channels: buffer.readUInt16LE(bodyStart + 2),
        sampleRate: buffer.readUInt32LE(bodyStart + 4),
        bits: buffer.readUInt16LE(bodyStart + 14),
      }
    } else if (id === 'data') {
      data = buffer.subarray(bodyStart, bodyStart + size)
    }
    pos = bodyStart + size + (size % 2) // chunk le byte co 1 byte dem
  }
  if (!fmt) throw new WavFormatError('Thieu chunk fmt')
  if (!data) throw new WavFormatError('Thieu chunk data')
  if (fmt.tag !== 1 || fmt.bits !== 16) {
    throw new WavFormatError(`Chi ho tro PCM16 (tag=${fmt.tag}, bits=${fmt.bits}) - dung lai, khong doan`)
  }
  if (fmt.channels < 1) throw new WavFormatError('So kenh khong hop le')
  const frames = Math.floor(data.length / (2 * fmt.channels))
  const samples = new Float32Array(frames)
  for (let i = 0; i < frames; i += 1) {
    let sum = 0
    for (let c = 0; c < fmt.channels; c += 1) sum += data.readInt16LE((i * fmt.channels + c) * 2)
    samples[i] = sum / fmt.channels / 32768
  }
  return { sampleRate: fmt.sampleRate, channels: fmt.channels, samples }
}

/** Ghi WAV PCM16 mono. Mẫu ngoài −1..1 bị kẹp (kẹp ở đây là lưới cuối, bộ giới hạn đỉnh phải chạy trước). */
export function encodeWavMono16(samples, sampleRate) {
  const dataSize = samples.length * 2
  const out = Buffer.alloc(44 + dataSize)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(36 + dataSize, 4)
  out.write('WAVE', 8, 'ascii')
  out.write('fmt ', 12, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20) // PCM
  out.writeUInt16LE(1, 22) // mono
  out.writeUInt32LE(sampleRate, 24)
  out.writeUInt32LE(sampleRate * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    out.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), 44 + i * 2)
  }
  return out
}

/** Header của file WAV đã ghi (để kiểm: PCM, mono, tần số, bit). */
export function readWavHeader(buffer) {
  const wav = parseWavHeaderOnly(buffer)
  return wav
}

function parseWavHeaderOnly(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new WavFormatError('Khong phai file RIFF/WAVE')
  }
  const tag = buffer.readUInt16LE(20)
  const channels = buffer.readUInt16LE(22)
  const sampleRate = buffer.readUInt32LE(24)
  const bits = buffer.readUInt16LE(34)
  const dataSize = buffer.readUInt32LE(40)
  return { tag, channels, sampleRate, bits, dataSize, seconds: dataSize / (sampleRate * channels * (bits / 8)) }
}

function sinc(x) {
  if (x === 0) return 1
  const px = Math.PI * x
  return Math.sin(px) / px
}

/** Đổi tần số bằng windowed-sinc (Hann). Hạ tần số thì cắt ở Nyquist của tần số đích (chống răng cưa). */
export function resample(samples, fromRate, toRate) {
  if (fromRate === toRate) return Float32Array.from(samples)
  const ratio = toRate / fromRate
  const outLength = Math.round(samples.length * ratio)
  const out = new Float32Array(outLength)
  const cutoff = Math.min(1, ratio) // tỉ lệ so với Nyquist nguồn
  const zeroCrossings = 16
  const halfWidth = zeroCrossings / cutoff
  for (let n = 0; n < outLength; n += 1) {
    const center = n / ratio
    const first = Math.max(0, Math.ceil(center - halfWidth))
    const last = Math.min(samples.length - 1, Math.floor(center + halfWidth))
    let acc = 0
    let norm = 0
    for (let i = first; i <= last; i += 1) {
      const dist = i - center
      const window = 0.5 * (1 + Math.cos((Math.PI * dist) / halfWidth))
      const weight = cutoff * sinc(cutoff * dist) * window
      acc += samples[i] * weight
      norm += weight
    }
    out[n] = norm !== 0 ? acc / norm : 0
  }
  return out
}

export function toDb(linear) {
  return linear > 0 ? 20 * Math.log10(linear) : Number.NEGATIVE_INFINITY
}

export function peakDb(samples) {
  let peak = 0
  for (let i = 0; i < samples.length; i += 1) peak = Math.max(peak, Math.abs(samples[i]))
  return toDb(peak)
}

/** RMS toàn file (dBFS). */
export function rmsDb(samples) {
  if (samples.length === 0) return Number.NEGATIVE_INFINITY
  let sum = 0
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]
  return toDb(Math.sqrt(sum / samples.length))
}

/**
 * RMS CHỈ trên các cửa sổ 10 ms có tiếng (công suất > −50 dBFS): đo "độ to nghe thấy", không bị kéo xuống bởi đoạn lặng
 * đầu/cuối. Dùng làm thước chuẩn hoá để đổi gói không đổi độ to.
 */
export function activeRmsDb(samples, sampleRate, gateDb = -50) {
  const win = Math.max(1, Math.round(sampleRate * 0.01))
  const gate = 10 ** (gateDb / 10)
  let sum = 0
  let count = 0
  for (let start = 0; start < samples.length; start += win) {
    const end = Math.min(samples.length, start + win)
    let power = 0
    for (let i = start; i < end; i += 1) power += samples[i] * samples[i]
    const meanPower = power / (end - start)
    if (meanPower > gate) {
      sum += power
      count += end - start
    }
  }
  return count === 0 ? Number.NEGATIVE_INFINITY : toDb(Math.sqrt(sum / count))
}

/** Cắt khoảng lặng đầu/cuối (dưới ngưỡng), chừa `padMs` mỗi đầu để không "cụt". */
export function trimSilence(samples, sampleRate, thresholdDb = -50, padMs = 10) {
  const threshold = 10 ** (thresholdDb / 20)
  let first = 0
  let last = samples.length - 1
  while (first < samples.length && Math.abs(samples[first]) < threshold) first += 1
  while (last > first && Math.abs(samples[last]) < threshold) last -= 1
  if (first >= samples.length) return samples
  const pad = Math.round((sampleRate * padMs) / 1000)
  return samples.slice(Math.max(0, first - pad), Math.min(samples.length, last + 1 + pad))
}

/** Fade-in/out tuyến tính để không click. */
export function applyFade(samples, sampleRate, fadeMs = 8) {
  const n = Math.min(Math.round((sampleRate * fadeMs) / 1000), Math.floor(samples.length / 2))
  for (let i = 0; i < n; i += 1) {
    const g = i / n
    samples[i] *= g
    samples[samples.length - 1 - i] *= g
  }
  return samples
}

/**
 * Chuẩn hoá về cùng mức to: nhân hệ số để RMS (đoạn có tiếng) = targetDb, rồi dùng bộ giới hạn mềm (tanh) để đỉnh không vượt
 * `ceilingDb`. Giới hạn mềm chỉ chạm các mẫu vượt ngưỡng nên file không có đỉnh nhọn gần như không bị đổi dạng.
 */
export function normalize(samples, sampleRate, targetDb, ceilingDb) {
  const current = activeRmsDb(samples, sampleRate)
  const gain = 10 ** ((targetDb - current) / 20)
  const out = new Float32Array(samples.length)
  const ceiling = 10 ** (ceilingDb / 20)
  const knee = ceiling * 0.7 // dưới ngưỡng này giữ tuyến tính
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i] * gain
    const a = Math.abs(x)
    if (a <= knee) {
      out[i] = x
    } else {
      // Ánh xạ [knee, +∞) vào [knee, ceiling) bằng tanh, liên tục tại knee.
      const compressed = knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee))
      out[i] = Math.sign(x) * compressed
    }
  }
  return out
}
