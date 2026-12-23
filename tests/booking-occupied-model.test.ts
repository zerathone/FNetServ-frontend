import assert from 'node:assert/strict'
import test from 'node:test'
import type { Booking } from '../src/api/onlineBooking.ts'
import type { WorkstationRuntime } from '../src/api/workstations.ts'
import {
  OCCUPIED_ALERT_LEAD_MIN,
  findOccupiedBookingAlerts,
  occupiedAlertStartMs,
} from '../src/features/workstations/bookingOccupiedModel.ts'

const MIN = 60_000
// Giờ bắt đầu đơn = 15:00 (giờ máy chủ, ms tuyệt đối tuỳ ý — chỉ quan hệ tương đối mới quan trọng).
const FROM = Date.parse('2026-12-23T15:00:00+07:00')
const TO = FROM + 60 * MIN
const EARLY = 10 // phút vào sớm => mốc báo = 15:00 - 10 - 15 = 14:35

function booking(over: Partial<Booking> = {}): Booking {
  return {
    bookId: 7,
    bookCode: 'DMB6CAEF',
    pc: 'PC03',
    status: 'confirmed',
    from: new Date(FROM).toISOString(),
    to: new Date(TO).toISOString(),
    member: { userId: 55, username: 'owner01' },
    ...over,
  } as Booking
}

function machine(over: Record<string, unknown> = {}): WorkstationRuntime {
  return {
    hostName: 'PC03',
    userId: 99,
    userName: 'TEST02',
    session: { remainingSeconds: null },
    ...over,
  } as unknown as WorkstationRuntime
}

const at = (minutesFromStart: number) => FROM + minutesFromStart * MIN

test('lead time is 15 minutes before the earliest early-login moment', () => {
  assert.equal(OCCUPIED_ALERT_LEAD_MIN, 15)
  assert.equal(occupiedAlertStartMs(FROM, EARLY), at(-25))
  assert.equal(occupiedAlertStartMs(FROM, 0), at(-15))
  assert.equal(occupiedAlertStartMs(FROM, -5), at(-15)) // vào sớm âm => coi như 0
})

test('alerts only from (start - early - 15) minutes, and stays on past the start time', () => {
  const run = (now: number) => findOccupiedBookingAlerts([booking()], [machine()], EARLY, now, now)
  assert.equal(run(at(-26)).length, 0)
  assert.equal(run(at(-25)).length, 1) // đúng mốc: báo
  assert.equal(run(at(-1)).length, 1)
  assert.equal(run(at(0)).length, 1) // tới giờ vẫn còn người ngồi => vẫn báo
  assert.equal(run(at(30)).length, 1)
  assert.equal(run(at(60)).length, 0) // hết khung đặt
})

test('reports the occupant and the booking identity', () => {
  const [alert] = findOccupiedBookingAlerts([booking()], [machine()], EARLY, at(-20), at(-20))
  assert.equal(alert.bookId, 7)
  assert.equal(alert.bookCode, 'DMB6CAEF')
  assert.equal(alert.pc, 'PC03')
  assert.equal(alert.member, 'owner01')
  assert.equal(alert.occupant, 'TEST02')
  assert.equal(alert.alertFromMs, at(-25))
})

test('admin session is named Admin', () => {
  const [alert] = findOccupiedBookingAlerts(
    [booking()],
    [machine({ userId: 0, userName: 'thu ngan' })],
    EARLY,
    at(-20),
    at(-20),
  )
  assert.equal(alert.occupant, 'Admin')
})

test('no alert when the machine is free, offline, or another machine is busy', () => {
  assert.equal(findOccupiedBookingAlerts([booking()], [machine({ session: null })], EARLY, at(-20), at(-20)).length, 0)
  assert.equal(findOccupiedBookingAlerts([booking()], [], EARLY, at(-20), at(-20)).length, 0)
  assert.equal(
    findOccupiedBookingAlerts([booking()], [machine({ hostName: 'PC04' })], EARLY, at(-20), at(-20)).length,
    0,
  )
})

test('host name match is case-insensitive', () => {
  assert.equal(
    findOccupiedBookingAlerts([booking({ pc: 'pc03' })], [machine({ hostName: 'PC03' })], EARLY, at(-20), at(-20)).length,
    1,
  )
})

test('only confirmed bookings alert', () => {
  for (const status of ['pending', 'wait_approval', 'in_use', 'done', 'no_show', 'cancelled', 'rejected'] as const) {
    assert.equal(findOccupiedBookingAlerts([booking({ status })], [machine()], EARLY, at(-20), at(-20)).length, 0, status)
  }
})

test('the owner sitting at the machine is not "occupied by someone else"', () => {
  assert.equal(
    findOccupiedBookingAlerts([booking()], [machine({ userName: 'OWNER01' })], EARLY, at(-20), at(-20)).length,
    0,
  )
})

test('occupant whose time ends before the booking starts does not alert; unknown end or later end does', () => {
  const now = at(-20)
  const endsAt = (minutesFromStart: number) => ({ session: { remainingSeconds: ((at(minutesFromStart) - now) / 1000) | 0 } })
  assert.equal(findOccupiedBookingAlerts([booking()], [machine(endsAt(-5))], EARLY, now, now).length, 0)
  assert.equal(findOccupiedBookingAlerts([booking()], [machine(endsAt(0))], EARLY, now, now).length, 0) // hết đúng giờ đặt
  assert.equal(findOccupiedBookingAlerts([booking()], [machine(endsAt(5))], EARLY, now, now).length, 1)
  assert.equal(findOccupiedBookingAlerts([booking()], [machine()], EARLY, now, now).length, 1) // vãng lai trả sau: không biết giờ hết
})

test('several alerts are sorted by start time then machine name', () => {
  const later = booking({ bookId: 8, bookCode: 'DMLATER1', pc: 'PC01', from: new Date(at(30)).toISOString(), to: new Date(at(90)).toISOString() })
  const sameTimeB = booking({ bookId: 9, bookCode: 'DMSAMEB1', pc: 'PC05' })
  const first = booking({ bookId: 7, pc: 'PC03' })
  const alerts = findOccupiedBookingAlerts(
    [later, sameTimeB, first],
    [machine({ hostName: 'PC01' }), machine({ hostName: 'PC03' }), machine({ hostName: 'PC05' })],
    EARLY,
    at(10),
    at(10),
  )
  assert.deepEqual(alerts.map((a) => a.bookId), [7, 9, 8])
})
