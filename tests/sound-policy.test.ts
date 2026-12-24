import assert from 'node:assert/strict'
import test from 'node:test'
import { SOUND_CUES } from '../src/features/sound/soundCues.ts'
import type { SoundCueDef } from '../src/features/sound/soundCues.ts'
import {
  CRITICAL_REPEAT_GAP_MS,
  createSoundPolicy,
  ESTIMATED_BEEP_CRITICAL_MS,
  ESTIMATED_BEEP_MS,
  ESTIMATED_FILE_MS,
  estimateDurationMs,
} from '../src/features/sound/soundPolicy.ts'

// Bang cue thuc co login/shutdown o trang thai `planned` (engine khong bao gio phat). De test LUAT BAO ma van dung bang that,
// tiem ban sao dat `login`/`shutdown` thanh `ready`.
const ACTIVE_LOGIN: readonly SoundCueDef[] = SOUND_CUES.map((def) =>
  def.id === 'login' || def.id === 'shutdown' ? { ...def, availability: 'ready' as const } : def,
)

// task sound-web S2/S6: bang that khong con cue `planned` nao; kiem luat "planned khong bao gio phat" bang ban sao dat 3 cue ve `planned`.
const PLANNED_TABLE: readonly SoundCueDef[] = SOUND_CUES.map((def) =>
  def.id === 'login' || def.id === 'shutdown' || def.id === 'reserved_in_use' ? { ...def, availability: 'planned' as const } : def,
)

test('cue planned khong bao gio phat (bang that khong con cue planned)', () => {
  assert.equal(SOUND_CUES.filter((def) => def.availability === 'planned').length, 0)
  const policy = createSoundPolicy({ cues: PLANNED_TABLE })
  for (const cue of ['login', 'shutdown', 'reserved_in_use'] as const) {
    assert.deepEqual(policy.decide(cue, 'normal', 1_000_000, 300), { play: false, why: 'cue_planned' }, cue)
  }
})

test('cooldown: hai chat cach 1 s => 1 lan; cach 2 s => 2 lan', () => {
  const near = createSoundPolicy()
  assert.equal(near.decide('chat', 'normal', 0, 300).play, true)
  const blocked = near.decide('chat', 'normal', 1000, 300)
  assert.deepEqual(blocked, { play: false, why: 'cooldown' })

  const far = createSoundPolicy()
  assert.equal(far.decide('chat', 'normal', 0, 300).play, true)
  assert.equal(far.decide('chat', 'normal', 2000, 300).play, true)
})

test('cooldown theo tung cue: service_order 1 s, service_debt 2 s', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('service_order', 'normal', 0, 100).play, true)
  assert.equal(policy.decide('service_order', 'normal', 1000, 100).play, true)
  assert.equal(policy.decide('service_debt', 'normal', 5000, 100).play, true)
  assert.equal(policy.decide('service_debt', 'normal', 6999, 100).why, 'cooldown')
  assert.equal(policy.decide('service_debt', 'normal', 7000, 100).play, true)
})

test('uu tien: alert dang phat, chat den => muted_priority', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('alert', 'normal', 0, 600).play, true)
  assert.deepEqual(policy.decide('chat', 'normal', 100, 600), { play: false, why: 'muted_priority' })
  // Het clip (busyUntil = 600) thi chat phat binh thuong.
  assert.equal(policy.decide('chat', 'normal', 600, 600).play, true)
})

test('uu tien: chat dang phat, alert den => cat (interrupt)', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('chat', 'normal', 0, 800).play, true)
  assert.deepEqual(policy.decide('alert', 'normal', 100, 600), { play: true, why: 'played', interrupt: true })
})

test('uu tien bang nhau khi dang phat => bi chan (khong xep hang)', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('service_order', 'normal', 0, 800).play, true)
  assert.equal(policy.decide('combo_order', 'normal', 100, 800).why, 'muted_priority')
})

test('alert critical (uu tien 1) cat alert thuong dang phat', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('alert', 'normal', 0, 800).play, true)
  const critical = policy.decide('alert', 'critical', 100, 800)
  // critical den sau 1 alert thuong trong cooldown 2 s van KHONG bi cooldown chan, lai cat clip dang phat.
  assert.deepEqual(critical, { play: true, why: 'played', interrupt: true })
})

test('critical lap lai trong cooldown van bi cooldown chan (chi vuot qua alert thuong)', () => {
  const policy = createSoundPolicy()
  assert.equal(policy.decide('alert', 'critical', 0, 100).play, true)
  assert.equal(policy.decide('alert', 'critical', 1000, 100).why, 'cooldown')
})

test('busyUntil dung durationMs duoc truyen (uoc luong khi chua co buffer)', () => {
  const policy = createSoundPolicy()
  const duration = estimateDurationMs({ kind: 'file', variant: 'normal' })
  assert.equal(duration, ESTIMATED_FILE_MS)
  assert.equal(policy.decide('alert', 'normal', 0, duration).play, true)
  // Con ben trong ESTIMATED_FILE_MS => chat bi chan; ngay sau khi het => phat.
  assert.equal(policy.decide('chat', 'normal', ESTIMATED_FILE_MS - 1, 100).why, 'muted_priority')
  assert.equal(policy.decide('chat', 'normal', ESTIMATED_FILE_MS, 100).play, true)
})

test('estimateDurationMs: bip 250 / bip khan 520 / file 600 / file critical gap doi + khoang nghi / co buffer dung buffer', () => {
  assert.equal(estimateDurationMs({ kind: 'beep', severity: 'attention' }), ESTIMATED_BEEP_MS)
  assert.equal(estimateDurationMs({ kind: 'beep', severity: 'urgent' }), ESTIMATED_BEEP_CRITICAL_MS)
  assert.equal(estimateDurationMs({ kind: 'beep', severity: 'critical' }), ESTIMATED_BEEP_CRITICAL_MS)
  assert.equal(ESTIMATED_BEEP_MS, 250)
  assert.equal(ESTIMATED_BEEP_CRITICAL_MS, 520)
  assert.equal(estimateDurationMs({ kind: 'file', variant: 'normal' }), 600)
  assert.equal(estimateDurationMs({ kind: 'file', variant: 'critical' }), 600 * 2 + CRITICAL_REPEAT_GAP_MS)
  assert.equal(estimateDurationMs({ kind: 'file', variant: 'normal', bufferSeconds: 1.5 }), 1500)
  assert.equal(estimateDurationMs({ kind: 'file', variant: 'normal', bufferSeconds: 0 }), ESTIMATED_FILE_MS)
  assert.equal(estimateDurationMs({ kind: 'file', variant: 'normal', bufferSeconds: Number.NaN }), ESTIMATED_FILE_MS)
})

test('bao: 400 su kien login trong 2 s => toi da 1 tieng ha cap roi im 60 s', () => {
  const policy = createSoundPolicy({ cues: ACTIVE_LOGIN })
  const start = 100_000
  const decisions = []
  for (let i = 0; i < 400; i += 1) {
    decisions.push(policy.decide('login', 'normal', start + Math.floor((i * 2000) / 400), 300))
  }
  const degraded = decisions.filter((d) => d.degraded)
  assert.equal(degraded.length, 1)
  assert.ok(decisions.filter((d) => d.play).length <= 2) // toi da 1 tieng thuong dau tien + 1 tieng ha cap
  // Sau tieng ha cap: im den het 60 s.
  assert.deepEqual(policy.decide('login', 'normal', start + 2000 + 50_000, 300), { play: false, why: 'storm' })
  // Het 60 s ke tu luc ha cap (tieng ha cap o ~start+20 ms) -> phat lai duoc.
  const afterSilence = policy.decide('login', 'normal', start + 2000 + 61_000, 300)
  assert.equal(afterSilence.play, true)
  assert.notEqual(afterSilence.degraded, true)
})

test('bao: dem ca lan bi cooldown chan (5 su kien trong 10 s la bao)', () => {
  const policy = createSoundPolicy({ cues: ACTIVE_LOGIN })
  const results = [0, 500, 1000, 1500, 2000].map((t) => policy.decide('shutdown', 'normal', 200_000 + t, 300))
  assert.equal(results[0].play, true)
  assert.deepEqual([results[1].why, results[2].why, results[3].why], ['cooldown', 'cooldown', 'cooldown'])
  assert.equal(results[4].degraded, true)
})

test('bao: 4 su kien trai du 10 s khong phai bao', () => {
  const policy = createSoundPolicy({ cues: ACTIVE_LOGIN })
  const times = [0, 5_000, 11_000, 16_000, 22_000, 27_000]
  const results = times.map((t) => policy.decide('login', 'normal', 300_000 + t, 300))
  assert.ok(results.every((r) => r.play && !r.degraded))
})

test('quiet_after_hello: 20 s sau noteHello im; het 20 s phat', () => {
  const policy = createSoundPolicy({ cues: ACTIVE_LOGIN })
  policy.noteHello(1_000_000)
  assert.deepEqual(policy.decide('login', 'normal', 1_000_000 + 5000, 300), { play: false, why: 'quiet_after_hello' })
  assert.deepEqual(policy.decide('shutdown', 'normal', 1_000_000 + 19_999, 300), { play: false, why: 'quiet_after_hello' })
  assert.equal(policy.decide('login', 'normal', 1_000_000 + 20_000, 300).play, true)
})

test('tieng service_order / chat KHONG bi luat bao hay quiet_after_hello anh huong', () => {
  const policy = createSoundPolicy({ cues: ACTIVE_LOGIN })
  policy.noteHello(0)
  // 400 login trong 2 s lam login vao bao...
  for (let i = 0; i < 400; i += 1) policy.decide('login', 'normal', 25_000 + Math.floor((i * 2000) / 400), 100)
  // ...nhung service_order van keu (cooldown 1 s), ke ca ngay sau hello.
  assert.equal(policy.decide('service_order', 'normal', 26_000, 100).play, true)
  assert.equal(policy.decide('service_order', 'normal', 27_000, 100).play, true)
  const fresh = createSoundPolicy()
  fresh.noteHello(5000)
  assert.equal(fresh.decide('service_order', 'normal', 6000, 100).play, true)
  assert.equal(fresh.decide('chat', 'normal', 8000, 100).play, true)
})
