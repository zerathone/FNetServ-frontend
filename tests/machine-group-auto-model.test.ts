import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildAutoGroupPlan,
  chunk,
  defaultSelectedPrefixes,
  extractMachinePrefix,
  isProposalActionable,
  normalizeGroupKey,
} from '../src/features/machine-groups/machineGroupAutoModel.ts'

test('extractMachinePrefix lay chu cai dau tien cua ten may', () => {
  assert.equal(extractMachinePrefix('MAY-01'), 'MAY')
  assert.equal(extractMachinePrefix('PC-01'), 'PC')
  assert.equal(extractMachinePrefix('VIP-123'), 'VIP')
  assert.equal(extractMachinePrefix('MOBA-123'), 'MOBA')
  assert.equal(extractMachinePrefix('PC01'), 'PC')
  assert.equal(extractMachinePrefix('vip_7'), 'VIP')
  assert.equal(extractMachinePrefix('VIP2-05'), 'VIP')
  assert.equal(extractMachinePrefix('A01'), 'A')
  assert.equal(extractMachinePrefix('01-PC'), null)
  assert.equal(extractMachinePrefix('123'), null)
  assert.equal(extractMachinePrefix('-PC1'), null)
})

test('normalizeGroupKey bo dau, khoang trang va ky hieu', () => {
  assert.equal(normalizeGroupKey('Vip'), 'VIP')
  assert.equal(normalizeGroupKey(' V.I.P '), 'VIP')
  assert.equal(normalizeGroupKey('Máy-Đẹp'), 'MAYDEP')
})

const machines = [
  { hostName: 'MAY-02', machineGroupId: 0 },
  { hostName: 'MAY-01', machineGroupId: 0 },
  { hostName: 'MAY-10', machineGroupId: 0 },
  { hostName: 'PC-01', machineGroupId: 1 },
  { hostName: 'PC01', machineGroupId: 1 },
  { hostName: 'VIP-123', machineGroupId: 1 },
  { hostName: 'MOBA-123', machineGroupId: 9 },
  { hostName: '01-LAB', machineGroupId: 0 },
]

test('buildAutoGroupPlan gom theo tien to, nhom da co duoc khop theo ten', () => {
  const plan = buildAutoGroupPlan(machines, [
    { id: 1, name: 'Pc' },
    { id: 2, name: 'Vip' },
  ])
  assert.deepEqual(
    plan.proposals.map((p) => [p.prefix, p.machines.length]),
    [
      ['MAY', 3],
      ['PC', 2],
      ['MOBA', 1],
      ['VIP', 1],
    ],
  )
  assert.deepEqual(plan.unclassified, ['01-LAB'])

  const may = plan.proposals.find((p) => p.prefix === 'MAY')!
  assert.equal(may.existingGroupId, null)
  assert.deepEqual(may.machines, ['MAY-01', 'MAY-02', 'MAY-10']) // sap theo so tu nhien
  assert.equal(may.toMove.length, 3)
  assert.equal(may.leavingOtherGroup, 0)

  // PC da nam dung nhom #1 => khong con viec
  const pc = plan.proposals.find((p) => p.prefix === 'PC')!
  assert.equal(pc.existingGroupId, 1)
  assert.equal(pc.groupName, 'Pc')
  assert.equal(pc.toMove.length, 0)
  assert.equal(isProposalActionable(pc), false)

  // VIP-123 dang o nhom #1 (khac) => chuyen se doi gia, phai bao
  const vip = plan.proposals.find((p) => p.prefix === 'VIP')!
  assert.equal(vip.existingGroupId, 2)
  assert.deepEqual(vip.toMove, ['VIP-123'])
  assert.equal(vip.leavingOtherGroup, 1)

  // MOBA-123 o nhom #9 khong ton tai (nhom da xoa) => khong tinh la roi nhom khac
  const moba = plan.proposals.find((p) => p.prefix === 'MOBA')!
  assert.equal(moba.existingGroupId, null)
  assert.equal(moba.leavingOtherGroup, 0)
})

test('ten tien to qua dai khong tu tao nhom', () => {
  const plan = buildAutoGroupPlan([{ hostName: `${'A'.repeat(26)}-1`, machineGroupId: 0 }], [])
  assert.equal(plan.proposals[0].nameTooLong, true)
  assert.equal(isProposalActionable(plan.proposals[0]), false)
})

test('defaultSelectedPrefixes ton trong tran so nhom', () => {
  const plan = buildAutoGroupPlan(machines, [
    { id: 1, name: 'Pc' },
    { id: 2, name: 'Vip' },
  ])
  // Con 2 cho: MAY (3 may) + MOBA (1 may) la nhom moi; VIP la nhom co san; PC khong con viec.
  assert.deepEqual(defaultSelectedPrefixes(plan, 2, 4), ['MAY', 'MOBA', 'VIP'])
  // Con 1 cho: chi MAY (nhieu may nhat) duoc tick; nhom co san van tick.
  assert.deepEqual(defaultSelectedPrefixes(plan, 2, 3), ['MAY', 'VIP'])
  // Day 20/20: khong nhom moi nao duoc tick.
  assert.deepEqual(defaultSelectedPrefixes(plan, 20, 20), ['VIP'])
})

test('chunk chia lo', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(chunk([], 3), [])
})
