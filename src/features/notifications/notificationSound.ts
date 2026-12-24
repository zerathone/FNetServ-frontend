import type { OperationNotificationSeverity } from '../../api/notifications'

// Âm báo tạo bằng WebAudio — không thêm file âm thanh/dependency. Trình duyệt chặn phát âm tới khi
// người dùng tương tác với trang; bị chặn thì im lặng, không ném lỗi ra ngoài.
let audioContext: AudioContext | null = null

// task sound-web S1: thêm tham số tuỳ chọn `destination` (vắng ⇒ `context.destination`, hành vi cũ không đổi) để engine mới
// cho bíp đi qua GainNode chủ (âm lượng). Dòng cũ giữ lại dạng comment.
// function beep(context: AudioContext, startAt: number, frequency: number) {
function beep(context: AudioContext, startAt: number, frequency: number, destination: AudioNode = context.destination) {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = frequency
  gain.gain.setValueAtTime(0.0001, startAt)
  gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22)
  oscillator.connect(gain)
  // gain.connect(context.destination)
  gain.connect(destination)
  oscillator.start(startAt)
  oscillator.stop(startAt + 0.24)
}

/**
 * task sound-web S1: AudioContext DÙNG CHUNG (engine âm thanh mới tái dùng đúng instance này — mỗi tab chỉ một context).
 * Trả null khi môi trường không có WebAudio. Không `resume()` ở đây.
 */
export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !window.AudioContext) return null
  audioContext ??= new window.AudioContext()
  return audioContext
}

/** attention: 1 tiếng; urgent/critical: 2 tiếng cao hơn. `destination` tuỳ chọn (vắng ⇒ loa, như cũ). */
// export function playNotificationSound(severity: OperationNotificationSeverity) {
export function playNotificationSound(severity: OperationNotificationSeverity, destination?: AudioNode) {
  try {
    if (typeof window === 'undefined' || !window.AudioContext) return
    audioContext ??= new window.AudioContext()
    if (audioContext.state === 'suspended') void audioContext.resume()
    const now = audioContext.currentTime
    if (severity === 'urgent' || severity === 'critical') {
      beep(audioContext, now, 988, destination)
      beep(audioContext, now + 0.26, 988, destination)
    } else {
      beep(audioContext, now, 740, destination)
    }
  } catch {
    // Âm báo chỉ là phụ trợ — không để lỗi âm thanh phá luồng thông báo.
  }
}
