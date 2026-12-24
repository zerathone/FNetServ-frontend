// task sound-web S1/T1 — chính sách phát: ưu tiên, cooldown, chống bão. HÀM THUẦN, đồng hồ được TIÊM VÀO
// (không dùng Date.now() trong module này) để test bằng đồng hồ giả. Nguồn: handoff mục 4.1 + 4.3.
import { cuePriority, SOUND_CUES } from './soundCues.ts'
import type { SoundCue, SoundCueDef, SoundSeverity, SoundVariant } from './soundCues.ts'

/**
 * Ước lượng độ dài một lần phát để tính `busyUntil` khi CHƯA có AudioBuffer (giải mã lười). Không sửa lại sau khi giải mã
 * xong (đơn giản, chấp nhận lệch). Có buffer trong cache ⇒ dùng `buffer.duration`.
 */
export const ESTIMATED_BEEP_MS = 250
export const ESTIMATED_BEEP_CRITICAL_MS = 520
export const ESTIMATED_FILE_MS = 600
/** Khoảng nghỉ giữa hai lần của biến thể `critical` ở bước file. */
export const CRITICAL_REPEAT_GAP_MS = 120

export type DurationInput =
  | { kind: 'beep'; severity: SoundSeverity }
  | { kind: 'file'; variant: SoundVariant; bufferSeconds?: number }

export function estimateDurationMs(input: DurationInput): number {
  if (input.kind === 'beep') {
    // Bíp cũ: attention = 1 tiếng, urgent/critical = 2 tiếng (xem notificationSound.ts).
    return input.severity === 'urgent' || input.severity === 'critical' ? ESTIMATED_BEEP_CRITICAL_MS : ESTIMATED_BEEP_MS
  }
  const one =
    typeof input.bufferSeconds === 'number' && Number.isFinite(input.bufferSeconds) && input.bufferSeconds > 0
      ? input.bufferSeconds * 1000
      : ESTIMATED_FILE_MS
  // critical = phát 2 lần liên tiếp.
  return input.variant === 'critical' ? one * 2 + CRITICAL_REPEAT_GAP_MS : one
}

export type SoundDecisionWhy =
  | 'played'
  | 'cooldown'
  | 'muted_priority'
  | 'storm'
  | 'quiet_after_hello'
  | 'cue_planned'

export type SoundDecision = {
  play: boolean
  why: SoundDecisionWhy
  /** Bão: đây là ĐÚNG MỘT tiếng hạ cấp (chuông ngắn) trước khi im `silenceMs`. */
  degraded?: boolean
  /** Cue mới ưu tiên CAO hơn clip đang phát ⇒ engine phải cắt clip đang phát. */
  interrupt?: boolean
}

export type SoundPolicy = {
  decide(cue: SoundCue, variant: SoundVariant, nowMs: number, durationMs: number): SoundDecision
  noteHello(nowMs: number): void
}

type StormState = { events: number[]; silentUntil: number }

/**
 * `cues` tiêm được để test luật bão với `login`/`shutdown` (ở bảng thật chúng `planned` nên bị chặn trước).
 * Tối đa 1 clip phát cùng lúc: cue cao hơn CẮT cue thấp đang phát; cue thấp hơn/bằng đến khi cue cao đang phát thì BỎ.
 */
export function createSoundPolicy(options: { cues?: readonly SoundCueDef[] } = {}): SoundPolicy {
  const table = new Map<SoundCue, SoundCueDef>((options.cues ?? SOUND_CUES).map((def) => [def.id, def]))
  const lastPlayed = new Map<SoundCue, { at: number; variant: SoundVariant }>()
  const storms = new Map<SoundCue, StormState>()
  let helloAt: number | undefined
  let busyUntil = 0
  let busyPriority = Number.POSITIVE_INFINITY

  function stormOf(cue: SoundCue): StormState {
    let state = storms.get(cue)
    if (!state) {
      state = { events: [], silentUntil: 0 }
      storms.set(cue, state)
    }
    return state
  }

  function markPlayed(cue: SoundCue, variant: SoundVariant, nowMs: number, durationMs: number) {
    lastPlayed.set(cue, { at: nowMs, variant })
    busyUntil = nowMs + Math.max(0, durationMs)
    busyPriority = cuePriority(cue, variant)
  }

  /** Đang có clip chạy mà cue mới ưu tiên thấp hơn hoặc bằng ⇒ chặn; cao hơn ⇒ cắt. */
  function priorityGate(cue: SoundCue, variant: SoundVariant, nowMs: number): 'free' | 'interrupt' | 'blocked' {
    if (nowMs >= busyUntil) return 'free'
    return cuePriority(cue, variant) < busyPriority ? 'interrupt' : 'blocked'
  }

  return {
    noteHello(nowMs) {
      helloAt = nowMs
    },

    decide(cue, variant, nowMs, durationMs) {
      const def = table.get(cue)
      if (!def || def.availability === 'planned') return { play: false, why: 'cue_planned' }

      const storm = def.storm
      if (storm) {
        // 1) Im sau `hello`: burst reconnect không phải khách thật.
        if (helloAt !== undefined && nowMs - helloAt < storm.quietAfterHelloMs) {
          return { play: false, why: 'quiet_after_hello' }
        }
        // 2) Đang trong thời gian im sau bão.
        const state = stormOf(cue)
        if (nowMs < state.silentUntil) return { play: false, why: 'storm' }
        // 3) Đếm sự kiện (KỂ CẢ lần sắp bị cooldown chặn) trong cửa sổ trượt.
        state.events = state.events.filter((at) => nowMs - at < storm.windowMs)
        state.events.push(nowMs)
        if (state.events.length >= storm.max) {
          // Vượt ngưỡng ⇒ cho đúng MỘT tiếng hạ cấp rồi im `silenceMs` (kể cả khi tiếng hạ cấp bị ưu tiên chặn).
          state.events = []
          state.silentUntil = nowMs + storm.silenceMs
          // Chỉ clip có ưu tiên CAO HƠN HẲN mới chặn được tiếng hạ cấp; clip cùng/thấp hơn (kể cả chính tiếng `login` đầu
          // tiên còn đang phát) thì bị tiếng hạ cấp thay thế — nếu không, bão sẽ nuốt luôn tiếng hạ cấp duy nhất.
          const busy = nowMs < busyUntil
          if (busy && busyPriority < cuePriority(cue, variant)) return { play: false, why: 'muted_priority' }
          markPlayed(cue, variant, nowMs, durationMs)
          return { play: true, why: 'played', degraded: true, ...(busy ? { interrupt: true } : {}) }
        }
      }

      // 4) Cooldown theo cue (từ lúc phát gần nhất). Riêng `critical` đến sau một lần phát KHÔNG critical thì không bị chặn:
      //    tin mất tiền không được im vì một cảnh báo thường vừa kêu 1-2 giây trước.
      const last = lastPlayed.get(cue)
      if (last && def.cooldownMs > 0 && nowMs - last.at < def.cooldownMs) {
        const criticalAfterNormal = variant === 'critical' && last.variant !== 'critical'
        if (!criticalAfterNormal) return { play: false, why: 'cooldown' }
      }

      // 5) Ưu tiên khi đang có clip chạy.
      const gate = priorityGate(cue, variant, nowMs)
      if (gate === 'blocked') return { play: false, why: 'muted_priority' }

      markPlayed(cue, variant, nowMs, durationMs)
      return gate === 'interrupt' ? { play: true, why: 'played', interrupt: true } : { play: true, why: 'played' }
    },
  }
}
