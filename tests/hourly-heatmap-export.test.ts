import assert from 'node:assert/strict'
import test from 'node:test'
import {
  METRICS,
  aggregate,
  aggregateByHour,
  cellValue,
  describeShiftSaveError,
  formatWeekLabel,
  maxWeekStart,
  weekRange,
  weekRowLabel,
  type HeatmapRaw,
  type Metric,
  type ShiftConfig,
} from '../src/features/reports/hourlyHeatmapModel.ts'
import {
  buildHeatmapExportDoc,
  heatmapFileBaseName,
  shiftSummaryText,
} from '../src/features/reports/hourlyHeatmapExport.ts'

// ---------- dữ liệu mẫu ----------
const grid = (rows: number, f: (d: number, h: number) => number) =>
  Array.from({ length: rows }, (_, d) => Array.from({ length: 24 }, (_, h) => f(d, h)))

function makeRaw(dates: string[], machineCount = 100): HeatmapRaw {
  const n = dates.length
  // Có ô ÂM (giờ chỉ có phiếu hoàn) ở ngày 1 giờ 3 để kiểm số âm đi vào export nguyên vẹn.
  const amt = (k: number) => grid(n, (d, h) => ((d + 1) * 1000 + h * 10) * k + (d === 1 && h === 3 ? -5000 * k : 0))
  const block = (k: number) => ({ amt: amt(k), cnt: grid(n, (d, h) => (d + h) % 5), usr: grid(n, (d, h) => (d + h) % 4) })
  return {
    from: dates[0],
    to: dates[n - 1],
    dates,
    machineCount,
    money: { all: block(3), topup: block(2), svc: block(1) },
    online: {
      machines: grid(n, (d, h) => (d * 7 + h * 3) % 40),
      sessions: grid(n, (d, h) => (d + h) % 9),
      minutes: grid(n, (d, h) => ((d + h) % 9) * 30),
    },
    newAccounts: dates.map((_, d) => d + 2),
  }
}

const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']
const monthDates = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)

const CONFIGS: ShiftConfig[] = [
  { s: [8, 16, 0], n: ['Sáng', 'Chiều', 'Tối'] },
  { s: [0], n: ['Ca ngày'] },
  { s: [22, 6, 14], n: ['Đêm', 'Sáng', 'Chiều'] },
  { s: [8, 9, 10, 11, 12], n: ['A', 'B', 'C', 'D', 'E'] },
  { s: [6, 12, 18, 0], n: ["Ca 'A'", 'Trưa', 'Tối', 'Khuya'] },
]

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const num = (v: unknown) => {
  assert.equal(typeof v, 'number', `ô phải là số thật, nhận ${String(v)}`)
  return v as number
}

// ---------- aggregateByHour ----------

test('aggregateByHour: tổng giờ == tổng ngày == tổng toàn tuần (4 loại số liệu, mọi cấu hình ca)', () => {
  const raw = makeRaw(week)
  for (const cfg of CONFIGS) {
    for (const m of METRICS) {
      const byHour = aggregateByHour(raw, m)
      const agg = aggregate(raw, cfg, m)
      assert.equal(byHour.hours.length, 24)
      assert.equal(sum(byHour.hours), byHour.total)
      assert.equal(sum(agg.days.map((d) => d.total)), byHour.total)
      // Tổng từng giờ == cộng tay 7 ô của cột giờ đó.
      for (let h = 0; h < 24; h += 1) {
        let hand = 0
        for (let d = 0; d < 7; d += 1) hand += cellValue(raw, m, d, h)
        assert.equal(byHour.hours[h], hand)
      }
    }
  }
})

test('aggregateByHour: % lấp đầy theo giờ = tổng / (số ngày × N); tiền không có %; N=0 ⇒ null', () => {
  const raw = makeRaw(week, 100)
  const occ = aggregateByHour(raw, 'occupancy')
  assert.ok(occ.pct)
  assert.equal(occ.pct?.[5], occ.hours[5] / (7 * 100))
  assert.equal(aggregateByHour(raw, 'all').pct, null)
  const zero = aggregateByHour(makeRaw(week, 0), 'occupancy')
  assert.ok(zero.pct?.every((p) => p === null))
})

test('aggregateByHour: ô âm được giữ (giờ chỉ có phiếu hoàn kéo tổng giờ xuống)', () => {
  const raw = makeRaw(week)
  const byHour = aggregateByHour(raw, 'all')
  let hand = 0
  for (let d = 0; d < 7; d += 1) hand += raw.money.all.amt[d][3]
  assert.equal(byHour.hours[3], hand)
  assert.ok(raw.money.all.amt[1][3] < 0)
})

// ---------- nhãn tuần ----------

test('formatWeekLabel / weekRowLabel / maxWeekStart', () => {
  assert.equal(formatWeekLabel('2026-12-14', '2026-12-20'), 'Tuần 14/12 – 20/12/2026')
  // Tuần vắt tháng cùng năm: nhãn ngày đủ dd/mm.
  assert.equal(formatWeekLabel('2026-11-30', '2026-12-06'), 'Tuần 30/11 – 06/12/2026')
  // Vắt qua 2 năm: ghi đủ năm hai đầu.
  const w = weekRange('2026-12-31')
  assert.deepEqual(w, { from: '2026-12-28', to: '2027-01-03' })
  assert.equal(formatWeekLabel(w.from, w.to), 'Tuần 28/12/2026 – 03/01/2027')
  assert.equal(weekRowLabel('2026-12-14'), 'Thứ Hai 14/12')
  assert.equal(weekRowLabel('2026-12-20'), 'Chủ Nhật 20/12')
  // Tuần muộn nhất xem được = tuần chứa hôm nay (Thứ 2). Chủ nhật vẫn thuộc tuần bắt đầu Thứ 2 trước đó.
  assert.equal(maxWeekStart('2026-12-24'), '2026-12-21')
  assert.equal(maxWeekStart('2026-12-27'), '2026-12-21')
  assert.equal(maxWeekStart('2026-12-28'), '2026-12-28')
})

// ---------- ánh xạ lỗi lưu khung ca ----------

test('describeShiftSaveError: mã lỗi server ⇒ tiếng Việt, không lộ mã thô', () => {
  const s = (e: Parameters<typeof describeShiftSaveError>[0]) => describeShiftSaveError(e)
  assert.match(s({ fromServer: false }), /kết nối/)
  assert.match(s({ fromServer: true, message: 'forbidden', httpStatus: 200 }), /quản trị viên/)
  assert.match(s({ fromServer: true, message: 'x', httpStatus: 403 }), /quản trị viên/)
  assert.match(s({ fromServer: true, message: 'too_long' }), /quá dài/)
  assert.match(s({ fromServer: true, message: 'db_error' }), /cơ sở dữ liệu/)
  assert.match(s({ fromServer: true, message: 'invalid_request', details: { code: 'invalid_request', field: 's.order' } }), /tăng dần/)
  assert.match(s({ fromServer: true, message: 'invalid_request', code: 'n.empty' }), /để trống/)
  assert.match(s({ fromServer: true, message: 'invalid_request', code: 'n.length' }), /tên ca/)
  assert.match(s({ fromServer: true, message: 'invalid_request', code: 'count' }), /1 đến 5/)
  assert.match(s({ fromServer: true, message: 'invalid_request', code: 'no_field' }), /thiếu/)
  assert.match(s({ fromServer: true, message: 'invalid_request: n' }), /tên ca/)
  assert.match(s({ fromServer: true, message: 'invalid_request: s' }), /giờ bắt đầu/)
  assert.match(s({ fromServer: true, message: 'invalid_request' }), /không hợp lệ/)
  assert.match(s({ fromServer: true, message: 'x', httpStatus: 404 }), /chưa hỗ trợ/)
  assert.match(s({ fromServer: true, message: 'Lỗi lạ' }), /Lỗi lạ/)
})

// ---------- export doc ----------

test('heatmapFileBaseName: chỉ ký tự an toàn, có segment + khoảng ngày', () => {
  const metrics: Metric[] = ['all', 'topup', 'svc', 'occupancy']
  for (const m of metrics) {
    const name = heatmapFileBaseName(m, '2026-12-01', '2026-12-31')
    assert.match(name, /^hourly-heatmap_[a-z]+_2026-12-01_2026-12-31$/)
    assert.doesNotMatch(name, /[\\/:*?"<>| ]/)
  }
  assert.equal(heatmapFileBaseName('svc', '2026-12-14', '2026-12-20'), 'hourly-heatmap_service_2026-12-14_2026-12-20')
})

test('shiftSummaryText: tên + khoảng giờ (ca cuối nối vòng)', () => {
  assert.equal(shiftSummaryText(CONFIGS[0]), 'Sáng 8h–16h, Chiều 16h–0h, Tối 0h–8h')
  assert.equal(shiftSummaryText(CONFIGS[1]), 'Ca ngày (cả ngày)')
})

test('export THÁNG: kích thước, số thật, tổng ca = tổng ngày, ô âm, 4 segment × 5 cấu hình ca', () => {
  const raw = makeRaw(monthDates)
  const at = new Date(2026, 11, 24, 9, 5)
  const later = new Date(2027, 0, 1) // sau mọi ô dữ liệu ⇒ không có ô trống
  for (const cfg of CONFIGS) {
    for (const m of METRICS) {
      const doc = buildHeatmapExportDoc({ raw, cfg, metric: m, mode: 'month', now: later, exportedBy: ' Admin ', exportedAt: at })
      assert.equal(doc.tables.length, 1)
      assert.equal(doc.landscape, true)
      assert.equal(doc.exportedBy, 'Admin')
      assert.equal(doc.exportedAtLabel, '24/12/2026 09:05')
      assert.equal(doc.dateRangeLabel, '01/12/2026 - 31/12/2026')
      assert.match(doc.fileBaseName, /^hourly-heatmap_[a-z]+_2026-12-01_2026-12-31$/)
      assert.ok(doc.title.startsWith('Bản đồ nhiệt theo giờ — '))
      const filters = Object.fromEntries(doc.filterSummary.map((f) => [f.label, f.value]))
      assert.equal(filters['Số máy (N)'], '100')
      assert.equal(filters['Khung ca'], shiftSummaryText(cfg))

      const t = doc.tables[0]
      const cols = 2 + 31
      assert.equal(t.headers.length, cols)
      assert.deepEqual(t.numericCols, Array.from({ length: 31 }, (_, i) => i + 2))
      for (const row of t.rows) assert.equal(row.length, cols)
      const occupancy = m === 'occupancy'
      const k = cfg.s.length
      assert.equal(t.rows.length, 24 + (occupancy ? 2 + 3 * k : 1 + 2 * k) + 1)

      // 24 hàng giờ: mọi ô là SỐ thật, khớp dữ liệu gốc (kể cả ô âm).
      const agg = aggregate(raw, cfg, m)
      const hourRows = t.rows.slice(0, 24)
      for (let d = 0; d < 31; d += 1) {
        const dayCells = hourRows.map((row) => num(row[d + 2]))
        assert.equal(sum(dayCells), agg.days[d].total)
        for (const row of hourRows) {
          const h = Number.parseInt(String(row[1]), 10)
          assert.equal(row[d + 2], cellValue(raw, m, d, h))
        }
      }
      const negRow = hourRows.find((row) => row[1] === '3h–4h')
      assert.ok(negRow)
      if (!occupancy) assert.ok(num(negRow[3]) < 0, 'ô âm ngày 2 giờ 3 phải là số âm')

      // Hàng tổng ngày; tổng các ca == tổng ngày (cộng theo cột).
      const totalRow = t.rows[24]
      assert.equal(totalRow[1], occupancy ? 'Tổng số máy online' : 'Tổng ngày')
      const shiftSumRows = t.rows.filter((row) => row[1] === 'Tổng ca')
      assert.equal(shiftSumRows.length, k)
      for (let d = 0; d < 31; d += 1) {
        assert.equal(num(totalRow[d + 2]), agg.days[d].total)
        assert.equal(sum(shiftSumRows.map((row) => num(row[d + 2]))), num(totalRow[d + 2]))
      }
      // Hàng cuối = tài khoản tạo mới.
      const last = t.rows[t.rows.length - 1]
      assert.equal(last[1], 'Tài khoản tạo mới')
      assert.deepEqual(last.slice(2), raw.newAccounts)
    }
  }
})

test('export THÁNG lấp đầy: % tỷ trọng ca cộng lại = % ngày (dạng số phần trăm)', () => {
  const raw = makeRaw(monthDates)
  for (const cfg of CONFIGS) {
    const doc = buildHeatmapExportDoc({ raw, cfg, metric: 'occupancy', mode: 'month', now: new Date(2027, 0, 1) })
    const t = doc.tables[0]
    const dayPct = t.rows.find((r) => r[1] === '% tỷ trọng lấp đầy/ngày')
    const shiftPct = t.rows.filter((r) => r[1] === '% tỷ trọng ca')
    const inShift = t.rows.filter((r) => r[1] === '% trong ca')
    assert.ok(dayPct)
    assert.equal(shiftPct.length, cfg.s.length)
    assert.equal(inShift.length, cfg.s.length)
    for (let d = 0; d < 31; d += 1) {
      const total = sum(shiftPct.map((r) => num(r[d + 2])))
      // Mỗi số đã làm tròn 1 chữ số thập phân ⇒ cho sai số làm tròn.
      assert.ok(Math.abs(total - num(dayPct[d + 2])) <= 0.05 * cfg.s.length + 1e-9, `ngày ${d + 1}: ${total} vs ${String(dayPct[d + 2])}`)
    }
  }
})

test('export TUẦN: 7 hàng ngày + hàng tổng theo giờ; tổng hàng dưới = tổng cột phải = tổng tuần', () => {
  const raw = makeRaw(week)
  for (const cfg of CONFIGS) {
    for (const m of METRICS) {
      const doc = buildHeatmapExportDoc({ raw, cfg, metric: m, mode: 'week', now: new Date(2027, 0, 1) })
      const t = doc.tables[0]
      const occupancy = m === 'occupancy'
      assert.equal(doc.fileBaseName, heatmapFileBaseName(m, '2026-12-14', '2026-12-20'))
      assert.equal(t.headers.length, 1 + 24 + (occupancy ? 3 : 2))
      assert.equal(t.rows.length, 7 + 1 + (occupancy ? 1 : 0))
      for (const row of t.rows) assert.equal(row.length, t.headers.length)
      assert.deepEqual(t.numericCols, Array.from({ length: t.headers.length - 1 }, (_, i) => i + 1))
      assert.equal(t.rows[0][0], 'Thứ Hai 14/12')
      assert.equal(t.rows[6][0], 'Chủ Nhật 20/12')

      const totalCol = 25
      const dayRows = t.rows.slice(0, 7)
      const hourRow = t.rows[7]
      const rightSum = sum(dayRows.map((r) => num(r[totalCol])))
      const bottomSum = sum(hourRow.slice(1, 25).map(num))
      assert.equal(bottomSum, rightSum)
      assert.equal(num(hourRow[totalCol]), rightSum)
      // Mỗi hàng ngày: tổng 24 ô == cột tổng ngày.
      for (const r of dayRows) assert.equal(sum(r.slice(1, 25).map(num)), num(r[totalCol]))
      // Cột đầu tiên của hàng tổng = nhãn; cột cuối = tổng tài khoản tạo mới.
      assert.equal(num(hourRow[t.headers.length - 1]), sum(raw.newAccounts))
      assert.equal(num(hourRow[totalCol]), aggregateByHour(raw, m).total)
    }
  }
})

test('export TUẦN: cột giờ xếp từ giờ bắt đầu ca đầu và header ghi tên ca', () => {
  const raw = makeRaw(week)
  const cfg: ShiftConfig = { s: [22, 6, 14], n: ['Đêm', 'Sáng', 'Chiều'] }
  const doc = buildHeatmapExportDoc({ raw, cfg, metric: 'all', mode: 'week', now: new Date(2027, 0, 1) })
  const h = doc.tables[0].headers
  assert.equal(h[0], 'Ngày')
  assert.equal(h[1], '22h Đêm')
  assert.equal(h[2], '23h Đêm')
  assert.equal(h[3], '0h Đêm')
  assert.equal(h[9], '6h Sáng')
  assert.equal(h[17], '14h Chiều')
  assert.equal(h[24], '21h Chiều')
})

test('export: giờ chưa tới để TRỐNG (khác số 0 thật), tổng vẫn đúng; ghi chú % chỉ khi có dòng %', () => {
  // Tuần đang diễn ra: now = 16/12 10:30 ⇒ ô từ 11h ngày 16/12 trở đi (giá trị 0) là chưa tới.
  const base = makeRaw(week)
  const raw: HeatmapRaw = {
    ...base,
    money: { ...base.money, all: { ...base.money.all, amt: base.money.all.amt.map((r, d) => r.map((v, h) => (d > 1 || (d === 1 && h > 10) ? 0 : v))) } },
  }
  const cfg = CONFIGS[0]
  const now = new Date(2026, 11, 15, 10, 30)
  const doc = buildHeatmapExportDoc({ raw, cfg, metric: 'all', mode: 'week', now })
  const t = doc.tables[0]
  const order = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7]
  const col = (h: number) => 1 + order.indexOf(h)
  assert.equal(t.rows[1][col(11)], '', 'ngày 15/12 11h chưa tới ⇒ trống')
  assert.equal(typeof t.rows[1][col(10)], 'number', 'ngày 15/12 10h đã qua ⇒ số thật')
  assert.equal(t.rows[0][col(11)] === '', false, 'ngày đã qua hẳn không trống kể cả số 0 thật')
  assert.ok(doc.filterSummary.some((f) => f.label === 'Ô trống'))
  assert.ok(!doc.filterSummary.some((f) => f.label === 'Ghi chú'), 'tuần + tiền không có dòng % ⇒ không ghi chú %')
  // Tổng cột phải vẫn là tổng 24 ô (ô trống tính 0).
  for (const r of t.rows.slice(0, 7)) assert.equal(sum(r.slice(1, 25).map((v) => (v === '' ? 0 : num(v)))), num(r[25]))
  const withPct = buildHeatmapExportDoc({ raw, cfg, metric: 'occupancy', mode: 'week', now: new Date(2027, 0, 1) })
  assert.ok(withPct.filterSummary.some((f) => f.label === 'Ghi chú'))
  assert.ok(!withPct.filterSummary.some((f) => f.label === 'Ô trống'))
})

test('export TUẦN lấp đầy: hàng tổng có % lấp đầy cả tuần = tổng / (7·24·N)', () => {
  const raw = makeRaw(week, 100)
  const doc = buildHeatmapExportDoc({ raw, cfg: CONFIGS[0], metric: 'occupancy', mode: 'week', now: new Date(2027, 0, 1) })
  const t = doc.tables[0]
  const hourRow = t.rows[7]
  const total = num(hourRow[25])
  assert.equal(hourRow[26], Math.round((total / (7 * 24 * 100)) * 1000) / 10)
})

test('describeShiftSaveError: forbidden (RbacDenied) và not_object', () => {
  assert.match(describeShiftSaveError({ fromServer: true, forbidden: true }), /quản trị viên/)
  assert.match(describeShiftSaveError({ fromServer: true, message: 'invalid_request', details: '{"code":"not_object"}' }), /không đúng định dạng/)
})