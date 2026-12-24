import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createOccupiedAlertTracker,
  OCCUPIED_FORGET_MS,
  occupiedAlertKey,
  occupiedSoundActive,
} from '../src/features/sound/occupiedAlertSoundModel.ts'

const A = { bookId: 1, pc: 'PC-05', occupant: 'khach1' }
const B = { bookId: 2, pc: 'PC-06', occupant: 'khach2' }

test('khoa cang bao: bookId + pc (khong phan biet hoa thuong) + occupant', () => {
  assert.equal(occupiedAlertKey(A), occupiedAlertKey({ ...A, pc: 'pc-05' }))
  assert.notEqual(occupiedAlertKey(A), occupiedAlertKey({ ...A, occupant: 'khach9' }))
  assert.notEqual(occupiedAlertKey(A), occupiedAlertKey({ ...A, bookId: 3 }))
})

test('lan quan sat dau chi ghi nhan hien trang (khong keu); canh bao MOI sau do => dung 1 tieng', () => {
  const tracker = createOccupiedAlertTracker()
  assert.deepEqual(tracker.observe([A], 0), [], 'hien trang luc khoi dong khong keu')
  assert.deepEqual(tracker.observe([A, B], 10_000), [B])
})

test('cung canh bao ton tai qua nhieu nhip => khong keu lai', () => {
  const tracker = createOccupiedAlertTracker()
  tracker.observe([], 0)
  assert.deepEqual(tracker.observe([A], 10_000), [A])
  for (let t = 20_000; t <= 300_000; t += 10_000) assert.deepEqual(tracker.observe([A], t), [], `t=${t}`)
})

test('don da vao may / huy / doi may (canh bao bien mat) => khong keu lai; nhap nhay ngan khong tinh la moi', () => {
  const tracker = createOccupiedAlertTracker()
  tracker.observe([], 0)
  assert.deepEqual(tracker.observe([A], 1_000), [A])
  assert.deepEqual(tracker.observe([], 11_000), [], 'canh bao mat (don in_use / huy / doi may) => khong keu')
  assert.deepEqual(tracker.observe([], 21_000), [])
  // hien lai trong 60 s (du lieu chap chon) => khong keu
  assert.deepEqual(tracker.observe([A], 30_000), [])
  // het han nho: vang lau hon OCCUPIED_FORGET_MS roi hien lai => la canh bao moi
  tracker.observe([], 40_000)
  tracker.observe([], 40_000 + OCCUPIED_FORGET_MS)
  assert.deepEqual(tracker.observe([A], 40_000 + OCCUPIED_FORGET_MS + 10_000), [A])
})

test('doi nguoi ngoi may (occupant moi) la canh bao moi', () => {
  const tracker = createOccupiedAlertTracker()
  tracker.observe([], 0)
  tracker.observe([A], 1_000)
  assert.deepEqual(tracker.observe([{ ...A, occupant: 'nguoi-khac' }], 11_000), [{ ...A, occupant: 'nguoi-khac' }])
})

test('hai canh bao moi cung nhip => tra du 2 (provider chi goi engine MOT lan)', () => {
  const tracker = createOccupiedAlertTracker()
  tracker.observe([], 0)
  assert.equal(tracker.observe([A, B], 1_000).length, 2)
})

test('reset (tat cue / dang xuat): bat lai se ghi nhan hien trang nhu lan dau', () => {
  const tracker = createOccupiedAlertTracker()
  tracker.observe([], 0)
  tracker.observe([A], 1_000)
  tracker.reset()
  assert.deepEqual(tracker.observe([A], 100_000), [])
})

test('cue tat / am thanh tat / chua dang nhap => khong poll them gi', () => {
  assert.equal(occupiedSoundActive({ hasToken: true, effectiveEnabled: true, cueEnabled: true }), true)
  assert.equal(occupiedSoundActive({ hasToken: true, effectiveEnabled: true, cueEnabled: false }), false)
  assert.equal(occupiedSoundActive({ hasToken: true, effectiveEnabled: false, cueEnabled: true }), false)
  assert.equal(occupiedSoundActive({ hasToken: false, effectiveEnabled: true, cueEnabled: true }), false)
})
