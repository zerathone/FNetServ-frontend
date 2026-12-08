import assert from 'node:assert/strict'
import test from 'node:test'
import type { OperationNotification } from '../src/api/notifications.ts'
import {
  DEFAULT_NOTIFICATION_PREFS,
  groupOfType,
  groupSummary,
  NOTIFICATION_GROUPS,
  shouldAlert,
  shouldPlaySound,
  type NotificationPrefs,
} from '../src/features/notifications/notificationPrefsModel.ts'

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

function prefs(overrides: Partial<NotificationPrefs> = {}): NotificationPrefs {
  return { ...DEFAULT_NOTIFICATION_PREFS, groups: {}, types: {}, ...overrides }
}

test('default prefs keep legacy behaviour: every type toasts, no sound', () => {
  for (const group of NOTIFICATION_GROUPS) {
    for (const item of group.types) {
      assert.equal(shouldAlert(prefs(), notification({ type: item.type })), true, item.type)
    }
  }
  assert.equal(shouldPlaySound(prefs(), notification()), false)
})

test('master switch off silences everything except critical', () => {
  const off = prefs({ enabled: false })
  assert.equal(shouldAlert(off, notification()), false)
  assert.equal(shouldAlert(off, notification({ type: 'qr_payment_failed', severity: 'urgent' })), false)
  assert.equal(shouldAlert(off, notification({ type: 'qr_payment_failed', severity: 'critical' })), true)
})

test('group switch off silences its types but keeps their own choices', () => {
  const p = prefs({ groups: { payment: false }, types: { qr_payment_success: false } })
  assert.equal(shouldAlert(p, notification({ type: 'qr_no_signal' })), false)
  assert.equal(shouldAlert(p, notification({ type: 'service_request' })), true)
  const back = { ...p, groups: { payment: true } }
  assert.equal(shouldAlert(back, notification({ type: 'qr_no_signal' })), true)
  assert.equal(shouldAlert(back, notification({ type: 'qr_payment_success', severity: 'info' })), false)
})

test('type switch only affects that type', () => {
  const p = prefs({ types: { workstation_offline: false } })
  assert.equal(shouldAlert(p, notification({ type: 'workstation_offline', severity: 'info' })), false)
  assert.equal(shouldAlert(p, notification({ type: 'workstation_warning', severity: 'urgent' })), true)
})

test('unknown type follows the master switch only', () => {
  assert.equal(groupOfType('brand_new_type'), undefined)
  assert.equal(shouldAlert(prefs(), notification({ type: 'brand_new_type' })), true)
  assert.equal(shouldAlert(prefs({ enabled: false }), notification({ type: 'brand_new_type' })), false)
})

test('sound needs the sound switch, a non-info severity and an allowed type', () => {
  const on = prefs({ sound: true })
  assert.equal(shouldPlaySound(on, notification({ severity: 'attention' })), true)
  assert.equal(shouldPlaySound(on, notification({ type: 'payment_recorded', severity: 'info' })), false)
  assert.equal(shouldPlaySound({ ...on, types: { service_request: false } }, notification()), false)
})

test('groupSummary counts enabled types', () => {
  const payment = NOTIFICATION_GROUPS.find((group) => group.id === 'payment')!
  const { on, total } = groupSummary(prefs({ types: { qr_payment_success: false } }), payment)
  assert.equal(total, payment.types.length)
  assert.equal(on, total - 1)
})

test('ws-alert-classify: workstation_warning carries attention, mass disconnect is a workstation type', () => {
  const warning = NOTIFICATION_GROUPS.flatMap((group) => group.types).find((item) => item.type === 'workstation_warning')!
  assert.deepEqual(warning.severities, ['urgent', 'attention'])

  assert.equal(groupOfType('workstation_mass_disconnect')?.id, 'workstation')
  const mass = groupOfType('workstation_mass_disconnect')!.types.find((item) => item.type === 'workstation_mass_disconnect')!
  assert.equal(mass.label, 'Mất kết nối hàng loạt')
  assert.deepEqual(mass.severities, ['urgent'])

  // Máy chưa có phiên => server gửi `attention`: vẫn toast + có âm báo như mọi mức khác `info`.
  const attention = notification({ type: 'workstation_warning', domain: 'workstation', severity: 'attention' })
  assert.equal(shouldAlert(prefs(), attention), true)
  assert.equal(shouldPlaySound(prefs({ sound: true }), attention), true)
  assert.equal(shouldAlert(prefs({ types: { workstation_warning: false } }), attention), false)
  assert.equal(shouldAlert(prefs({ groups: { workstation: false } }), attention), false)

  // Tắt riêng "Cảnh báo" không tắt "Mất kết nối hàng loạt"; tắt nhóm thì tắt cả hai.
  const massItem = notification({ type: 'workstation_mass_disconnect', domain: 'workstation', severity: 'urgent' })
  assert.equal(shouldAlert(prefs({ types: { workstation_warning: false } }), massItem), true)
  assert.equal(shouldAlert(prefs({ groups: { workstation: false } }), massItem), false)
})

test('catalog has no duplicate type across groups', () => {
  const seen = new Set<string>()
  for (const group of NOTIFICATION_GROUPS) {
    for (const item of group.types) {
      assert.equal(seen.has(item.type), false, `duplicate ${item.type}`)
      seen.add(item.type)
    }
  }
})
