import assert from 'node:assert/strict'
import test from 'node:test'
import type { OperationNotification } from '../src/api/notifications.ts'
import {
  createCountTracker,
  resolveChatCue,
  resolveNotificationCue,
  shouldSoundOnUpdate,
} from '../src/features/sound/cueResolver.ts'

function notification(overrides: Partial<OperationNotification> = {}): OperationNotification {
  return {
    id: 'ntf_1',
    seq: 1,
    type: 'service_request',
    domain: 'order',
    severity: 'attention',
    createdAtMs: 1,
    updatedAtMs: 1,
    hostName: 'PC-01',
    memberId: 0,
    dedupeKey: 'k',
    state: 'new',
    count: 1,
    claimedByStaffId: 0,
    actions: [],
    ...overrides,
  }
}

const OFF = { bookingInfo: false }
const ON = { bookingInfo: true }

test('service_request + meta.orderKind="combo" => combo_order; thieu meta => service_order', () => {
  const combo = resolveNotificationCue(notification({ meta: { orderKind: 'combo' } }), OFF)
  assert.deepEqual(combo, { cue: 'combo_order', variant: 'normal', severity: 'attention' })
  const plain = resolveNotificationCue(notification(), OFF)
  assert.deepEqual(plain, { cue: 'service_order', variant: 'normal', severity: 'attention' })
  const otherKind = resolveNotificationCue(notification({ meta: { orderKind: 'service' } }), OFF)
  assert.equal(otherKind?.cue, 'service_order')
})

test('anh xa type co dinh: service_debit, client_message', () => {
  assert.equal(resolveNotificationCue(notification({ type: 'service_debit', severity: 'urgent' }), OFF)?.cue, 'service_debt')
  assert.equal(resolveNotificationCue(notification({ type: 'client_message' }), OFF)?.cue, 'chat')
})

test('severity di kem cue: workstation_warning attention/urgent => alert normal + severity do', () => {
  assert.deepEqual(resolveNotificationCue(notification({ type: 'workstation_warning', severity: 'attention' }), OFF), {
    cue: 'alert',
    variant: 'normal',
    severity: 'attention',
  })
  assert.deepEqual(resolveNotificationCue(notification({ type: 'workstation_warning', severity: 'urgent' }), OFF), {
    cue: 'alert',
    variant: 'normal',
    severity: 'urgent',
  })
})

test('alert gom du 4 type + 3 type tien (user chot giu o alert)', () => {
  for (const type of [
    'workstation_warning',
    'workstation_mass_disconnect',
    'qr_payment_failed',
    'qr_no_signal',
    'charge_request',
    'online_booking_money_anomaly',
    'online_booking_deposit_kept',
  ]) {
    assert.equal(resolveNotificationCue(notification({ type, severity: 'urgent' }), OFF)?.cue, 'alert', type)
  }
})

test('critical moi type => alert variant critical (ke ca type da anh xa)', () => {
  for (const type of ['service_request', 'service_debit', 'client_message', 'qr_payment_failed', 'type_la', 'qr_payment_success']) {
    const r = resolveNotificationCue(notification({ type, severity: 'critical' }), OFF)
    assert.deepEqual(r, { cue: 'alert', variant: 'critical', severity: 'critical' }, type)
  }
})

test('type la + attention/urgent => alert (giu hanh vi cu); type la + info => null', () => {
  assert.equal(resolveNotificationCue(notification({ type: 'type_la', severity: 'attention' }), OFF)?.cue, 'alert')
  assert.equal(resolveNotificationCue(notification({ type: 'type_la', severity: 'urgent' }), OFF)?.cue, 'alert')
  assert.equal(resolveNotificationCue(notification({ type: 'type_la', severity: 'info' }), OFF), null)
  assert.equal(resolveNotificationCue(notification({ type: 'partner_notice', severity: 'attention' }), OFF)?.cue, 'alert')
})

test('workstation_offline (info) => null (la viec cua S2)', () => {
  assert.equal(resolveNotificationCue(notification({ type: 'workstation_offline', severity: 'info' }), OFF), null)
  assert.equal(resolveNotificationCue(notification({ type: 'qr_payment_success', severity: 'info' }), OFF), null)
})

test('booking: wait_approval luon booking; confirmed/cancelled chi khi bookingInfo bat', () => {
  assert.equal(resolveNotificationCue(notification({ type: 'online_booking_wait_approval' }), OFF)?.cue, 'booking')
  assert.equal(resolveNotificationCue(notification({ type: 'online_booking_wait_approval' }), ON)?.cue, 'booking')
  for (const type of ['online_booking_confirmed', 'online_booking_cancelled']) {
    assert.equal(resolveNotificationCue(notification({ type, severity: 'info' }), OFF), null, `${type} off`)
    assert.equal(resolveNotificationCue(notification({ type, severity: 'info' }), ON)?.cue, 'booking', `${type} on`)
  }
})

test('prefs mac dinh khi khong truyen => bookingInfo tat', () => {
  assert.equal(resolveNotificationCue(notification({ type: 'online_booking_confirmed', severity: 'info' })), null)
})

test('resolveChatCue: dir 2 (so) => chat voi moi kind', () => {
  for (const kind of ['chat', 'cash_request', 'online_request', 'order_check']) {
    assert.deepEqual(resolveChatCue({ convId: 'c1', id: 5, dir: 2, kind }), {
      cue: 'chat',
      variant: 'normal',
      severity: 'attention',
    })
  }
})

test('resolveChatCue: dir 1 / "in" / thieu / sai kieu => null', () => {
  assert.equal(resolveChatCue({ dir: 1, kind: 'chat' }), null)
  assert.equal(resolveChatCue({ dir: 'in', kind: 'chat' }), null)
  assert.equal(resolveChatCue({ dir: '2' }), null)
  assert.equal(resolveChatCue({ kind: 'chat' }), null)
  assert.equal(resolveChatCue(undefined), null)
  assert.equal(resolveChatCue(null), null)
  assert.equal(resolveChatCue('2'), null)
})

test('shouldSoundOnUpdate: 1->2 co; 2->2 (ack/claim/resolve) khong; khong co ban cu khong; giam khong', () => {
  assert.equal(shouldSoundOnUpdate(1, { count: 2 }), true)
  assert.equal(shouldSoundOnUpdate(2, { count: 2 }), false)
  assert.equal(shouldSoundOnUpdate(undefined, { count: 3 }), false)
  assert.equal(shouldSoundOnUpdate(5, { count: 3 }), false)
  assert.equal(shouldSoundOnUpdate(1, { count: Number.NaN }), false)
})

test('count tracker: set/get, cat bot khi vuot gioi han, hello xoa Map', () => {
  const tracker = createCountTracker(3)
  tracker.set('a', 1)
  tracker.set('b', 1)
  tracker.set('c', 1)
  tracker.set('a', 2) // a vua hoat dong -> nam cuoi
  tracker.set('d', 1) // vuot 3 -> cat muc cu nhat (b)
  assert.equal(tracker.size, 3)
  assert.equal(tracker.get('b'), undefined)
  assert.equal(tracker.get('a'), 2)
  assert.equal(tracker.get('d'), 1)
  tracker.clear() // hello
  assert.equal(tracker.size, 0)
  assert.equal(shouldSoundOnUpdate(tracker.get('a'), { count: 3 }), false)
})

test('chuoi su kien: created ghi count, updated tang => keu, ack giu nguyen => im', () => {
  const tracker = createCountTracker()
  const created = notification({ id: 'ntf_9', count: 1 })
  tracker.set(created.id, created.count)
  const second = notification({ id: 'ntf_9', count: 2 })
  assert.equal(shouldSoundOnUpdate(tracker.get(second.id), second), true)
  tracker.set(second.id, second.count)
  const ack = notification({ id: 'ntf_9', count: 2, state: 'acknowledged' })
  assert.equal(shouldSoundOnUpdate(tracker.get(ack.id), ack), false)
})
