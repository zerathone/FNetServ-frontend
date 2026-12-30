import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_SHIFTS,
  HEAT_ALPHA_MAX,
  HEAT_ALPHA_MIN,
  addDays,
  aggregate,
  checkHeatmapRange,
  isValidYmd,
  buildScale,
  cellState,
  cellValue,
  colorLevel,
  formatHours,
  hasAnyData,
  formatMoneyCompact,
  formatMoneyFull,
  formatPercent,
  heatColors,
  hourOrder,
  inclusiveDaySpan,
  isWeekend,
  monthRange,
  moneyDetail,
  occupancyDetail,
  parseHeatmapRaw,
  scaleValues,
  shiftHours,
  shiftIndexOfHour,
  shiftLength,
  shiftMonth,
  shiftRangeLabel,
  shiftWeek,
  validateShiftConfig,
  weekRange,
  weekdayLong,
  weekdayOf,
  weekdayShort,
  type HeatmapRaw,
  type Metric,
  type ShiftConfig,
} from '../src/features/reports/hourlyHeatmapModel.ts'

// ---------- dữ liệu mẫu ----------
const grid = (rows: number, f: (d: number, h: number) => number) =>
  Array.from({ length: rows }, (_, d) => Array.from({ length: 24 }, (_, h) => f(d, h)))

function makeRaw(dates: string[], machineCount = 100, f = (d: number, h: number) => (d + 1) * 1000 + h * 10): HeatmapRaw {
  const n = dates.length
  const block = (k: number) => ({
    amt: grid(n, (d, h) => f(d, h) * k),
    cnt: grid(n, (d, h) => (d + h) % 5),
    usr: grid(n, (d, h) => (d + h) % 4),
  })
  return {
    from: dates[0],
    to: dates[n - 1],
    dates,
    machineCount,
    money: { all: block(3), topup: block(2), svc: block(1) },
    online: {
      machines: grid(n, (d, h) => (d * 7 + h * 3) % (machineCount + 1)),
      sessions: grid(n, (_d, h) => h % 6),
      minutes: grid(n, (_d, h) => (h % 6) * 20),
    },
    newAccounts: Array.from({ length: n }, (_, d) => d),
  }
}
const month = (ym: string) => {
  const { from, to } = monthRange(ym)
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}
const NOW_FAR = new Date(2100, 0, 1)

// ---------- khung ca: vector B2 4.4 ----------
const cfg = (s: number[]): ShiftConfig => ({ s, n: s.map((_, i) => `C${i}`) })

test('shiftIndexOfHour: bảng vector B2 4.4', () => {
  const table: [number[], [number, number][]][] = [
    [[8, 16, 0], [[8, 0], [15, 0], [16, 1], [23, 1], [0, 2], [7, 2]]],
    [[0], Array.from({ length: 24 }, (_, h): [number, number] => [h, 0])],
    [[22, 6, 14], [[22, 0], [23, 0], [0, 0], [5, 0], [6, 1], [13, 1], [14, 2], [21, 2]]],
    [[8, 9, 10, 11, 12], [[8, 0], [9, 1], [12, 4], [23, 4], [0, 4], [7, 4]]],
  ]
  for (const [s, cases] of table) {
    for (const [h, idx] of cases) assert.equal(shiftIndexOfHour(cfg(s), h), idx, `s=${s} h=${h}`)
  }
})

test('validateShiftConfig: cấu hình không hợp lệ bị từ chối', () => {
  const bad: unknown[] = [
    { s: [], n: [] },
    { s: [1, 2, 3, 4, 5, 6], n: ['a', 'b', 'c', 'd', 'e', 'f'] },
    { s: [8, 8], n: ['a', 'b'] },
    { s: [8, 16, 8], n: ['a', 'b', 'c'] },
    { s: [8, 7, 0], n: ['a', 'b', 'c'] },
    { s: [24], n: ['a'] },
    { s: [-1], n: ['a'] },
    { s: [8.5], n: ['a'] },
    { s: ['8'], n: ['a'] },
    { s: [8, 16], n: ['a'] },
    { s: [8], n: [''] },
    { s: [8], n: ['   '] },
    { s: [8], n: ['12345678901'] },
    { s: [8], n: ['A\nB'] },
    { s: [8], n: ['A"B'] },
    { s: [8], n: ['A\\B'] },
    { s: [8], n: ['Ca \u{1F600}'] },
    { s: [8], n: [5] },
    null,
    'x',
    { s: [8] },
  ]
  for (const c of bad) assert.notEqual(validateShiftConfig(c), null, JSON.stringify(c))
})

test('validateShiftConfig: cấu hình hợp lệ', () => {
  assert.equal(validateShiftConfig(DEFAULT_SHIFTS), null)
  assert.equal(validateShiftConfig({ s: [22, 6, 14], n: ['Đêm', 'Sáng', 'Chiều'] }), null)
  assert.equal(validateShiftConfig({ s: [8], n: ["Ca 'A'"] }), null)
  assert.equal(validateShiftConfig({ s: [8], n: ['ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿ'] }), null) // 10 ký tự 3 byte
  assert.equal(validateShiftConfig({ s: [8, 9, 10, 11, 12], n: ['Tiếng Việt', 'Đêm khuya', 'Sáng sớm', 'Trưa nắng', 'Chiều tối'] }), null)
  assert.equal(validateShiftConfig({ s: [8], n: ['  Sáng  '] }), null) // trim
})

test('hourOrder / shiftHours / shiftLength / shiftRangeLabel', () => {
  assert.deepEqual(hourOrder(DEFAULT_SHIFTS), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(shiftHours(DEFAULT_SHIFTS, 1), [16, 17, 18, 19, 20, 21, 22, 23])
  assert.deepEqual(shiftHours(DEFAULT_SHIFTS, 2), [0, 1, 2, 3, 4, 5, 6, 7])
  const c = cfg([22, 6, 14])
  assert.deepEqual(shiftHours(c, 0), [22, 23, 0, 1, 2, 3, 4, 5])
  assert.equal(shiftLength(c, 1), 8)
  assert.equal(shiftLength(cfg([8, 9, 10, 11, 12]), 0), 1)
  assert.equal(shiftLength(cfg([8, 9, 10, 11, 12]), 4), 20)
  assert.equal(shiftRangeLabel(DEFAULT_SHIFTS, 0), '8h–16h')
  assert.equal(shiftRangeLabel(DEFAULT_SHIFTS, 2), '0h–8h')
  assert.equal(shiftRangeLabel(cfg([8]), 0), 'Cả ngày')
  assert.deepEqual(hourOrder(cfg([0])), Array.from({ length: 24 }, (_, i) => i))
})

// ---------- parse ----------
test('parseHeatmapRaw: object, chuỗi JSON, dữ liệu hỏng', () => {
  const raw = makeRaw(['2026-12-01', '2026-12-02'])
  assert.equal(parseHeatmapRaw(raw).dates.length, 2)
  assert.equal(parseHeatmapRaw(JSON.stringify(raw)).machineCount, 100)

  const bad = (mut: (o: Record<string, unknown>) => void) => {
    const o = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>
    mut(o)
    assert.throws(() => parseHeatmapRaw(o), Error)
  }
  // data rỗng của type 44 = tham số sai hoặc lỗi DB phía server (BE trả status 1 + data rỗng) ⇒ LỖI, không phải "chưa có dữ liệu".
  // Tháng/tuần thật sự không có số liệu thì server vẫn trả ma trận toàn 0 (xem hasAnyData).
  const emptyMsg = /rỗng/
  assert.throws(() => parseHeatmapRaw(null), emptyMsg)
  assert.throws(() => parseHeatmapRaw([]), emptyMsg)
  assert.throws(() => parseHeatmapRaw(''), emptyMsg)
  assert.throws(() => parseHeatmapRaw(undefined), emptyMsg)
  assert.throws(() => parseHeatmapRaw('[]'), emptyMsg)
  assert.throws(() => parseHeatmapRaw(42), (e: unknown) => e instanceof Error && !emptyMsg.test(e.message))
  assert.throws(() => parseHeatmapRaw('không phải json'), /JSON/)
  bad((o) => { (o.online as { machines: number[][] }).machines[0].pop() }) // thiếu cột
  bad((o) => { (o.money as { all: { amt: number[][] } }).all.amt.pop() }) // thiếu dòng
  bad((o) => { (o.money as { svc: { cnt: unknown[][] } }).svc.cnt[0][3] = 1.5 }) // không nguyên
  bad((o) => { (o.online as { sessions: unknown[][] }).sessions[1][5] = null })
  bad((o) => { (o.money as { topup: { usr: unknown[][] } }).topup.usr[0][0] = '5' })
  bad((o) => { o.newAccounts = [1] })
  bad((o) => { delete o.money })
  bad((o) => { o.machineCount = -1 })
  bad((o) => { o.dates = [] })
  bad((o) => { o.from = 'abc' })
})

// ---------- gom ca ----------
const CONFIGS: ShiftConfig[] = [DEFAULT_SHIFTS, cfg([22, 6, 14]), cfg([0]), cfg([8, 9, 10, 11, 12]), cfg([5, 11, 20])]
const METRICS_ALL: Metric[] = ['all', 'topup', 'svc', 'occupancy']

test('aggregate: tổng ca cộng lại = tổng ngày = cộng tay 24 ô (nhiều cấu hình, mọi metric)', () => {
  const raw = makeRaw(month('2026-12'))
  for (const c of CONFIGS) {
    for (const metric of METRICS_ALL) {
      const agg = aggregate(raw, c, metric)
      assert.equal(agg.days.length, 31)
      agg.days.forEach((day, d) => {
        let manual = 0
        for (let h = 0; h < 24; h += 1) manual += cellValue(raw, metric, d, h)
        assert.equal(day.total, manual)
        assert.equal(day.shiftTotals.reduce((a, b) => a + b, 0), manual)
      })
    }
  }
})

test('aggregate lấp đầy: % tỷ trọng ca cộng lại = % ngày; % trong ca', () => {
  const raw = makeRaw(['2026-12-01', '2026-12-02', '2026-12-03'], 117)
  for (const c of CONFIGS) {
    const agg = aggregate(raw, c, 'occupancy')
    for (const day of agg.days) {
      const sum = day.shiftPct.reduce<number>((a, b) => a + (b ?? 0), 0)
      assert.ok(Math.abs(sum - (day.dayPct ?? NaN)) < 1e-12)
      assert.ok(Math.abs((day.dayPct ?? NaN) - day.total / (24 * 117)) < 1e-12)
      day.shiftTotals.forEach((v, i) => {
        assert.ok(Math.abs((day.shiftPctInShift[i] ?? NaN) - v / (shiftLength(c, i) * 117)) < 1e-12)
      })
    }
  }
})

test('aggregate lấp đầy: máy = 0 ⇒ null, không chia 0', () => {
  const raw = makeRaw(['2026-12-01'], 0)
  const day = aggregate(raw, DEFAULT_SHIFTS, 'occupancy').days[0]
  assert.equal(day.dayPct, null)
  assert.deepEqual(day.shiftPct, [null, null, null])
  assert.deepEqual(day.shiftPctInShift, [null, null, null])
})

test('aggregate tiền: % ca trên ngày; tổng ngày <= 0 ⇒ null; số âm vẫn cộng đúng', () => {
  const raw = makeRaw(['2026-12-01', '2026-12-02'])
  const agg = aggregate(raw, DEFAULT_SHIFTS, 'all')
  const sum = agg.days[0].shiftPct.reduce<number>((a, b) => a + (b ?? 0), 0)
  assert.ok(Math.abs(sum - 1) < 1e-12)
  assert.equal(agg.days[0].dayPct, null)
  assert.equal(agg.days[0].newAccounts, 0)
  assert.equal(agg.days[1].newAccounts, 1)

  const zero = makeRaw(['2026-12-01'], 100, () => 0)
  assert.deepEqual(aggregate(zero, DEFAULT_SHIFTS, 'topup').days[0].shiftPct, [null, null, null])

  const neg = makeRaw(['2026-12-01'], 100, (_d, h) => (h === 4 ? -50000 : 0))
  const day = aggregate(neg, DEFAULT_SHIFTS, 'svc').days[0]
  assert.equal(day.total, -50000)
  assert.equal(day.shiftTotals[2], -50000)
  assert.deepEqual(day.shiftPct, [null, null, null])
})

// ---------- ô, thang màu ----------
test('cellState: tương lai + 0 = noData; quá khứ 0 = số 0 thật; tương lai có tiền vẫn hiện; âm', () => {
  const raw = makeRaw(['2026-12-24'], 100, (_d, h) => (h === 22 ? 5000 : h === 4 ? -2000 : 0))
  const now = new Date(2026, 11, 24, 10, 30)
  assert.deepEqual(cellState(raw, 'all', 0, 9, now), { value: 0, noData: false, negative: false }) // quá khứ 0
  assert.equal(cellState(raw, 'all', 0, 11, now).noData, true) // tương lai 0
  assert.equal(cellState(raw, 'all', 0, 10, now).noData, false) // giờ hiện tại đã bắt đầu
  const fut = cellState(raw, 'all', 0, 22, now)
  assert.equal(fut.noData, false) // tương lai nhưng có tiền (đồng hồ lệch)
  assert.equal(fut.value, 15000)
  const neg = cellState(raw, 'all', 0, 4, now)
  assert.equal(neg.negative, true)
  assert.equal(neg.noData, false)
  assert.equal(cellState(raw, 'all', 0, 11, NOW_FAR).noData, false)
})

test('buildScale / colorLevel: p95, ít phần tử, toàn 0, số âm', () => {
  assert.equal(buildScale([]), 0)
  assert.equal(buildScale([0, 0, 0]), 0)
  assert.equal(buildScale([7]), 7)
  // metric thưa: p95 = 0 nhưng vẫn có ô dương ⇒ dùng p95 của các ô dương
  assert.equal(buildScale([...new Array<number>(98).fill(0), 5000, 9000]), 9000)
  assert.equal(buildScale([...new Array<number>(99).fill(0), 4000]), 4000)
  assert.equal(buildScale([1, 2]), 2)
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1)
  assert.equal(buildScale(hundred), 95)
  assert.equal(buildScale([...hundred, -500, -1]), 95) // âm bị bỏ
  assert.equal(colorLevel(100, 50), 0.5)
  assert.equal(colorLevel(100, 500), 1) // vượt p95 bị chặn
  assert.equal(colorLevel(100, -20), 0) // âm
  assert.equal(colorLevel(0, 10), 0) // p95 = 0 không chia 0
  assert.equal(colorLevel(100, 0), 0)
})

test('scaleValues bỏ ô noData và ô âm', () => {
  const raw = makeRaw(['2026-12-24'], 100, (_d, h) => (h === 4 ? -2000 : 100))
  const now = new Date(2026, 11, 24, 12, 0)
  // giờ 0..12 là quá khứ/hiện tại (13 ô, trừ giờ 4 âm = 12); giờ 13..23 tương lai có tiền (≠0) vẫn tính ⇒ 11
  assert.equal(scaleValues(raw, 'all', now).length, 23)
  const zeroFuture = makeRaw(['2026-12-24'], 100, (_d, h) => (h <= 12 ? 100 : 0))
  assert.equal(scaleValues(zeroFuture, 'all', now).length, 13)
})

test('heatColors: mức 0 trong suốt; mức > 0 trộn màu nhấn của metric, độ phủ tăng dần và không vượt trần', () => {
  for (const metric of METRICS_ALL) {
    const lo = heatColors(0, metric)
    assert.equal(lo.bg, 'transparent')
    assert.equal(lo.alpha, 0)
    let prev = 0
    for (let i = 1; i <= 64; i += 1) {
      const c = heatColors(i / 64, metric)
      assert.ok(c.bg.includes(`var(--hmap-hi-${metric})`), `${metric} ${i}: ${c.bg}`)
      assert.ok(c.alpha >= prev, `${metric} ${i}: alpha không giảm`)
      assert.ok(c.alpha >= HEAT_ALPHA_MIN && c.alpha <= HEAT_ALPHA_MAX, `${metric} ${i}: alpha ${c.alpha}`)
      prev = c.alpha
    }
    assert.equal(heatColors(1, metric).alpha, HEAT_ALPHA_MAX)
  }
})

// ---------- chi tiết tooltip ----------
test('moneyDetail / occupancyDetail', () => {
  const raw = makeRaw(['2026-12-01'])
  raw.money.all.usr[0][9] = 0
  raw.money.all.amt[0][9] = 7000
  assert.equal(moneyDetail(raw, 'all', 0, 9).avgPerUser, null)
  raw.money.all.usr[0][10] = 4
  raw.money.all.amt[0][10] = 10000
  assert.equal(moneyDetail(raw, 'all', 0, 10).avgPerUser, 2500)
  raw.money.topup.amt[0][11] = -300
  assert.equal(moneyDetail(raw, 'topup', 0, 11).negative, true)

  raw.online.machines[0][12] = 58
  raw.online.sessions[0][12] = 4
  raw.online.minutes[0][12] = 200
  const o = occupancyDetail(raw, 0, 12)
  assert.equal(o.pct, 0.58)
  assert.equal(o.avgMinutesPerSession, 50)
  raw.online.sessions[0][13] = 0
  assert.equal(occupancyDetail(raw, 0, 13).avgMinutesPerSession, null)
  raw.machineCount = 0
  assert.equal(occupancyDetail(raw, 0, 12).pct, null)
})

// ---------- định dạng ----------
test('formatMoneyCompact', () => {
  assert.equal(formatMoneyCompact(0), '0')
  assert.equal(formatMoneyCompact(950), '950')
  assert.equal(formatMoneyCompact(350_000), '350k')
  assert.equal(formatMoneyCompact(1_500), '1,5k')
  assert.equal(formatMoneyCompact(1_200_000), '1,2tr')
  assert.equal(formatMoneyCompact(12_000_000), '12tr')
  assert.equal(formatMoneyCompact(999_600), '1tr')
  assert.equal(formatMoneyCompact(123_400_000), '123tr')
  assert.equal(formatMoneyCompact(2_500_000_000), '2,5tỷ')
  assert.equal(formatMoneyCompact(-50_000), '−50k')
  assert.equal(formatMoneyCompact(Number.NaN), '—')
})

test('formatMoneyFull / formatPercent / formatHours', () => {
  assert.equal(formatMoneyFull(1_234_567), '1.234.567')
  assert.equal(formatMoneyFull(0), '0')
  assert.equal(formatMoneyFull(-1500), '−1.500')
  assert.equal(formatMoneyFull(999), '999')
  assert.equal(formatPercent(0.4), '40%')
  assert.equal(formatPercent(0.1234, 1), '12,3%')
  assert.equal(formatPercent(null), '—')
  assert.equal(formatHours(125), '2g05')
  assert.equal(formatHours(60), '1g00')
  assert.equal(formatHours(35), '35 phút')
  assert.equal(formatHours(0), '0 phút')
})

// ---------- lịch ----------
test('weekdayOf / nhãn thứ / cuối tuần', () => {
  assert.equal(weekdayOf('2026-12-24'), 4) // Thứ Năm
  assert.equal(weekdayShort('2026-12-24'), 'T5')
  assert.equal(weekdayShort('2026-12-27'), 'CN')
  assert.equal(weekdayShort('2026-12-26'), 'T7')
  assert.equal(weekdayLong('2026-12-12'), 'Thứ Bảy')
  assert.equal(isWeekend('2026-12-26'), true)
  assert.equal(isWeekend('2026-12-25'), false)
})

test('monthRange: 28/29/30/31 ngày', () => {
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' })
  assert.deepEqual(monthRange('2027-02'), { from: '2027-02-01', to: '2027-02-28' })
  assert.deepEqual(monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(monthRange('2026-04'), { from: '2026-04-01', to: '2026-04-30' })
  assert.equal(month('2027-02').length, 28)
  assert.equal(month('2028-02').length, 29)
  assert.equal(inclusiveDaySpan('2026-12-01', '2026-12-31'), 31)
  assert.equal(inclusiveDaySpan('2026-12-01', '2027-01-31'), 62)
})

test('weekRange: Thứ 2 → CN, vắt tháng/năm', () => {
  assert.deepEqual(weekRange('2026-12-24'), { from: '2026-12-21', to: '2026-12-27' })
  assert.deepEqual(weekRange('2026-12-21'), { from: '2026-12-21', to: '2026-12-27' }) // đúng Thứ 2
  assert.deepEqual(weekRange('2026-12-27'), { from: '2026-12-21', to: '2026-12-27' }) // đúng CN
  assert.deepEqual(weekRange('2026-12-30'), { from: '2026-12-28', to: '2027-01-03' })
  assert.deepEqual(weekRange('2027-01-01'), { from: '2026-12-28', to: '2027-01-03' })
  assert.deepEqual(weekRange('2026-03-01'), { from: '2026-02-23', to: '2026-03-01' }) // CN đầu tháng
})

test('shiftMonth / shiftWeek / addDays', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2027-01', -1), '2026-12')
  assert.equal(shiftMonth('2026-03', -3), '2025-12')
  assert.equal(shiftMonth('2026-12', 0), '2026-12')
  assert.equal(shiftWeek('2026-12-24', 1), '2026-12-31')
  assert.equal(shiftWeek('2026-12-28', -1), '2026-12-21')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(addDays('2027-02-28', 1), '2027-03-01')
})

test('hasAnyData: tháng toàn 0 ⇒ false; có một ô khác 0 (kể cả âm) ⇒ true', () => {
  const zero = makeRaw(['2026-12-01'], 100, () => 0)
  zero.online.machines = grid(1, () => 0)
  assert.equal(hasAnyData(zero), false)
  zero.money.topup.amt[0][3] = -1
  assert.equal(hasAnyData(zero), true)
})

test('parseHeatmapRaw: ngày phải là ngày lịch thật, liên tiếp, không trùng, <= 31', () => {
  const base = makeRaw(['2026-12-01', '2026-12-02'])
  const withDates = (dates: string[]) => {
    const raw = makeRaw(dates)
    return JSON.parse(JSON.stringify(raw)) as HeatmapRaw
  }
  assert.equal(isValidYmd('2026-12-31'), true)
  assert.equal(isValidYmd('2028-02-29'), true)
  assert.equal(isValidYmd('2027-02-29'), false)
  assert.equal(isValidYmd('2026-13-45'), false)
  assert.equal(isValidYmd('2026-00-10'), false)
  assert.equal(isValidYmd('2026-1-1'), false)
  assert.equal(isValidYmd(null), false)
  assert.doesNotThrow(() => parseHeatmapRaw(base))
  assert.doesNotThrow(() => parseHeatmapRaw(withDates(month('2026-12')))) // đúng 31 ngày
  assert.throws(() => parseHeatmapRaw(withDates(['2026-13-45'])), /không hợp lệ/)
  assert.throws(() => parseHeatmapRaw(withDates(['2026-12-01', '2026-12-01'])), /ngày sai/) // trùng
  assert.throws(() => parseHeatmapRaw(withDates(['2026-12-02', '2026-12-01'])), /ngày sai/) // giảm dần
  assert.throws(() => parseHeatmapRaw(withDates(['2026-12-01', '2026-12-03'])), /ngày sai/) // nhảy cách
  assert.throws(() => parseHeatmapRaw(withDates([...month('2026-12'), '2027-01-01'])), /quá 31 ngày/) // 32 ngày
  const badFrom = JSON.parse(JSON.stringify(base)) as HeatmapRaw
  badFrom.from = '2026-02-30'
  assert.throws(() => parseHeatmapRaw(badFrom), /khoảng ngày/)
})

test('checkHeatmapRange: from/to/dates phải khớp khoảng đã hỏi', () => {
  const raw = makeRaw(month('2026-12'))
  assert.doesNotThrow(() => checkHeatmapRange(raw, '2026-12-01', '2026-12-31'))
  assert.throws(() => checkHeatmapRange(raw, '2026-11-01', '2026-11-30'), /không khớp/)
  assert.throws(() => checkHeatmapRange(raw, '2026-12-01', '2026-12-30'), /không khớp/)
  const shifted = makeRaw(month('2026-12'))
  shifted.dates = shifted.dates.map((d) => addDays(d, 1))
  assert.throws(() => checkHeatmapRange(shifted, '2026-12-01', '2026-12-31'), /không khớp/)
})