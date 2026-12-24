// task sound-web S7c — phần Web Audio của việc chuẩn bị tệp âm thanh riêng (giải mã + về mono 24 kHz).
// Logic còn lại (kiểm cỡ/thời lượng, cân độ to, ghi WAV) nằm ở soundClipPrep.ts (thuần, có test).

import { getSharedAudioContext } from '../notifications/notificationSound'
import { prepareClip, TARGET_RATE, type ClipPrepDeps, type DecodedAudio, type PreparedClip } from './soundClipPrep'

async function decodeWithBrowser(bytes: ArrayBuffer): Promise<DecodedAudio> {
  // Ưu tiên AudioContext dùng chung; không có (hiếm) thì giải mã bằng một OfflineAudioContext nhỏ.
  const context: BaseAudioContext = getSharedAudioContext() ?? new OfflineAudioContext(1, 1, TARGET_RATE)
  const buffer = await context.decodeAudioData(bytes.slice(0))
  const channels: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c).slice())
  return { sampleRate: buffer.sampleRate, channels }
}

async function renderMono24kWithBrowser(audio: DecodedAudio, frames: number): Promise<Float32Array> {
  const length = audio.channels[0]?.length ?? 0
  const source = new OfflineAudioContext(audio.channels.length, Math.max(1, length), audio.sampleRate)
  const buffer = source.createBuffer(audio.channels.length, Math.max(1, length), audio.sampleRate)
  audio.channels.forEach((channel, index) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, index))
  // OfflineAudioContext 1 kênh 24 kHz: trình duyệt tự trộn kênh (down-mix) và đổi tần số khi nối nguồn.
  const offline = new OfflineAudioContext(1, frames, TARGET_RATE)
  const node = offline.createBufferSource()
  node.buffer = buffer
  node.connect(offline.destination)
  node.start(0)
  const rendered = await offline.startRendering()
  return rendered.getChannelData(0).slice()
}

export const browserClipPrepDeps: ClipPrepDeps = {
  decode: decodeWithBrowser,
  renderMono24k: renderMono24kWithBrowser,
}

export function prepareClipFile(file: File, keepOriginal: boolean): Promise<PreparedClip> {
  return prepareClip({ name: file.name, size: file.size, read: () => file.arrayBuffer() }, browserClipPrepDeps, { keepOriginal })
}
