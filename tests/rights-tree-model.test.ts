import assert from 'node:assert/strict'
import test from 'node:test'
import type { RightsFunction } from '../src/api/staffRoles.ts'
import {
  buildRightsTree,
  closeAncestors,
  extrasToSend,
  getCheckState,
  grantedCodes,
  isFullyLocked,
  sameCodeSet,
  toggleRight,
} from '../src/features/staff-roles/rightsTreeModel.ts'

// Cây mẫu (cùng hình dạng GET /staff/rights; code/parent lẫn số và chuỗi như máy chủ có thể trả):
//   1 Tất cả (gốc, cha = chính nó)
//   ├─ 2 Hội viên
//   │   ├─ 21 Tạo hội viên
//   │   └─ 27 Xem liên hệ
//   └─ 9 Báo cáo
//       └─ 931 Doanh thu ca mình
const fn = (code: string | number, parent: string | number, order: number, granted = false): RightsFunction => ({
  code,
  name: `Q${code}`,
  parentFunction: parent,
  level: 1,
  order,
  granted,
})
const FUNCTIONS: RightsFunction[] = [
  fn(1, 1, 0),
  fn(2, 1, 2),
  fn('21', '2', 1),
  fn(27, 2, 2),
  fn(9, '1', 1),
  fn(931, 9, 1),
]

const build = () => buildRightsTree(FUNCTIONS)

test('dựng cây: gốc tự trỏ vào mình, con xếp theo order, mã số/chuỗi quy về chuỗi', () => {
  const { tree, nodeMap } = build()
  assert.deepEqual(tree.map((n) => n.code), ['1'])
  assert.deepEqual(nodeMap.get('1')?.children.map((n) => n.code), ['9', '2']) // order 1 trước order 2
  assert.deepEqual(nodeMap.get('2')?.children.map((n) => n.code), ['21', '27'])
  assert.equal(nodeMap.get('21')?.parentFunction, '2')
})

test('mã cha không tồn tại ⇒ thành gốc (không mất node)', () => {
  const { tree } = buildRightsTree([fn(5, 999, 0), fn(6, 5, 0)])
  assert.deepEqual(tree.map((n) => n.code), ['5'])
})

test('grantedCodes: lấy các node granted (truthy: bool hoặc số)', () => {
  const set = grantedCodes([fn(1, 1, 0, true), fn(2, 1, 0, false), { ...fn(3, 1, 0), granted: 1 }])
  assert.deepEqual([...set].sort(), ['1', '3'])
})

test('getCheckState: lá theo chính nó; cha tính theo con cháu (all / none / mixed)', () => {
  const { nodeMap } = build()
  const group = nodeMap.get('2')!
  assert.equal(getCheckState(group, new Set()), 'none')
  assert.equal(getCheckState(group, new Set(['21'])), 'mixed')
  assert.equal(getCheckState(group, new Set(['21', '27'])), 'all')
  // không con cháu nào chọn ⇒ theo chính cha
  assert.equal(getCheckState(group, new Set(['2'])), 'all')
})

test('toggle: mixed ⇒ chọn hết, chỉ all mới bỏ chọn; cha cập nhật từ dưới lên', () => {
  const { nodeMap } = build()
  let checked = new Set<string>(['21'])
  checked = toggleRight(nodeMap, checked, '2') // mixed ⇒ chọn hết
  assert.deepEqual([...checked].sort(), ['2', '21', '27'])
  checked = toggleRight(nodeMap, checked, '2') // all ⇒ bỏ hết
  assert.deepEqual([...checked], [])
  // bật đủ con ⇒ cha tự được tick; bỏ một con ⇒ cha bị bỏ
  checked = toggleRight(nodeMap, new Set(['21']), '27')
  assert.ok(checked.has('2'))
  checked = toggleRight(nodeMap, checked, '21')
  assert.ok(!checked.has('2'))
  assert.ok(checked.has('27'))
})

test('toggle: không sửa tập đầu vào; mã không có trong cây ⇒ giữ nguyên', () => {
  const { nodeMap } = build()
  const input = new Set(['21'])
  toggleRight(nodeMap, input, '27')
  assert.deepEqual([...input], ['21'])
  assert.deepEqual([...toggleRight(nodeMap, input, 'khong-co')], ['21'])
})

test('lockedCodes: bỏ tick cha không gỡ được mã khoá; mã không khoá vẫn bỏ được', () => {
  const { nodeMap } = build()
  const locked = new Set(['21'])
  const checked = new Set(['1', '2', '9', '21', '27', '931'])
  const next = toggleRight(nodeMap, checked, '1', locked) // gốc đang all ⇒ bỏ chọn
  assert.ok(next.has('21'), 'mã khoá còn nguyên')
  assert.ok(!next.has('27') && !next.has('931') && !next.has('9'))
})

test('lockedCodes: toggle cha có con khoá — mixed ⇒ chọn hết, rồi all ⇒ chỉ gỡ phần không khoá', () => {
  const { nodeMap } = build()
  const locked = new Set(['21'])
  let checked = new Set(['21'])
  checked = toggleRight(nodeMap, checked, '2', locked)
  assert.deepEqual([...checked].sort(), ['2', '21', '27'])
  checked = toggleRight(nodeMap, checked, '2', locked)
  assert.deepEqual([...checked], ['21'])
})

test('không truyền lockedCodes ⇒ hành vi y hệt trước (kể cả tập rỗng)', () => {
  const { nodeMap } = build()
  const base = new Set(['21', '27', '2'])
  assert.deepEqual([...toggleRight(nodeMap, base, '2')], [...toggleRight(nodeMap, base, '2', new Set())])
})

test('isFullyLocked: chỉ khi node và mọi con cháu đều khoá', () => {
  const { nodeMap } = build()
  assert.equal(isFullyLocked(nodeMap.get('21')!, new Set(['21'])), true)
  assert.equal(isFullyLocked(nodeMap.get('2')!, new Set(['2', '21'])), false) // 27 chưa khoá
  assert.equal(isFullyLocked(nodeMap.get('2')!, new Set(['2', '21', '27'])), true)
  assert.equal(isFullyLocked(nodeMap.get('21')!, undefined), false)
})

test('closeAncestors: thêm mọi mã cha, chống vòng lặp', () => {
  const { nodeMap } = build()
  assert.deepEqual([...closeAncestors(['21'], nodeMap)].sort(), ['1', '2', '21'])
  const loop = buildRightsTree([fn(1, 2, 0), fn(2, 1, 0)]).nodeMap
  assert.deepEqual([...closeAncestors(['1'], loop)].sort(), ['1', '2'])
})

test('extrasToSend: trừ phần vai trò và mã cha của nó (mã cha tự có không bị đếm là quyền thêm)', () => {
  const { nodeMap } = build()
  const roleCodes = new Set(['21'])
  // RightTb thực tế của nhân viên: closeAncestors(role) + 1 quyền thêm (931 và cha của nó 9)
  const checked = new Set(['1', '2', '21', '9', '931'])
  assert.deepEqual(extrasToSend(checked, roleCodes, nodeMap), ['9', '931'])
  assert.deepEqual(extrasToSend(new Set(['1', '2', '21']), roleCodes, nodeMap), [])
})

test('sameCodeSet: bằng nhau không phân biệt thứ tự', () => {
  assert.equal(sameCodeSet(new Set(['a', 'b']), new Set(['b', 'a'])), true)
  assert.equal(sameCodeSet(new Set(['a']), new Set(['a', 'b'])), false)
  assert.equal(sameCodeSet(new Set(['a', 'c']), new Set(['a', 'b'])), false)
})
