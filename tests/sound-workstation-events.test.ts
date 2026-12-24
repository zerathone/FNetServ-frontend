import assert from 'node:assert/strict'
import test from 'node:test'
import { createSoundPolicy } from '../src/features/sound/soundPolicy.ts'
import {
  createWorkstationSoundTracker,
  hasActiveWorkstationWarning,
  parseWorkstationUpdate,
  SHUTDOWN_CONFIRM_MS,
  WS_STATUS_AVAILABLE,
  WS_STATUS_DISCONNECT,
  WS_STATUS_ONLINE,
  WS_STATUS_WARNING,
} from '../src/features/sound/workstationSoundModel.ts'

const NEVER = () => false

function update(hostName: string, status: number, event = 'connect') {
  return { event, hostName, status }
}

test('parseWorkstationUpdate: payload that cua server; sai hinh => null', () => {
  const ok = parseWorkstationUpdate({ event: 'connect', workstation: { hostName: ' PC-05 ', ip: '1.2.3.4', status: 3, userId: 7 } })
  assert.deepEqual(ok, { event: 'connect', hostName: 'PC-05', status: 3 })
  for (const bad of [null, undefined, 'x', {}, { event: 'connect' }, { workstation: { hostName: '', status: 3 } }, { workstation: { hostName: 'A', status: '3' } }]) {
    assert.equal(parseWorkstationUpdate(bad), null)
  }
})

test('login: chi khi AVAILABLE -> ONLINE (chuyen trang thai), lap cung trang thai khong keu', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-01', WS_STATUS_AVAILABLE), 0) // lan dau thay: chi ghi nhan
  assert.equal(tracker.observe(update('PC-01', WS_STATUS_ONLINE), 1000).login, true)
  // connect lap lai khi da ONLINE (cap nhat thoi gian / pause / client noi lai) => khong keu
  assert.equal(tracker.observe(update('PC-01', WS_STATUS_ONLINE), 2000).login, false)
  assert.equal(tracker.observe(update('pc-01', WS_STATUS_ONLINE, 'time'), 3000).login, false)
  // Ve AVAILABLE (dang xuat) roi vao lai => keu lai
  assert.equal(tracker.observe(update('PC-01', WS_STATUS_AVAILABLE), 4000).login, false)
  assert.equal(tracker.observe(update('PC-01', WS_STATUS_ONLINE), 5000).login, true)
})

test('login: may NOI LAI phien cu (DISCONNECT/WARNING -> ONLINE) khong phai khach moi', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-02', WS_STATUS_ONLINE), 0)
  tracker.observe(update('PC-02', WS_STATUS_DISCONNECT, 'disconnect'), 1000)
  assert.equal(tracker.observe(update('PC-02', WS_STATUS_ONLINE), 2000).login, false)
  tracker.observe(update('PC-02', WS_STATUS_WARNING, 'warning'), 3000)
  assert.equal(tracker.observe(update('PC-02', WS_STATUS_ONLINE), 4000).login, false)
})

test('login: chua biet trang thai truoc => khong doan; seed tu anh chup roi moi tinh', () => {
  const tracker = createWorkstationSoundTracker()
  assert.equal(tracker.observe(update('PC-03', WS_STATUS_ONLINE), 0).login, false)

  const seeded = createWorkstationSoundTracker()
  seeded.seed([{ hostName: 'PC-04', status: WS_STATUS_AVAILABLE }])
  assert.equal(seeded.observe(update('PC-04', WS_STATUS_ONLINE), 0).login, true)
  // seed KHONG ghi de trang thai da thay qua WS
  seeded.observe(update('PC-05', WS_STATUS_ONLINE), 0)
  seeded.seed([{ hostName: 'PC-05', status: WS_STATUS_AVAILABLE }])
  assert.equal(seeded.observe(update('PC-05', WS_STATUS_ONLINE), 1).login, false)
})

test('clear (hello) quen het trang thai', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-01', WS_STATUS_AVAILABLE), 0)
  tracker.clear()
  assert.equal(tracker.observe(update('PC-01', WS_STATUS_ONLINE), 1).login, false)
})

test('shutdown: ONLINE -> DISCONNECT, sau SHUTDOWN_CONFIRM_MS van DISCONNECT => keu dung 1 lan', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-01', WS_STATUS_ONLINE), 0)
  tracker.observe(update('PC-01', WS_STATUS_DISCONNECT, 'disconnect'), 10_000)
  assert.equal(tracker.pendingCount(), 1)
  assert.deepEqual(tracker.collectDueShutdowns(10_000 + SHUTDOWN_CONFIRM_MS - 1, NEVER), [])
  assert.deepEqual(tracker.collectDueShutdowns(10_000 + SHUTDOWN_CONFIRM_MS, NEVER), ['PC-01'])
  assert.deepEqual(tracker.collectDueShutdowns(10_000 + SHUTDOWN_CONFIRM_MS * 5, NEVER), [], 'moi ca chi tra 1 lan')
  // disconnect lap lai khi da DISCONNECT => khong dat ca moi
  tracker.observe(update('PC-01', WS_STATUS_DISCONNECT, 'disconnect'), 30_000)
  assert.equal(tracker.pendingCount(), 0)
})

test('shutdown: AVAILABLE -> DISCONNECT cung keu (may ranh tu tat)', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-06', WS_STATUS_AVAILABLE), 0)
  tracker.observe(update('PC-06', WS_STATUS_DISCONNECT, 'disconnect'), 1000)
  assert.deepEqual(tracker.collectDueShutdowns(1000 + SHUTDOWN_CONFIRM_MS, NEVER), ['PC-06'])
})

test('shutdown KHONG keu khi may dang WARNING (WARNING -> DISCONNECT)', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-07', WS_STATUS_ONLINE), 0)
  tracker.observe(update('PC-07', WS_STATUS_WARNING, 'warning'), 1000)
  tracker.observe(update('PC-07', WS_STATUS_DISCONNECT, 'disconnect'), 2000)
  assert.equal(tracker.pendingCount(), 0)
  assert.deepEqual(tracker.collectDueShutdowns(100_000, NEVER), [])
})

test('shutdown KHONG keu khi warning den trong luc cho (rot mang, may con bat) hoac da co canh bao', () => {
  const tracker = createWorkstationSoundTracker()
  tracker.observe(update('PC-08', WS_STATUS_ONLINE), 0)
  tracker.observe(update('PC-08', WS_STATUS_DISCONNECT, 'disconnect'), 1000)
  tracker.observe(update('PC-08', WS_STATUS_WARNING, 'warning'), 6000) // server ping thay may con bat
  assert.deepEqual(tracker.collectDueShutdowns(1000 + SHUTDOWN_CONFIRM_MS, NEVER), [])

  const tracker2 = createWorkstationSoundTracker()
  tracker2.observe(update('PC-09', WS_STATUS_ONLINE), 0)
  tracker2.observe(update('PC-09', WS_STATUS_DISCONNECT, 'disconnect'), 0)
  assert.deepEqual(tracker2.collectDueShutdowns(SHUTDOWN_CONFIRM_MS, (host) => host === 'PC-09'), [])
})

test('hasActiveWorkstationWarning: chi workstation_warning chua resolved/cleared cua dung may', () => {
  const items = [
    { type: 'workstation_warning', hostName: 'pc-01', state: 'new' },
    { type: 'workstation_warning', hostName: 'PC-02', state: 'resolved' },
    { type: 'workstation_warning', hostName: 'PC-03', state: 'acknowledged', cleared: true },
    { type: 'workstation_offline', hostName: 'PC-04', state: 'new' },
  ]
  assert.equal(hasActiveWorkstationWarning(items, 'PC-01'), true)
  assert.equal(hasActiveWorkstationWarning(items, 'PC-02'), false)
  assert.equal(hasActiveWorkstationWarning(items, 'PC-03'), false)
  assert.equal(hasActiveWorkstationWarning(items, 'PC-04'), false)
  assert.equal(hasActiveWorkstationWarning(undefined, 'PC-01'), false)
})

test('bao: 400 login trong 2 s => khong qua 1 tieng ha cap, sau do im 60 s (policy that, bang cue that)', () => {
  const tracker = createWorkstationSoundTracker()
  const policy = createSoundPolicy()
  tracker.seed(Array.from({ length: 400 }, (_, i) => ({ hostName: `PC-${i}`, status: WS_STATUS_AVAILABLE })))
  let degraded = 0
  let played = 0
  for (let i = 0; i < 400; i += 1) {
    const now = 100_000 + i * 5 // 400 su kien trong 2 s
    if (tracker.observe(update(`PC-${i}`, WS_STATUS_ONLINE), now).login) {
      const decision = policy.decide('login', 'normal', now, 300)
      if (decision.play) {
        played += 1
        if (decision.degraded) degraded += 1
      }
    }
  }
  assert.ok(degraded <= 1, `degraded=${degraded}`)
  assert.ok(played <= 2, `played=${played}`)
  // Dang trong thoi gian im 60 s sau bao
  assert.equal(policy.decide('login', 'normal', 100_000 + 30_000, 300).play, false)
})

test('bao shutdown: 400 may rot cung luc => xac nhan 1 dot, policy chi cho <= 1 tieng ha cap', () => {
  const tracker = createWorkstationSoundTracker()
  const policy = createSoundPolicy()
  for (let i = 0; i < 400; i += 1) tracker.observe(update(`PC-${i}`, WS_STATUS_ONLINE), 0)
  for (let i = 0; i < 400; i += 1) tracker.observe(update(`PC-${i}`, WS_STATUS_DISCONNECT, 'disconnect'), 1000)
  const due = tracker.collectDueShutdowns(1000 + SHUTDOWN_CONFIRM_MS, NEVER)
  assert.equal(due.length, 400)
  let degraded = 0
  let played = 0
  for (let i = 0; i < due.length; i += 1) {
    const decision = policy.decide('shutdown', 'normal', 100_000, 300)
    if (decision.play) {
      played += 1
      if (decision.degraded) degraded += 1
    }
  }
  assert.ok(degraded <= 1 && played <= 2, `degraded=${degraded} played=${played}`)
})

test('im 20 s sau hello: login/shutdown khong kêu; service_order khong bi anh huong', () => {
  const policy = createSoundPolicy()
  policy.noteHello(50_000)
  assert.deepEqual(policy.decide('login', 'normal', 60_000, 300), { play: false, why: 'quiet_after_hello' })
  assert.deepEqual(policy.decide('shutdown', 'normal', 69_999, 300), { play: false, why: 'quiet_after_hello' })
  assert.equal(policy.decide('service_order', 'normal', 60_000, 300).play, true)
  assert.equal(policy.decide('login', 'normal', 70_000, 300).play, true)
})
