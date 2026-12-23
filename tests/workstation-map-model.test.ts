import assert from 'node:assert/strict'
import test from 'node:test'
import { MAP_DECOR_TYPES, MAP_LABEL_LIMITS, MAP_SHAPE_LIMITS } from '../src/api/workstationMapTypes.ts'
import {
  DECOR_DEFS,
  DEFAULT_LABEL_TEXT,
  DEFAULT_MAP_SETTINGS,
  finalizeLabels,
  isLabel,
  newLabel,
  updateLabelAt,
  MAP_LIMITS,
  autoPlace,
  addRect,
  emptyLayout,
  groupUnplaced,
  isCashierMapEnabled,
  isWallPiece,
  itemAt,
  layoutsEqual,
  minimumSize,
  moveItem,
  parseLayout,
  parseLayoutFile,
  placeHosts,
  placeItem,
  placedHosts,
  rectFromCorners,
  rectSize,
  removeAt,
  removeRectAt,
  resizeLayout,
  resizeRectAt,
  resolveMapSettings,
  serializeLayout,
  setRectLine,
  settingsOf,
  shapesOf,
  unplacedHosts,
  updateSettings,
  wallPieceArms,
} from '../src/features/workstations/map/mapModel.ts'
import {
  EDITOR_ZOOM_DEFAULT_INDEX,
  EDITOR_ZOOM_PX,
  VIEW_ZOOM_DEFAULT_INDEX,
  VIEW_ZOOM_LEVELS,
  clampZoomIndex,
} from '../src/features/workstations/map/mapZoom.ts'

test('placeItem: dat vao o trong, tu choi o da co / ngoai luoi / may da dat (khong phan biet hoa thuong)', () => {
  let layout = emptyLayout(4, 3)
  layout = placeItem(layout, { t: 'pc', host: 'PC-01', c: 0, r: 0 })
  assert.equal(layout.items.length, 1)

  const sameCell = placeItem(layout, { t: 'sofa', c: 0, r: 0 })
  assert.equal(sameCell, layout, 'o da co phan tu => tra nguyen ban cu')

  assert.equal(placeItem(layout, { t: 'sofa', c: 4, r: 0 }), layout, 'ngoai luoi (cot)')
  assert.equal(placeItem(layout, { t: 'sofa', c: 0, r: -1 }), layout, 'ngoai luoi (hang am)')
  assert.equal(placeItem(layout, { t: 'pc', host: 'pc-01', c: 1, r: 0 }), layout, 'may da dat o o khac')

  const decor = placeItem(layout, { t: 'ping_pong', c: 3, r: 2 })
  assert.equal(decor.items.length, 2)
  assert.equal(layout.items.length, 1, 'khong sua ban cu')
})

test('placeItem: chan khi dat du so phan tu toi da', () => {
  let layout = emptyLayout(MAP_LIMITS.maxCols, MAP_LIMITS.maxRows)
  for (let i = 0; i < MAP_LIMITS.maxItems; i += 1) {
    layout = placeItem(layout, { t: 'sofa', c: i % MAP_LIMITS.maxCols, r: Math.floor(i / MAP_LIMITS.maxCols) })
  }
  assert.equal(layout.items.length, MAP_LIMITS.maxItems)
  assert.equal(placeItem(layout, { t: 'sofa', c: 59, r: 39 }), layout)
})

test('moveItem / removeAt', () => {
  let layout = emptyLayout(5, 5)
  layout = placeItem(layout, { t: 'pc', host: 'A', c: 0, r: 0 })
  layout = placeItem(layout, { t: 'bar', c: 1, r: 0 })

  const moved = moveItem(layout, { c: 0, r: 0 }, { c: 4, r: 4 })
  assert.deepEqual(itemAt(moved, 4, 4), { t: 'pc', host: 'A', c: 4, r: 4 })
  assert.equal(itemAt(moved, 0, 0), undefined)

  assert.equal(moveItem(layout, { c: 0, r: 0 }, { c: 1, r: 0 }), layout, 'dich co phan tu')
  assert.equal(moveItem(layout, { c: 2, r: 2 }, { c: 3, r: 3 }), layout, 'nguon trong')
  assert.equal(moveItem(layout, { c: 0, r: 0 }, { c: 9, r: 9 }), layout, 'ngoai luoi')

  const removed = removeAt(layout, 1, 0)
  assert.equal(removed.items.length, 1)
  assert.equal(removeAt(layout, 3, 3), layout, 'o trong => khong doi')
})

test('unplacedHosts / placedHosts giu thu tu va khong phan biet hoa thuong', () => {
  let layout = emptyLayout(4, 4)
  layout = placeItem(layout, { t: 'pc', host: 'pc-02', c: 0, r: 0 })
  assert.deepEqual(unplacedHosts(layout, ['PC-01', 'PC-02', 'PC-03']), ['PC-01', 'PC-03'])
  assert.deepEqual([...placedHosts(layout)], ['PC-02'])
})

test('resizeLayout: khong the thu nho lam mat phan tu; kep ve gioi han', () => {
  let layout = emptyLayout(10, 10)
  layout = placeItem(layout, { t: 'pc', host: 'A', c: 6, r: 3 })
  assert.deepEqual(minimumSize(layout), { cols: 7, rows: 4 })

  const smaller = resizeLayout(layout, 2, 2)
  assert.equal(smaller.cols, 7, 'kep ve toi thieu de chua phan tu')
  assert.equal(smaller.rows, 4)
  assert.equal(smaller.items.length, 1)

  const huge = resizeLayout(layout, 999, 999)
  assert.equal(huge.cols, MAP_LIMITS.maxCols)
  assert.equal(huge.rows, MAP_LIMITS.maxRows)

  assert.equal(resizeLayout(layout, 10, 10), layout, 'khong doi => cung doi tuong')
  assert.equal(resizeLayout(emptyLayout(3, 3), Number.NaN, 5).cols, 1)
})

test('autoPlace: xep may con lai theo hang -> cot, bo qua o da dung, dung khi het cho', () => {
  let layout = emptyLayout(3, 2)
  layout = placeItem(layout, { t: 'wall_h', c: 0, r: 0 })
  layout = placeItem(layout, { t: 'pc', host: 'B', c: 2, r: 0 })

  const result = autoPlace(layout, ['A', 'B', 'C', 'D', 'E', 'F'])
  // o trong: (1,0) (0,1) (1,1) (2,1) => xep A, C, D, E (B da dat) ; F het cho
  assert.equal(result.placed, 4)
  assert.deepEqual(itemAt(result.layout, 1, 0), { t: 'pc', host: 'A', c: 1, r: 0 })
  assert.deepEqual(itemAt(result.layout, 0, 1), { t: 'pc', host: 'C', c: 0, r: 1 })
  assert.deepEqual(itemAt(result.layout, 2, 1), { t: 'pc', host: 'E', c: 2, r: 1 })
  assert.deepEqual(unplacedHosts(result.layout, ['A', 'B', 'C', 'D', 'E', 'F']), ['F'])

  assert.equal(autoPlace(result.layout, ['A', 'B']).placed, 0)
})

test('layoutsEqual bo qua thu tu phan tu', () => {
  const a = placeItem(placeItem(emptyLayout(3, 3), { t: 'bar', c: 0, r: 0 }), { t: 'pc', host: 'X', c: 1, r: 1 })
  const b = placeItem(placeItem(emptyLayout(3, 3), { t: 'pc', host: 'x', c: 1, r: 1 }), { t: 'bar', c: 0, r: 0 })
  assert.equal(layoutsEqual(a, b), true)
  assert.equal(layoutsEqual(a, resizeLayout(b, 4, 3)), false)
  assert.equal(layoutsEqual(a, removeAt(b, 0, 0)), false)
})

test('parseLayout: du lieu server sai hinh dang => null; phan tu rac / ngoai luoi / trung o bi bo', () => {
  assert.equal(parseLayout(null), null)
  assert.equal(parseLayout('x'), null)
  assert.equal(parseLayout({ cols: 0, rows: 3, items: [] }), null)
  assert.equal(parseLayout({ cols: 61, rows: 3, items: [] }), null)
  assert.equal(parseLayout({ cols: 3, rows: 3 }), null)

  const parsed = parseLayout({
    v: 1,
    cols: 3,
    rows: 3,
    items: [
      { t: 'pc', host: 'A', c: 0, r: 0 },
      { t: 'pc', host: 'a', c: 1, r: 0 }, // trung may
      { t: 'sofa', c: 0, r: 0 }, // trung o
      { t: 'ufo', c: 2, r: 2 }, // loai la
      { t: 'bar', c: 9, r: 9 }, // ngoai luoi
      { t: 'wc', c: '1', r: 1 }, // sai kieu
      null,
      { t: 'ping_pong', c: 2, r: 1 },
    ],
  })
  assert.ok(parsed)
  assert.equal(parsed.items.length, 2)
  assert.deepEqual(itemAt(parsed, 2, 1), { t: 'ping_pong', c: 2, r: 1 })
})

test('zoom: toi da 5 muc, tang dan, mac dinh o muc giua (1x = kich thuoc goc), min/max hop ly', () => {
  for (const levels of [VIEW_ZOOM_LEVELS, EDITOR_ZOOM_PX]) {
    assert.ok(levels.length >= 2 && levels.length <= 5, 'thanh truot khong qua 5 muc')
    assert.deepEqual([...levels], [...levels].sort((a, b) => a - b), 'muc tang dan')
  }
  assert.equal(VIEW_ZOOM_LEVELS[VIEW_ZOOM_DEFAULT_INDEX], 1, 'mac dinh thu ngan = kich thuoc goc cua hinh may')
  assert.equal(VIEW_ZOOM_LEVELS[0], 0.5, 'min thu ngan = 50%')
  assert.equal(VIEW_ZOOM_LEVELS[VIEW_ZOOM_LEVELS.length - 1], 1.25, 'max thu ngan = 125%')
  const base = EDITOR_ZOOM_PX[EDITOR_ZOOM_DEFAULT_INDEX]
  assert.equal(EDITOR_ZOOM_PX[0] / base, 0.5, 'min editor = 50% so voi muc mac dinh')
  assert.equal(EDITOR_ZOOM_PX[EDITOR_ZOOM_PX.length - 1] / base, 1.25, 'max editor = 125% so voi muc mac dinh')
  assert.ok(EDITOR_ZOOM_DEFAULT_INDEX >= 0 && EDITOR_ZOOM_DEFAULT_INDEX < EDITOR_ZOOM_PX.length)
})

test('clampZoomIndex: kep ve khoang hop le, gia tri rac => mac dinh', () => {
  assert.equal(clampZoomIndex(-3, 5, 2), 0)
  assert.equal(clampZoomIndex(99, 5, 2), 4)
  assert.equal(clampZoomIndex(3, 5, 2), 3)
  assert.equal(clampZoomIndex(Number.NaN, 5, 2), 2)
  assert.equal(clampZoomIndex(1.5, 5, 2), 2)
})
test('settings: bo cuc cu (khong co settings) / sai kieu => mac dinh BAT; tung truong duoc doc doc lap', () => {
  assert.deepEqual(resolveMapSettings(undefined), DEFAULT_MAP_SETTINGS)
  assert.deepEqual(resolveMapSettings('x'), DEFAULT_MAP_SETTINGS)
  assert.deepEqual(resolveMapSettings({ cashier: 'x' }), DEFAULT_MAP_SETTINGS)
  assert.deepEqual(resolveMapSettings({ cashier: { enabled: 'no' } }), DEFAULT_MAP_SETTINGS, 'sai kieu => mac dinh')
  assert.equal(resolveMapSettings({ cashier: { enabled: false } }).cashier.enabled, false)
  assert.deepEqual(resolveMapSettings({ cashier: { enabled: false, rac: 1 }, rac: 2 }), { cashier: { enabled: false } }, 'chi giu truong biet')

  const old = parseLayout({ cols: 3, rows: 2, items: [] })
  assert.ok(old)
  assert.equal(isCashierMapEnabled(old), true, 'so do da ve truoc khi co thiet lap van dung tai thu ngan')
  assert.equal(isCashierMapEnabled({ v: 1, cols: 1, rows: 1, items: [] }), true)
})

test('settings: updateSettings tra ban moi, khong sua ban cu; khong doi gi => tra nguyen ban; layoutsEqual thay duoc su doi', () => {
  const base = emptyLayout(4, 3)
  const off = updateSettings(base, (s) => ({ ...s, cashier: { ...s.cashier, enabled: false } }))
  assert.notEqual(off, base)
  assert.equal(isCashierMapEnabled(off), false)
  assert.equal(isCashierMapEnabled(base), true, 'khong sua ban cu')
  assert.equal(layoutsEqual(base, off), false, 'doi cong tat => co thay doi chua luu')

  assert.equal(updateSettings(off, (s) => s), off, 'khong doi gi => nguyen ban')
  assert.equal(layoutsEqual(base, { ...base, settings: undefined }), true, 'thieu settings == mac dinh')
  assert.deepEqual(settingsOf(parseLayout({ cols: 3, rows: 2, items: [], settings: { cashier: { enabled: false } } })!), {
    cashier: { enabled: false },
  })
})

test('tuong chu L / chu T: moi loai co dung 2 / 3 nhanh, khong trung nhanh, parseLayout giu lai', () => {
  const pieces = MAP_DECOR_TYPES.filter(isWallPiece)
  assert.equal(pieces.length, 8)
  for (const type of pieces) {
    const arms = wallPieceArms(type)
    assert.equal(arms.length, type.startsWith('wall_l_') ? 2 : 3, type)
    assert.equal(new Set(arms).size, arms.length, type)
    assert.ok(arms.every((arm) => 'nesw'.includes(arm)), type)
  }
  assert.deepEqual(wallPieceArms('wall_t_esw'), ['e', 's', 'w'])
  assert.equal(isWallPiece('wall_h'), false)
  assert.equal(isWallPiece('entrance'), false)

  const layout = parseLayout({
    v: 1, cols: 5, rows: 5,
    items: [{ t: 'wall_l_se', c: 0, r: 0 }, { t: 'wall_t_nsw', c: 1, r: 0 }, { t: 'wall_x_nope', c: 2, r: 0 }],
  })
  assert.deepEqual(layout?.items.map((item) => item.t), ['wall_l_se', 'wall_t_nsw'])
})

test('DECOR_DEFS khop MAP_DECOR_TYPES (khong thieu / thua / trung loai nao)', () => {
  const defs = DECOR_DEFS.map((def) => def.type).sort()
  assert.deepEqual(defs, [...MAP_DECOR_TYPES].sort())
})

test('xuat/nhap file: serialize -> parseLayoutFile tra lai dung bo cuc (ke ca settings), khong bo phan tu nao', () => {
  let layout = emptyLayout(10, 6)
  layout = placeItem(layout, { t: 'pc', host: 'MAY01', c: 0, r: 0 })
  layout = placeItem(layout, { t: 'wall_h', c: 3, r: 2 })
  layout = updateSettings(layout, (s) => ({ ...s, cashier: { ...s.cashier, enabled: false } }))
  const result = parseLayoutFile(serializeLayout(layout))
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.skipped, 0)
  assert.equal(layoutsEqual(result.layout, layout), true)
  assert.equal(settingsOf(result.layout).cashier.enabled, false)
})

test('nhap file: khong phai JSON / sai hinh dang => loi; phan tu rac duoc dem vao skipped', () => {
  const notJson = parseLayoutFile('khong phai json')
  assert.equal(notJson.ok, false)
  assert.equal(parseLayoutFile('{"a":1}').ok, false)
  assert.equal(parseLayoutFile('null').ok, false)
  const mixed = parseLayoutFile(
    JSON.stringify({
      v: 1,
      cols: 4,
      rows: 4,
      items: [
        { t: 'pc', host: 'A', c: 0, r: 0 },
        { t: 'pc', host: 'B', c: 99, r: 0 }, // ngoai luoi
        { t: 'khong_co', c: 1, r: 1 }, // loai la
        'rac',
      ],
    }),
  )
  assert.equal(mixed.ok, true)
  if (!mixed.ok) return
  assert.equal(mixed.layout.items.length, 1)
  assert.equal(mixed.skipped, 3)
})



test('groupUnplaced: tach theo nhom, bo may da xep, sap ten tu nhien, nhom la dung cuoi', () => {
  let layout = emptyLayout(10, 5)
  layout = placeItem(layout, { t: 'pc', host: 'pc-1', c: 0, r: 0 }) // da xep (khong phan biet hoa thuong)
  const registered = [
    { hostName: 'PC-10', machineGroupId: 2 },
    { hostName: 'PC-1', machineGroupId: 2 },
    { hostName: 'PC-2', machineGroupId: 2 },
    { hostName: 'VIP-1', machineGroupId: 1 },
    { hostName: 'X-1', machineGroupId: 9 }, // nhom khong co trong danh sach
  ]
  const groups = [
    { id: 1, name: 'VIP' },
    { id: 2, name: 'Standard' },
    { id: 3, name: 'Rong' }, // het may => bi bo
  ]
  assert.deepEqual(groupUnplaced(layout, registered, groups), [
    { id: 1, name: 'VIP', hosts: ['VIP-1'] },
    { id: 2, name: 'Standard', hosts: ['PC-2', 'PC-10'] },
    { id: 9, name: 'Nhóm 9', hosts: ['X-1'] },
  ])
})

test('placeHosts: dat lien nhau tu o bat dau theo hang -> cot, bo qua o da dung va may da xep, het cho thi bao con lai', () => {
  let layout = emptyLayout(4, 2)
  layout = placeItem(layout, { t: 'wall_h', c: 2, r: 0 })
  layout = placeItem(layout, { t: 'pc', host: 'B', c: 3, r: 1 })
  const result = placeHosts(layout, ['A', 'B', 'C', 'D'], { c: 1, r: 0 })
  // B da xep nen bo; A,C,D vao (1,0), (3,0) [bo (2,0) la tuong], (0,1)
  assert.equal(result.placed, 3)
  assert.equal(result.left, 0)
  assert.deepEqual(
    ['A', 'C', 'D'].map((host) => {
      const item = result.layout.items.find((i) => i.t === 'pc' && i.host === host)
      return item ? `${item.c},${item.r}` : null
    }),
    ['1,0', '3,0', '0,1'],
  )
  // het cho: bat dau o cuoi luoi, 3 may nhung chi con 1 o trong (2,1)
  const tight = placeHosts(layout, ['E', 'F', 'G'], { c: 2, r: 1 })
  assert.equal(tight.placed, 1)
  assert.equal(tight.left, 2)
  // o bat dau ngoai luoi => khong dat gi, khong sua layout
  const outside = placeHosts(layout, ['E'], { c: 9, r: 9 })
  assert.equal(outside.placed, 0)
  assert.equal(outside.layout, layout)
})

// ----- nhan chu (task ws-map-label) -----

test('label: newLabel mac dinh, dat / doi cho giu nguyen thuoc tinh', () => {
  let layout = placeItem(emptyLayout(4, 2), newLabel(1, 0))
  assert.deepEqual(itemAt(layout, 1, 0), { t: 'label', c: 1, r: 0, text: 'Nhãn', font: 'default', size: 14 })
  layout = updateLabelAt(layout, 1, 0, { text: 'Khu VIP', color: '#DC2626', font: 'arial', size: 20 })
  layout = moveItem(layout, { c: 1, r: 0 }, { c: 3, r: 1 })
  assert.deepEqual(itemAt(layout, 3, 1), { t: 'label', c: 3, r: 1, text: 'Khu VIP', color: '#dc2626', font: 'arial', size: 20 })
})

test('label: rot xoay, quan vong, 0 thi khong luu, round-trip qua serialize/parse', () => {
  const base = placeItem(emptyLayout(4, 4), newLabel(0, 0))
  const turned = updateLabelAt(base, 0, 0, { rot: 90 })
  assert.equal((itemAt(turned, 0, 0) as { rot?: number }).rot, 90)
  assert.equal((itemAt(updateLabelAt(turned, 0, 0, { rot: 450 }), 0, 0) as { rot?: number }).rot, 90)
  assert.equal((itemAt(updateLabelAt(turned, 0, 0, { rot: -90 }), 0, 0) as { rot?: number }).rot, 270)
  assert.equal(updateLabelAt(turned, 0, 0, { rot: 90 }), turned)
  const flat = updateLabelAt(turned, 0, 0, { rot: 360 })
  assert.equal('rot' in (itemAt(flat, 0, 0) ?? {}), false)
  assert.equal(layoutsEqual(base, flat), true)
  assert.equal(layoutsEqual(base, turned), false)
  assert.equal(MAP_LABEL_LIMITS.rotMax, 359)
  const back = parseLayout(JSON.parse(serializeLayout(turned)))
  assert.ok(back)
  assert.equal((itemAt(back, 0, 0) as { rot?: number }).rot, 90)
  assert.equal(serializeLayout(flat).includes('rot'), false)
})

test('label: updateLabelAt lam sach / kep gia tri, khong doi gi thi tra ban cu', () => {
  const base = placeItem(placeItem(emptyLayout(3, 1), newLabel(0, 0)), { t: 'sofa', c: 1, r: 0 })
  const next = updateLabelAt(base, 0, 0, { text: 'a\nb\tc' + 'x'.repeat(100), size: 99, font: 'comic' as never })
  const label = itemAt(next, 0, 0)
  assert.ok(label && isLabel(label))
  assert.equal(label.text, ('abc' + 'x'.repeat(100)).slice(0, MAP_LABEL_LIMITS.maxChars))
  assert.equal(label.size, MAP_LABEL_LIMITS.sizeMax)
  assert.equal(label.font, 'default')
  // mau sai bi bo, null = ve mau theo giao dien
  const colored = updateLabelAt(next, 0, 0, { color: '#00ff00' })
  assert.equal((itemAt(colored, 0, 0) as { color?: string }).color, '#00ff00')
  assert.equal('color' in (itemAt(updateLabelAt(colored, 0, 0, { color: null }), 0, 0) ?? {}), false)
  assert.equal('color' in (itemAt(updateLabelAt(next, 0, 0, { color: 'red' }), 0, 0) ?? {}), false)
  // khong doi gi / o khong phai nhan / o trong => tra nguyen ban cu
  assert.equal(updateLabelAt(next, 0, 0, { size: MAP_LABEL_LIMITS.sizeMax }), next)
  assert.equal(updateLabelAt(base, 1, 0, { text: 'x' }), base)
  assert.equal(updateLabelAt(base, 2, 0, { text: 'x' }), base)
  // 60 ky tu tieng Viet (code point) giu du, khong bi cat theo UTF-16
  const vi = updateLabelAt(base, 0, 0, { text: 'ầ'.repeat(61) })
  assert.equal(Array.from((itemAt(vi, 0, 0) as { text: string }).text).length, MAP_LABEL_LIMITS.maxChars)
})

test('label: finalizeLabels cat khoang trang, nhan trong ve chu mac dinh; layoutsEqual thay doi thuoc tinh', () => {
  let layout = placeItem(placeItem(emptyLayout(3, 1), newLabel(0, 0)), newLabel(1, 0))
  layout = updateLabelAt(layout, 0, 0, { text: '  Quầy  ' })
  layout = updateLabelAt(layout, 1, 0, { text: '   ' })
  const final = finalizeLabels(layout)
  assert.equal((itemAt(final, 0, 0) as { text: string }).text, 'Quầy')
  assert.equal((itemAt(final, 1, 0) as { text: string }).text, DEFAULT_LABEL_TEXT)
  assert.equal(finalizeLabels(final), final)
  assert.equal(layoutsEqual(final, updateLabelAt(final, 0, 0, { color: '#123456' })), false)
  assert.equal(layoutsEqual(final, updateLabelAt(final, 0, 0, { font: 'times' })), false)
  assert.equal(layoutsEqual(final, final), true)
})

test('label: parseLayout / file doc phong thu, round-trip qua serializeLayout', () => {
  const raw = {
    v: 1,
    cols: 4,
    rows: 1,
    items: [
      { t: 'label', c: 0, r: 0, text: 'Khu VIP', color: '#ABCDEF', font: 'segoe', size: 24 },
      { t: 'label', c: 1, r: 0, text: 'X', color: 'red', font: 'comic', size: 'big' }, // sai => mac dinh
      { t: 'label', c: 2, r: 0, text: '   ' }, // rong => bo
      { t: 'label', c: 3, r: 0 }, // khong co chu => bo
    ],
  }
  const layout = parseLayout(raw)
  assert.ok(layout)
  assert.equal(layout.items.length, 2)
  assert.deepEqual(itemAt(layout, 0, 0), { t: 'label', c: 0, r: 0, text: 'Khu VIP', color: '#abcdef', font: 'segoe', size: 24 })
  assert.deepEqual(itemAt(layout, 1, 0), { t: 'label', c: 1, r: 0, text: 'X', font: 'default', size: 14 })
  const file = parseLayoutFile(serializeLayout(layout))
  assert.ok(file.ok)
  assert.equal(layoutsEqual(file.layout, layout), true)
  // nhan dang go do (trong) duoc chuan hoa khi xuat file
  const typing = updateLabelAt(layout, 0, 0, { text: '' })
  const exported = parseLayoutFile(serializeLayout(typing))
  assert.ok(exported.ok)
  assert.equal((itemAt(exported.layout, 0, 0) as { text: string }).text, DEFAULT_LABEL_TEXT)
})

// ---- khung chu nhat / vuong (task ws-map-rect) ----

test('rectFromCorners chuan hoa hai o doi goc (keo nguoc van dung) va rectSize', () => {
  const rect = rectFromCorners({ c: 5, r: 4 }, { c: 2, r: 1 }, 'dashed')
  assert.deepEqual(rect, { k: 'rect', c1: 2, r1: 1, c2: 5, r2: 4, line: 'dashed' })
  assert.deepEqual(rectSize(rect), { w: 4, h: 4 }) // vuong
  assert.deepEqual(rectSize(rectFromCorners({ c: 0, r: 0 }, { c: 0, r: 0 })), { w: 1, h: 1 })
  assert.equal(rectFromCorners({ c: 0, r: 0 }, { c: 1, r: 1 }).line, 'solid')
})

test('addRect: dat khung, khung khong chiem o, ngoai luoi / qua gioi han bi tu choi', () => {
  const base = placeItem(emptyLayout(10, 6), { t: 'pc', host: 'PC-1', c: 2, r: 2 })
  const next = addRect(base, rectFromCorners({ c: 1, r: 1 }, { c: 4, r: 3 }))
  assert.equal(shapesOf(next).length, 1)
  assert.ok(itemAt(next, 2, 2)) // may ben trong van con, o van dung duoc
  assert.ok(placeItem(next, { t: 'sofa', c: 3, r: 2 }) !== next) // dat tiep vao o duoi khung van duoc
  assert.equal(addRect(base, rectFromCorners({ c: 8, r: 1 }, { c: 10, r: 3 })), base) // c2 = 10 ngoai luoi 10 cot
  let full = emptyLayout(10, 6)
  for (let i = 0; i < MAP_SHAPE_LIMITS.max; i += 1) full = addRect(full, rectFromCorners({ c: 0, r: 0 }, { c: 1, r: 1 }))
  assert.equal(shapesOf(full).length, MAP_SHAPE_LIMITS.max)
  assert.equal(addRect(full, rectFromCorners({ c: 0, r: 0 }, { c: 1, r: 1 })), full)
  assert.deepEqual(shapesOf(emptyLayout()), []) // bo cuc cu khong co khung
})

test('resizeRectAt keo goc doi cuc, giu kieu net; setRectLine; removeRectAt bo han truong khi het khung', () => {
  const one = addRect(emptyLayout(10, 6), rectFromCorners({ c: 2, r: 1 }, { c: 4, r: 3 }, 'dashed'))
  // keo goc tren-trai ra (1,0) voi goc duoi-phai (4,3) dung yen
  const grown = resizeRectAt(one, 0, { c: 4, r: 3 }, { c: 1, r: 0 })
  assert.deepEqual(shapesOf(grown)[0], { k: 'rect', c1: 1, r1: 0, c2: 4, r2: 3, line: 'dashed' })
  // keo qua goc doi dien => lat khung nhung van hop le
  const flipped = resizeRectAt(one, 0, { c: 2, r: 1 }, { c: 0, r: 0 })
  assert.deepEqual(shapesOf(flipped)[0], { k: 'rect', c1: 0, r1: 0, c2: 2, r2: 1, line: 'dashed' })
  assert.equal(resizeRectAt(one, 0, { c: 2, r: 1 }, { c: 4, r: 3 }), one) // khong doi gi => nguyen ban cu
  assert.equal(resizeRectAt(one, 0, { c: 2, r: 1 }, { c: 12, r: 3 }), one) // ngoai luoi
  assert.equal(resizeRectAt(one, 5, { c: 2, r: 1 }, { c: 3, r: 3 }), one) // chi so khong co
  const solid = setRectLine(one, 0, 'solid')
  assert.equal(shapesOf(solid)[0].line, 'solid')
  assert.equal(setRectLine(solid, 0, 'solid'), solid)
  assert.equal(setRectLine(solid, 3, 'dashed'), solid)
  const two = addRect(one, rectFromCorners({ c: 0, r: 0 }, { c: 0, r: 0 }))
  assert.equal(shapesOf(removeRectAt(two, 0)).length, 1)
  const none = removeRectAt(one, 0)
  assert.equal('shapes' in none, false)
  assert.equal(removeRectAt(one, 9), one)
})

test('khung giu minimumSize / resizeLayout: khong thu nho luoi lam mat khung', () => {
  const layout = addRect(emptyLayout(10, 6), rectFromCorners({ c: 1, r: 1 }, { c: 7, r: 4 }))
  assert.deepEqual(minimumSize(layout), { cols: 8, rows: 5 })
  const shrunk = resizeLayout(layout, 3, 2)
  assert.equal(shrunk.cols, 8)
  assert.equal(shrunk.rows, 5)
})

test('layoutsEqual nhan ra khac nhau o khung; thieu shapes == shapes rong', () => {
  const plain = emptyLayout(10, 6)
  const withRect = addRect(plain, rectFromCorners({ c: 1, r: 1 }, { c: 3, r: 3 }))
  assert.equal(layoutsEqual(plain, withRect), false)
  assert.equal(layoutsEqual(withRect, addRect(plain, rectFromCorners({ c: 3, r: 3 }, { c: 1, r: 1 }))), true)
  assert.equal(layoutsEqual(withRect, setRectLine(withRect, 0, 'dashed')), false)
  assert.equal(layoutsEqual(plain, { ...plain, shapes: [] }), true)
})

test('parseLayout doc khung phong thu: bo khung sai, dao goc nguoc, kieu net la => solid', () => {
  const parsed = parseLayout({
    v: 1,
    cols: 6,
    rows: 4,
    items: [],
    shapes: [
      { k: 'rect', c1: 1, r1: 1, c2: 3, r2: 2, line: 'dashed' },
      { k: 'rect', c1: 4, r1: 3, c2: 2, r2: 0 }, // goc nguoc => dao lai, thieu line => solid
      { k: 'rect', c1: 0, r1: 0, c2: 6, r2: 1 }, // ngoai luoi
      { k: 'rect', c1: 0.5, r1: 0, c2: 1, r2: 1 }, // khong nguyen
      { k: 'circle', c1: 0, r1: 0, c2: 1, r2: 1 }, // kieu la
      { k: 'rect', c1: 0, r1: 0, c2: 1, r2: 1, line: 'dotted' }, // net la => solid
      'rac',
      null,
    ],
  })
  assert.ok(parsed)
  assert.deepEqual(shapesOf(parsed), [
    { k: 'rect', c1: 1, r1: 1, c2: 3, r2: 2, line: 'dashed' },
    { k: 'rect', c1: 2, r1: 0, c2: 4, r2: 3, line: 'solid' },
    { k: 'rect', c1: 0, r1: 0, c2: 1, r2: 1, line: 'solid' },
  ])
  assert.deepEqual(shapesOf(parseLayout({ v: 1, cols: 2, rows: 2, items: [], shapes: 'x' })!), [])
})

test('serializeLayout / parseLayoutFile khu hoi khung; khong khung thi khong co truong shapes', () => {
  const layout = addRect(
    placeItem(emptyLayout(8, 5), { t: 'pc', host: 'A', c: 0, r: 0 }),
    rectFromCorners({ c: 1, r: 1 }, { c: 4, r: 3 }, 'dashed'),
  )
  const text = serializeLayout(layout)
  assert.ok(text.includes('"shapes"'))
  const file = parseLayoutFile(text)
  assert.ok(file.ok)
  assert.equal(file.skipped, 0)
  assert.equal(layoutsEqual(file.layout, layout), true)
  assert.equal(serializeLayout(emptyLayout(8, 5)).includes('shapes'), false)
  // khung sai trong file duoc dem vao skipped
  const bad = parseLayoutFile(JSON.stringify({ v: 1, cols: 3, rows: 3, items: [], shapes: [{ k: 'rect', c1: 0, r1: 0, c2: 9, r2: 9 }] }))
  assert.ok(bad.ok)
  assert.equal(bad.skipped, 1)
})