import assert from 'node:assert/strict'
import test from 'node:test'
import type { LabelGroup, LabelItem, MemberLabels } from '../src/api/labels.ts'
import {
  canSetMemberLabel,
  currentMemberLabelId,
  describeLabelError,
  findMemberSourceGroup,
  groupMoveBody,
  groupSaveBody,
  groupsFor,
  isLabelsUnavailable,
  isSystemAssigned,
  itemSaveBody,
  labelFlag,
  memberSetBody,
  memberSourceName,
  memberSourceOptions,
  nextSortOrder,
  normalizeLabelCode,
  planSortMove,
  validateLabelCode,
  validateLabelDraft,
  validateLabelName,
} from '../src/features/labels/labelsModel.ts'

function item(labelId: number, sortOrder: number, extra: Partial<LabelItem> = {}): LabelItem {
  return { labelId, code: `L${labelId}`, name: `Nhãn ${labelId}`, description: '', color: '', sortOrder, active: 1, isSystem: 0, ...extra }
}

function group(labelId: number, labels: LabelItem[], extra: Partial<LabelGroup> = {}): LabelGroup {
  return {
    labelId,
    code: `G${labelId}`,
    name: `Nhóm ${labelId}`,
    description: '',
    appliesTo: 1,
    selectMode: 1,
    isRequired: 0,
    color: '',
    sortOrder: 100,
    active: 1,
    isSystem: 0,
    labels,
    ...extra,
  }
}

test('labelFlag reads both numeric and boolean flags', () => {
  assert.equal(labelFlag(1), true)
  assert.equal(labelFlag(true), true)
  assert.equal(labelFlag(0), false)
  assert.equal(labelFlag(false), false)
  assert.equal(labelFlag(undefined), false)
})

test('code is upper-cased, stripped to A-Z 0-9 _ and capped at 30', () => {
  assert.equal(normalizeLabelCode('ban be-1'), 'BANBE1')
  assert.equal(normalizeLabelCode('google_map'), 'GOOGLE_MAP')
  assert.equal(normalizeLabelCode('a'.repeat(40)).length, 30)
  assert.equal(validateLabelCode(''), 'Mã không được để trống.')
  assert.equal(validateLabelCode('FZONE'), null)
  assert.notEqual(validateLabelCode('fzone'), null)
  assert.notEqual(validateLabelCode('A B'), null)
})

test('name and draft validation', () => {
  assert.notEqual(validateLabelName('   '), null)
  assert.notEqual(validateLabelName('x'.repeat(61)), null)
  assert.equal(validateLabelName('Facebook'), null)
  const draft = { code: 'TIKTOK', name: 'TikTok', description: '', color: '#2563EB', selectMode: 1 }
  assert.equal(validateLabelDraft(draft, true, 'nhãn'), null)
  assert.notEqual(validateLabelDraft({ ...draft, color: 'red' }, true, 'nhãn'), null)
  // Sửa: mã bị khoá nên không kiểm mã dù rỗng.
  assert.equal(validateLabelDraft({ ...draft, code: '' }, false, 'nhãn'), null)
  assert.notEqual(validateLabelDraft({ ...draft, code: '' }, true, 'nhãn'), null)
})

test('groupsFor filters by appliesTo and inactive, sorts by sortOrder then id', () => {
  const source = group(1, [item(12, 20), item(11, 10), item(13, 30, { active: 0 })], { appliesTo: 1, sortOrder: 5 })
  const options = group(2, [item(21, 1)], { appliesTo: 2 })
  const off = group(3, [], { appliesTo: 1, active: 0, sortOrder: 1 })
  const shown = groupsFor([options, off, source], 1, false)
  assert.deepEqual(shown.map((g) => g.labelId), [1])
  assert.deepEqual(shown[0].labels.map((l) => l.labelId), [11, 12])
  const all = groupsFor([options, off, source], 1, true)
  assert.deepEqual(all.map((g) => g.labelId), [3, 1])
  assert.deepEqual(all[1].labels.map((l) => l.labelId), [11, 12, 13])
})

test('nextSortOrder appends after the largest value', () => {
  assert.equal(nextSortOrder([]), 10)
  assert.equal(nextSortOrder([item(1, 10), item(2, 40)]), 50)
  assert.equal(nextSortOrder([item(1, 9995)]), 9999)
})

test('planSortMove swaps neighbours when sortOrder values are distinct', () => {
  const list = [item(1, 10), item(2, 20), item(3, 30)]
  assert.deepEqual(planSortMove(list, 2, -1), [
    { labelId: 2, sortOrder: 10 },
    { labelId: 1, sortOrder: 20 },
  ])
  assert.deepEqual(planSortMove(list, 2, 1), [
    { labelId: 2, sortOrder: 30 },
    { labelId: 3, sortOrder: 20 },
  ])
  assert.deepEqual(planSortMove(list, 1, -1), [])
  assert.deepEqual(planSortMove(list, 3, 1), [])
  assert.deepEqual(planSortMove(list, 99, 1), [])
})

test('planSortMove renumbers when sortOrder has duplicates (only changed items)', () => {
  const list = [item(1, 100), item(2, 100), item(3, 100)]
  // thứ tự thấy: 1,2,3 -> đưa 3 lên trên 2 => 1,3,2 => 10,20,30
  assert.deepEqual(planSortMove(list, 3, -1), [
    { labelId: 1, sortOrder: 10 },
    { labelId: 3, sortOrder: 20 },
    { labelId: 2, sortOrder: 30 },
  ])
})

test('save bodies never carry immutable fields when editing', () => {
  const g = group(7, [], { code: 'MEMBER_SOURCE', appliesTo: 1, isRequired: 1, sortOrder: 5 })
  const draft = { code: 'IGNORED', name: ' Nguồn khách ', description: ' d ', color: '', selectMode: 1 }
  const edit = groupSaveBody(draft, g, 1, 99)
  assert.equal(edit.labelId, 7)
  assert.equal('code' in edit, false)
  assert.equal('appliesTo' in edit, false)
  assert.equal(edit.name, 'Nguồn khách')
  assert.equal(edit.sortOrder, 5)
  assert.equal(edit.isRequired, 1)
  const created = groupSaveBody(draft, null, 2, 99)
  assert.equal(created.parentId, 0)
  assert.equal(created.appliesTo, 2)
  assert.equal(created.code, 'IGNORED')
  assert.equal(created.sortOrder, 99)

  const it = item(11, 20, { code: 'FZONE' })
  const itemEdit = itemSaveBody({ ...draft, name: 'FZone' }, it, 7, 99)
  assert.equal(itemEdit.labelId, 11)
  assert.equal('code' in itemEdit, false)
  assert.equal(itemEdit.sortOrder, 20)
  const itemNew = itemSaveBody({ ...draft, code: 'TIKTOK' }, null, 7, 60)
  assert.equal(itemNew.parentId, 7)
  assert.equal(itemNew.code, 'TIKTOK')
})

test('move body keeps name, description and color so reordering does not erase them', () => {
  const g = group(7, [], { description: 'mô tả', color: '#16A34A', selectMode: 2, isRequired: 1 })
  assert.deepEqual(groupMoveBody(g, 40), {
    labelId: 7,
    name: 'Nhóm 7',
    description: 'mô tả',
    color: '#16A34A',
    selectMode: 2,
    isRequired: 1,
    sortOrder: 40,
  })
})

test('server error codes map to Vietnamese sentences', () => {
  assert.match(describeLabelError({ code: 'code_immutable', message: 'x' }), /Mã không đổi được/)
  assert.match(describeLabelError({ code: 'system_label' }), /hệ thống/)
  assert.match(describeLabelError({ code: 'labels_unavailable' }), /bảng nhãn/)
  assert.equal(describeLabelError({ message: 'Tên đã tồn tại.' }), 'Tên đã tồn tại.')
  assert.equal(describeLabelError(undefined), 'Không thực hiện được, thử lại sau.')
  assert.equal(isLabelsUnavailable({ code: 'labels_unavailable' }), true)
  assert.equal(isLabelsUnavailable(new Error('x')), false)
})

test('member source: group lookup, options keep a disabled current label, naming', () => {
  const source = group(1, [item(12, 20), item(11, 10), item(13, 30, { active: 0 })], { code: 'MEMBER_SOURCE' })
  const groups = [group(2, [], { appliesTo: 2, code: 'MEMBER_SOURCE' }), source]
  assert.equal(findMemberSourceGroup(groups)?.labelId, 1)
  assert.equal(findMemberSourceGroup([]), null)
  assert.equal(findMemberSourceGroup(undefined), null)
  assert.deepEqual(memberSourceOptions(source, 0).map((l) => l.labelId), [11, 12])
  assert.deepEqual(memberSourceOptions(source, 13).map((l) => l.labelId), [11, 12, 13])
  assert.deepEqual(memberSourceOptions(null, 0), [])
  assert.equal(memberSourceName(source, 12), 'Nhãn 12')
  assert.equal(memberSourceName(source, 0), 'Chưa rõ')
  assert.equal(memberSourceName(null, 12), 'Chưa rõ')
})

test('member labels: current value, system-assigned note, set body', () => {
  const member: MemberLabels = {
    userId: 5,
    groups: [{ groupId: 1, labelIds: [11], staffId: 0, createDate: '2026-12-26 10:00:00' }],
  }
  assert.equal(currentMemberLabelId(member, 1), 11)
  assert.equal(currentMemberLabelId(member, 2), 0)
  assert.equal(currentMemberLabelId(undefined, 1), 0)
  assert.equal(isSystemAssigned(member, 1), true)
  assert.equal(isSystemAssigned({ ...member, groups: [{ ...member.groups[0], staffId: 3 }] }, 1), false)
  assert.equal(isSystemAssigned({ ...member, groups: [{ ...member.groups[0], labelIds: [] }] }, 1), false)
  assert.deepEqual(memberSetBody(5, 1, 11), { userId: 5, groupId: 1, labelIds: [11] })
  assert.deepEqual(memberSetBody(5, 1, 0), { userId: 5, groupId: 1, labelIds: [] })
})

test('member label permission needs any of 21, 22, 223', () => {
  assert.equal(canSetMemberLabel((code) => code === 21), true)
  assert.equal(canSetMemberLabel((code) => code === 223), true)
  assert.equal(canSetMemberLabel((code) => code === 23), false)
})
