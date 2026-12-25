import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_DORMANT_SORT,
  DEFAULT_MIN_GAP_DAYS,
  DEFAULT_RETURNED_SORT,
  NEVER_LOGGED_IN_TEXT,
  buildKpis,
  buildReturnSummary,
  buildTrendChart,
  checkActivityRange,
  checkDormantRange,
  checkRange,
  dayDetail,
  defaultRange,
  filterReturnedByGap,
  formatAvgDays,
  formatCount,
  formatTenths,
  historyNote,
  isPermissionError,
  lastLoginText,
  niceScale,
  parseActivityRaw,
  parseDormantRaw,
  parseMinGapDays,
  pctTenths,
  shareTenths,
  sortDormant,
  sortReturned,
  trendTableRows,
  type ActivityRaw,
  type ReturnedRow,
  type DormantRow,
} from '../src/features/reports/memberActivityModel.ts'
import {
  RETURNED_HEADERS,
  buildDormantExportDoc,
  buildReturnedExportDoc,
  dormantHeaders,
  memberActivityFileBaseName,
} from '../src/features/reports/memberActivityExport.ts'

// ---------- dữ liệu giả đúng schema (KHÔNG phải dữ liệu thật) ----------
const DATES = ['2026-12-01', '2026-12-02', '2026-12-03']

function rawJson(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    from: '2026-12-01',
    to: '2026-12-03',
    dates: DATES,
    history: { earliestLog: '2026-11-01', limited: false },
    snapshot: { total: 10, new: 2, current: 3, old: 5, active7: 4, active30: 6, currentNeverLoggedIn: 1, oldNeverLoggedIn: 2 },
    trend: {
      new: [1, 1, 2],
      current: [3, 3, 3],
      old: [5, 5, 5],
      active7: [4, 4, 4],
      active30: [6, 6, 6],
      dau: [2, 3, 1],
      registered: [0, 1, 1],
      returned: [0, 0, 1],
    },
    returnRate: { oldAtStart: 5, returned: 1 },
    returned: [
      { userId: 1, userName: 'tk_a', fullName: 'Nguyen Van A', phone: '0900000001', recordDate: '2026-01-02', prevLogin: '2026-10-01', returnDate: '2026-12-03', gapDays: 63, returnCount: 1, neverLoggedIn: false },
      { userId: 2, userName: 'tk_b', fullName: '', phone: '', recordDate: '2026-03-04', prevLogin: null, returnDate: '2026-12-02', gapDays: 273, returnCount: 1, neverLoggedIn: true },
      { userId: 3, userName: 'tk_c', fullName: 'Tran C', phone: '0900000003', recordDate: '2026-05-06', prevLogin: '2026-10-20', returnDate: '2026-12-01', gapDays: 42, returnCount: 1, neverLoggedIn: false },
    ],
    ...over,
  }
}

const raw = (over: Record<string, unknown> = {}): ActivityRaw => parseActivityRaw(rawJson(over))

// ---------- chuẩn hoá ----------
test('parseActivityRaw: object và chuỗi JSON cho cùng kết quả', () => {
  const a = parseActivityRaw(rawJson())
  const b = parseActivityRaw(JSON.stringify(rawJson()))
  assert.deepEqual(a, b)
  assert.equal(a.dates.length, 3)
  assert.equal(a.returned.length, 3)
  assert.equal(a.snapshot.old, 5)
})

test('parseActivityRaw: data rỗng / không parse được ⇒ lỗi', () => {
  for (const empty of [undefined, null, '', '   ', []]) {
    assert.throws(() => parseActivityRaw(empty), /không trả dữ liệu/)
  }
  assert.throws(() => parseActivityRaw('{khong phai json'), /không phải JSON/)
  assert.throws(() => parseActivityRaw('[1,2]'), /không phải đối tượng JSON/)
  assert.throws(() => parseActivityRaw(42), /không phải đối tượng JSON/)
})

test('parseActivityRaw: sai hình dạng ⇒ lỗi (trend sai độ dài, ngày không liên tiếp, thiếu snapshot)', () => {
  const trend = (rawJson().trend as Record<string, number[]>)
  assert.throws(() => parseActivityRaw(rawJson({ trend: { ...trend, dau: [1, 2] } })), /xu hướng "dau"/)
  assert.throws(() => parseActivityRaw(rawJson({ dates: ['2026-12-01', '2026-12-03', '2026-12-04'] })), /danh sách ngày sai/)
  assert.throws(() => parseActivityRaw(rawJson({ snapshot: { total: 1 } })), /snapshot|thiếu hoặc sai trường/)
  assert.throws(() => parseActivityRaw(rawJson({ returned: [{ userId: 1 }] })), /dòng 1/)
  const tooMany = Array.from({ length: 32 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`)
  assert.throws(() => parseActivityRaw(rawJson({ dates: tooMany })), /danh sách ngày sai/)
})

test('parseActivityRaw: history.limited + earliestLog null chỉ là ghi chú, không lỗi', () => {
  const r = raw({ history: { earliestLog: null, limited: true } })
  assert.equal(r.history.earliestLog, null)
  assert.equal(r.history.limited, true)
  assert.match(historyNote(r.history) ?? '', /Chưa có nhật ký đăng nhập nào/)
  assert.match(historyNote(r.history) ?? '', /tính vắng từ ngày tạo tài khoản/)
})

test('historyNote: có earliestLog ⇒ nêu ngày; không limited ⇒ null', () => {
  assert.match(historyNote({ earliestLog: '2026-12-17', limited: true }) ?? '', /chỉ còn từ ngày 17\/12\/2026/)
  assert.equal(historyNote({ earliestLog: '2026-11-01', limited: false }), null)
})

test('parseActivityRaw: neverLoggedIn ⇒ prevLogin bị ép null; hiển thị "Không có trong nhật ký"', () => {
  const j = rawJson()
  ;(j.returned as Record<string, unknown>[])[1].prevLogin = '2026-01-01' // sai lệch: neverLoggedIn=true thì phải bỏ qua
  const r = parseActivityRaw(j)
  assert.equal(r.returned[1].prevLogin, null)
  assert.equal(lastLoginText(r.returned[1].neverLoggedIn, r.returned[1].prevLogin), NEVER_LOGGED_IN_TEXT)
  assert.equal(lastLoginText(false, '2026-10-01'), '01/10/2026')
  assert.equal(NEVER_LOGGED_IN_TEXT, 'Không có trong nhật ký')
})

test('parseDormantRaw: object/chuỗi/rỗng', () => {
  const row = { userId: 9, userName: 'u', fullName: '', phone: '', recordDate: '2026-01-01', lastLogin: null, daysAway: 70, remainMoney: 50000, neverLoggedIn: true }
  const a = parseDormantRaw({ asOf: '2026-12-03', old: [row] })
  const b = parseDormantRaw(JSON.stringify({ asOf: '2026-12-03', old: [row] }))
  assert.deepEqual(a, b)
  assert.equal(a.old[0].lastLogin, null)
  assert.throws(() => parseDormantRaw(''), /không trả dữ liệu/)
  assert.throws(() => parseDormantRaw({ asOf: 'x', old: [] }), /thiếu ngày/)
  assert.throws(() => parseDormantRaw({ asOf: '2026-12-03', old: [{ userId: 1 }] }), /dòng 1/)
  assert.deepEqual(parseDormantRaw({ asOf: '2026-12-03', old: [] }).old, [])
})

test('checkActivityRange/checkDormantRange: server được cắt `to` về hôm nay', () => {
  const r = raw()
  checkActivityRange(r, '2026-12-01', '2026-12-03')
  checkActivityRange(r, '2026-12-01', '2026-12-10') // to bị cắt ở server ⇒ vẫn hợp lệ
  assert.throws(() => checkActivityRange(r, '2026-11-30', '2026-12-03'), /không khớp/)
  assert.throws(() => checkActivityRange(r, '2026-12-01', '2026-12-02'), /không khớp/)
  checkDormantRange({ asOf: '2026-12-03', old: [] }, '2026-12-03')
  assert.throws(() => checkDormantRange({ asOf: '2026-12-04', old: [] }, '2026-12-03'), /không khớp/)
})

// ---------- %, KPI ----------
test('shareTenths: ba nhóm luôn cộng đúng 100,0% (1000 phần mười)', () => {
  const cases: [number, number, number][] = [
    [1, 1, 1],
    [2, 3, 5],
    [7, 11, 13],
    [1, 0, 2],
    [333, 333, 334],
    [1, 99999, 1],
    [0, 0, 1],
  ]
  for (const [n, c, o] of cases) {
    const s = shareTenths({ new: n, current: c, old: o })
    assert.ok(s, `${n},${c},${o}`)
    assert.equal(s[0] + s[1] + s[2], 1000, `${n},${c},${o}`)
  }
  assert.deepEqual(shareTenths({ new: 1, current: 1, old: 1 }), [334, 333, 333])
  assert.equal(shareTenths({ new: 0, current: 0, old: 0 }), null)
})

test('formatTenths / pctTenths / formatCount / formatAvgDays', () => {
  assert.equal(formatTenths(423), '42,3%')
  assert.equal(formatTenths(1000), '100,0%')
  assert.equal(formatTenths(5), '0,5%')
  assert.equal(formatTenths(null), '—')
  assert.equal(pctTenths(1, 3), 333)
  assert.equal(pctTenths(5, 0), null)
  assert.equal(formatCount(1234567), '1.234.567')
  assert.equal(formatCount(0), '0')
  assert.equal(formatAvgDays(47.46), '47,5 ngày')
  assert.equal(formatAvgDays(null), '—')
})

test('buildKpis: 6 thẻ, % ba nhóm cộng 100%, dòng "không có trong nhật ký", Active tính trên tổng', () => {
  const kpis = buildKpis(raw().snapshot)
  assert.deepEqual(kpis.map((k) => k.key), ['new', 'current', 'old', 'active7', 'active30', 'total'])
  const pct = (key: string) => Number((kpis.find((k) => k.key === key)?.pctText ?? '').replace(',', '.').replace('%', ''))
  assert.ok(Math.abs(pct('new') + pct('current') + pct('old') - 100) < 1e-9)
  assert.equal(kpis[0].pctText, '20,0%')
  assert.equal(kpis[1].pctText, '30,0%')
  assert.equal(kpis[2].pctText, '50,0%')
  assert.match(kpis[1].note ?? '', /không có trong nhật ký đăng nhập: 1$/)
  assert.match(kpis[2].note ?? '', /không có trong nhật ký đăng nhập: 2$/)
  assert.equal(kpis[3].pctText, '40,0%') // active7 4/10
  assert.equal(kpis[5].pctText, null)
  assert.equal(kpis[5].value, 10)
})

test('buildKpis: không có hội viên ⇒ % là "—", không chia 0', () => {
  const zero = { total: 0, new: 0, current: 0, old: 0, active7: 0, active30: 0, currentNeverLoggedIn: 0, oldNeverLoggedIn: 0 }
  const kpis = buildKpis(zero)
  for (const k of kpis.filter((x) => x.key !== 'total')) assert.equal(k.pctText, '—')
})

// ---------- khách quay lại ----------
test('buildReturnSummary: đếm danh sách ≠ tử số tỷ lệ; trung bình/lớn nhất', () => {
  const s = buildReturnSummary(raw())
  assert.equal(s.count, 3) // returned.length
  assert.equal(s.returnedFromOld, 1)
  assert.equal(s.oldAtStart, 5)
  assert.equal(s.rateText, '20,0%')
  assert.equal(s.maxGap, 273)
  assert.equal(formatAvgDays(s.avgGap), '126,0 ngày') // (63 + 273 + 42) / 3
})

test('buildReturnSummary: oldAtStart = 0 ⇒ tỷ lệ "—"; danh sách rỗng ⇒ trung bình/lớn nhất null', () => {
  const s = buildReturnSummary(raw({ returnRate: { oldAtStart: 0, returned: 0 }, returned: [] }))
  assert.equal(s.rate, null)
  assert.equal(s.rateText, '—')
  assert.equal(s.avgGap, null)
  assert.equal(s.maxGap, null)
  assert.equal(s.count, 0)
})

test('sortReturned: mặc định theo số ngày vắng giảm dần; null/rỗng xếp cuối; không đổi mảng gốc', () => {
  const rows = raw().returned
  const copy = rows.map((r) => r.userId)
  const byGap = sortReturned(rows, DEFAULT_RETURNED_SORT)
  assert.deepEqual(byGap.map((r) => r.userId), [2, 1, 3])
  assert.deepEqual(rows.map((r) => r.userId), copy)
  // prevLogin tăng dần: dòng neverLoggedIn (null) luôn cuối
  assert.deepEqual(sortReturned(rows, { key: 'prevLogin', dir: 'asc' }).map((r) => r.userId), [1, 3, 2])
  assert.deepEqual(sortReturned(rows, { key: 'prevLogin', dir: 'desc' }).map((r) => r.userId), [3, 1, 2])
  // họ tên rỗng luôn cuối kể cả giảm dần
  assert.equal(sortReturned(rows, { key: 'fullName', dir: 'desc' }).at(-1)?.userId, 2)
  assert.equal(sortReturned(rows, { key: 'fullName', dir: 'asc' }).at(-1)?.userId, 2)
  // bỏ sắp xếp ⇒ giữ thứ tự gốc
  assert.deepEqual(sortReturned(rows, null).map((r) => r.userId), [1, 2, 3])
})

test('filterReturnedByGap / parseMinGapDays: lọc "vắng từ N ngày"; mặc định 31 = không lọc', () => {
  const rows: ReturnedRow[] = raw().returned
  assert.equal(DEFAULT_MIN_GAP_DAYS, 31)
  assert.equal(filterReturnedByGap(rows, parseMinGapDays('31')).length, 3)
  assert.equal(filterReturnedByGap(rows, parseMinGapDays('50')).length, 2)
  assert.equal(filterReturnedByGap(rows, parseMinGapDays('63')).length, 2) // biên: gap = 63 vẫn giữ
  assert.equal(filterReturnedByGap(rows, parseMinGapDays('64')).length, 1)
  assert.equal(filterReturnedByGap(rows, parseMinGapDays('1000')).length, 0)
  assert.equal(parseMinGapDays(''), null)
  assert.equal(parseMinGapDays('  '), null)
  assert.equal(parseMinGapDays('abc'), null)
  assert.equal(parseMinGapDays('-5'), null)
  assert.equal(parseMinGapDays('12345'), null)
  assert.equal(filterReturnedByGap(rows, null), rows)
})

test('sortDormant: mặc định số ngày vắng giảm dần, số dư, đăng nhập gần nhất (null cuối)', () => {
  const mk = (id: number, over: Partial<DormantRow>): DormantRow => ({
    userId: id, userName: `u${id}`, fullName: '', phone: '', recordDate: '2026-01-01', lastLogin: '2026-09-01', daysAway: 50, remainMoney: 0, neverLoggedIn: false, ...over,
  })
  const rows = [mk(1, { daysAway: 40, remainMoney: 5000 }), mk(2, { daysAway: 90, lastLogin: null, neverLoggedIn: true }), mk(3, { daysAway: 60, remainMoney: 20000 })]
  assert.deepEqual(sortDormant(rows, DEFAULT_DORMANT_SORT).map((r) => r.userId), [2, 3, 1])
  assert.deepEqual(sortDormant(rows, { key: 'remainMoney', dir: 'desc' }).map((r) => r.userId), [3, 1, 2])
  assert.equal(sortDormant(rows, { key: 'lastLogin', dir: 'asc' }).at(-1)?.userId, 2)
})

// ---------- khoảng ngày / quyền ----------
test('defaultRange + checkRange', () => {
  const today = '2026-12-25'
  assert.deepEqual(defaultRange(today), { from: '2026-11-26', to: '2026-12-25' }) // 30 ngày kết thúc hôm nay
  assert.equal(checkRange('2026-11-26', '2026-12-25', today), null)
  assert.equal(checkRange('2026-11-25', '2026-12-25', today), null) // đúng 31 ngày
  assert.match(checkRange('2026-11-24', '2026-12-25', today) ?? '', /tối đa 31 ngày/)
  assert.match(checkRange('2026-12-25', '2026-12-24', today) ?? '', /không được sau ngày kết thúc/)
  assert.match(checkRange('2026-12-20', '2026-12-26', today) ?? '', /sau hôm nay/)
  assert.match(checkRange('', '2026-12-25', today) ?? '', /chọn khoảng ngày/)
  assert.match(checkRange('1999-01-01', '1999-01-05', today) ?? '', /quá xa/)
  assert.equal(checkRange('2026-12-25', '2026-12-25', today), null)
})

test('isPermissionError: 403 / RBAC_DENIED / không có quyền', () => {
  assert.equal(isPermissionError('Bạn không có quyền xem báo cáo này (403)'), true)
  assert.equal(isPermissionError('RBAC_DENIED'), true)
  assert.equal(isPermissionError('HTTP 500'), false)
  assert.equal(isPermissionError('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'), false)
})

// ---------- biểu đồ ----------
test('niceScale: giá trị 0 ⇒ thang 0..4; số nguyên đẹp', () => {
  assert.deepEqual(niceScale(0), { max: 4, step: 1, ticks: [0, 1, 2, 3, 4] })
  assert.deepEqual(niceScale(NaN).ticks, [0, 1, 2, 3, 4])
  const s = niceScale(21)
  assert.equal(s.max, 30)
  assert.deepEqual(s.ticks, [0, 10, 20, 30])
  const one = niceScale(1)
  assert.equal(one.step, 1)
  assert.equal(one.max, 1)
  const big = niceScale(1234)
  assert.ok(big.max >= 1234)
  assert.equal(big.max % big.step, 0)
  assert.ok(big.ticks.every((t) => Number.isInteger(t)))
})

test('buildTrendChart: giá trị 0 không chia 0, cột/đường nằm trong vùng vẽ', () => {
  const zero = raw({
    trend: { new: [0, 0, 0], current: [0, 0, 0], old: [0, 0, 0], active7: [0, 0, 0], active30: [0, 0, 0], dau: [0, 0, 0], registered: [0, 0, 0], returned: [0, 0, 0] },
  })
  const c = buildTrendChart(zero)
  assert.equal(c.yMax, 4)
  assert.equal(c.days.length, 3)
  for (const d of c.days) {
    assert.equal(d.total, 0)
    for (const s of d.segs) assert.equal(s.h, 0)
  }
  for (const l of c.lines) {
    for (const p of l.points) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
      assert.equal(p.y, c.plotBottom)
    }
  }
})

test('buildTrendChart: cột xếp chồng cộng đúng chiều cao theo thang; đường qua đúng điểm', () => {
  const r = raw()
  const c = buildTrendChart(r)
  const plotH = c.plotBottom - c.plotTop
  assert.ok(c.yMax >= 10) // ngày 3: 2+3+5 = 10 (cao hơn mọi đường) ⇒ thang phủ được 10
  const day = c.days[2]
  assert.equal(day.total, 10)
  const sumH = day.segs.reduce((a, s) => a + s.h, 0)
  assert.ok(Math.abs(sumH - (10 / c.yMax) * plotH) < 1e-6)
  // thứ tự xếp chồng từ dưới lên: old, current, new
  assert.deepEqual(day.segs.map((s) => s.key), ['old', 'current', 'new'])
  assert.ok(Math.abs(day.segs[2].y - (c.plotBottom - (10 / c.yMax) * plotH)) < 1e-6)
  const dau = c.lines.find((l) => l.key === 'dau')
  assert.deepEqual(dau?.points.map((p) => p.value), [2, 3, 1])
  assert.ok(dau?.path.startsWith('M'))
  assert.equal(c.ticks[0].value, 0)
  assert.equal(c.ticks[0].y, c.plotBottom)
})

test('buildTrendChart: một ngày duy nhất vẫn dựng được (đường 1 điểm, tâm cột giữa vùng vẽ)', () => {
  const one = raw({
    from: '2026-12-03',
    dates: ['2026-12-03'],
    trend: { new: [1], current: [2], old: [3], active7: [2], active30: [3], dau: [1], registered: [0], returned: [0] },
  })
  const c = buildTrendChart(one)
  assert.equal(c.days.length, 1)
  assert.ok(Math.abs(c.days[0].x - (c.plotLeft + c.plotRight) / 2) < 1e-9)
  assert.equal(c.days[0].showLabel, true)
  assert.equal(c.lines[0].points.length, 1)
  assert.equal(c.lines[0].path.startsWith('M'), true)
})

test('buildTrendChart: 31 ngày ⇒ nhãn trục X thưa nhưng luôn có nhãn đầu', () => {
  const dates = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)
  const arr = (v: number) => dates.map(() => v)
  const big = raw({
    from: dates[0],
    to: dates[30],
    dates,
    trend: { new: arr(1), current: arr(2), old: arr(3), active7: arr(1), active30: arr(2), dau: arr(1), registered: arr(0), returned: arr(0) },
  })
  const c = buildTrendChart(big)
  const shown = c.days.filter((d) => d.showLabel).length
  assert.ok(shown >= 8 && shown <= 31)
  assert.equal(c.days[0].showLabel, true)
})

test('dayDetail + trendTableRows: đủ số liệu của ngày; ngoài phạm vi ⇒ null', () => {
  const r = raw()
  const d = dayDetail(r, 2)
  assert.equal(d?.title, '03/12/2026')
  assert.deepEqual(d?.rows.find(([k]) => k === 'Khách cũ quay lại'), ['Khách cũ quay lại', '1'])
  assert.deepEqual(d?.rows.find(([k]) => k === 'Tổng hội viên'), ['Tổng hội viên', '10'])
  assert.equal(dayDetail(r, 3), null)
  assert.equal(dayDetail(r, -1), null)
  const rows = trendTableRows(r)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].length, 9)
})

// ---------- xuất ----------
test('buildReturnedExportDoc: bộ lọc mặc định (31 ngày) hoặc không lọc ⇒ KHÔNG ghi dòng "Lọc"', () => {
  const r = raw()
  const at = new Date(2026, 11, 25, 9, 5)
  const rows = sortReturned(r.returned, DEFAULT_RETURNED_SORT)
  for (const minGapDays of [DEFAULT_MIN_GAP_DAYS, null]) {
    const doc = buildReturnedExportDoc({ raw: r, rows, minGapDays, exportedBy: 'Admin', exportedAt: at })
    assert.ok(!doc.filterSummary.some((f) => f.label === 'Lọc'), `minGapDays=${minGapDays}`)
  }
})

test('buildReturnedExportDoc: đủ 8 cột, "Không có trong nhật ký", điện thoại giữ dạng chuỗi, đúng dòng đã lọc/sắp xếp', () => {
  const r = raw()
  const rows = sortReturned(filterReturnedByGap(r.returned, 50), DEFAULT_RETURNED_SORT)
  const doc = buildReturnedExportDoc({ raw: r, rows, minGapDays: 50, exportedBy: ' Admin ', exportedAt: new Date(2026, 11, 25, 9, 5) })
  assert.equal(doc.tables.length, 1)
  assert.deepEqual(doc.tables[0].headers, RETURNED_HEADERS)
  assert.equal(RETURNED_HEADERS.length, 8)
  assert.equal(doc.tables[0].rows.length, 2)
  assert.deepEqual(doc.tables[0].numericCols, [6, 7])
  const first = doc.tables[0].rows[0] // userId 2: neverLoggedIn, gap 273
  assert.equal(first[4], NEVER_LOGGED_IN_TEXT)
  assert.equal(first[6], 273)
  const second = doc.tables[0].rows[1]
  assert.equal(second[2], '0900000001') // chuỗi, giữ số 0 đầu
  assert.equal(typeof second[2], 'string')
  assert.equal(second[3], '02/01/2026')
  assert.equal(second[4], '01/10/2026')
  assert.equal(doc.exportedBy, 'Admin')
  assert.equal(doc.landscape, true)
  assert.equal(doc.dateRangeLabel, '01/12/2026 - 03/12/2026')
  assert.ok(doc.filterSummary.some((f) => f.label === 'Lọc' && /50 ngày/.test(f.value)))
  const grp = doc.filterSummary.find((f) => f.label === 'Phân nhóm')?.value ?? ''
  assert.match(grp, /Mới 2 \(20,0%\)/)
  assert.match(grp, /Cũ 5 \(50,0%\)/)
  assert.match(doc.fileBaseName, /^member-returned_2026-12-01_2026-12-03$/)
})

test('buildDormantExportDoc: ẩn/hiện cột số dư đúng như màn hình', () => {
  const r = raw()
  const old: DormantRow[] = [
    { userId: 1, userName: 'a', fullName: 'A', phone: '0900000009', recordDate: '2026-01-01', lastLogin: '2026-09-01', daysAway: 120, remainMoney: 15000, neverLoggedIn: false },
    { userId: 2, userName: 'b', fullName: '', phone: '', recordDate: '2026-02-01', lastLogin: null, daysAway: 300, remainMoney: 0, neverLoggedIn: true },
  ]
  const dormant = { asOf: '2026-12-03', old }
  const withBal = buildDormantExportDoc({ raw: r, dormant, rows: old, showBalance: true })
  assert.deepEqual(withBal.tables[0].headers, dormantHeaders(true))
  assert.equal(withBal.tables[0].headers.length, 7)
  assert.deepEqual(withBal.tables[0].numericCols, [5, 6])
  assert.equal(withBal.tables[0].rows[0][6], 15000)
  assert.equal(withBal.tables[0].rows[1][4], NEVER_LOGGED_IN_TEXT)
  const noBal = buildDormantExportDoc({ raw: r, dormant, rows: old, showBalance: false })
  assert.equal(noBal.tables[0].headers.includes('Số dư'), false)
  assert.equal(noBal.tables[0].rows[0].length, 6)
  assert.deepEqual(noBal.tables[0].numericCols, [5])
  assert.equal(noBal.dateRangeLabel, 'Tính tại ngày 03/12/2026')
  assert.match(memberActivityFileBaseName('dormant', '2026-12-01', '2026-12-03'), /^member-dormant_/)
})
