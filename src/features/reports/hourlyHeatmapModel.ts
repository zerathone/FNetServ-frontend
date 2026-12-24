// Model thuần của trang "Bản đồ nhiệt theo giờ" (task heatmap-FE-A; thiết kế: ARCHITECT/DESIGN_HOURLY_HEATMAP.md).
// KHÔNG import React/DOM/store; không enum/namespace/parameter-properties (chạy được dưới `node --experimental-strip-types`).
// Dùng chung cho chế độ THÁNG (task này) và chế độ TUẦN (FE-B): gom ca, tổng ngày/ca, % tỷ trọng, thang màu, lịch.

// ===================== Kiểu dữ liệu =====================

export type MoneyBlock = { amt: number[][]; cnt: number[][]; usr: number[][] }

/** Khớp hợp đồng JSON type 44 (DESIGN mục 3.1). `amt` có thể âm (giờ chỉ có phiếu hoàn). */
export type HeatmapRaw = {
  from: string
  to: string
  dates: string[]
  machineCount: number
  money: { all: MoneyBlock; topup: MoneyBlock; svc: MoneyBlock }
  online: { machines: number[][]; sessions: number[][]; minutes: number[][] }
  newAccounts: number[]
}

export type ShiftConfig = { s: number[]; n: string[] }
export type Metric = 'all' | 'topup' | 'svc' | 'occupancy'

export const METRICS: readonly Metric[] = ['all', 'topup', 'svc', 'occupancy']
export const METRIC_LABEL: Record<Metric, string> = {
  all: 'Tổng doanh thu',
  topup: 'Nạp tiền',
  svc: 'Dịch vụ/Combo',
  occupancy: 'Lấp đầy máy',
}

export const DEFAULT_SHIFTS: ShiftConfig = { s: [8, 16, 0], n: ['Sáng', 'Chiều', 'Tối'] }

// ===================== Khung ca (cùng luật HANDOFF B2 mục 4.2 / 4.4) =====================

export const MAX_SHIFTS = 5
export const MAX_SHIFT_NAME = 10

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) return true
  }
  return false
}
const NON_BMP = /[\u{10000}-\u{10FFFF}]/u

/** Trả thông điệp lỗi (tiếng Việt) hoặc null nếu hợp lệ. Tên được trim trước khi kiểm (giống server). */
export function validateShiftConfig(cfg: unknown): string | null {
  if (typeof cfg !== 'object' || cfg === null) return 'Cấu hình khung ca không hợp lệ.'
  const { s, n } = cfg as { s?: unknown; n?: unknown }
  if (!Array.isArray(s) || !Array.isArray(n)) return 'Thiếu danh sách giờ hoặc tên ca.'
  if (s.length !== n.length) return 'Số mốc giờ và số tên ca phải bằng nhau.'
  if (s.length < 1 || s.length > MAX_SHIFTS) return `Số ca phải từ 1 đến ${MAX_SHIFTS}.`
  for (const h of s) {
    if (typeof h !== 'number' || !Number.isInteger(h) || h < 0 || h > 23) return 'Giờ bắt đầu ca phải là số nguyên từ 0 đến 23.'
  }
  const first = s[0] as number
  let prev = 0
  for (let i = 1; i < s.length; i += 1) {
    const d = (((s[i] as number) - first) % 24 + 24) % 24
    if (d <= prev) return 'Các mốc giờ phải tăng dần theo vòng 24 giờ, không trùng nhau.'
    prev = d
  }
  for (const name of n) {
    if (typeof name !== 'string') return 'Tên ca phải là chuỗi.'
    const t = name.trim()
    if (t === '') return 'Tên ca không được để trống.'
    if ([...t].length > MAX_SHIFT_NAME) return `Tên ca tối đa ${MAX_SHIFT_NAME} ký tự.`
    if (hasControlChar(t)) return 'Tên ca không được chứa ký tự điều khiển.'
    if (t.includes('"') || t.includes('\\')) return 'Tên ca không được chứa dấu " hoặc \\.'
    if (NON_BMP.test(t)) return 'Tên ca không được chứa biểu tượng cảm xúc/ký tự đặc biệt 4 byte.'
  }
  return null
}

/** Chỉ số ca chứa giờ `hour` (0..23). Giả định `cfg` hợp lệ. Cùng thuật toán `ShiftIndexOfHour` của server. */
export function shiftIndexOfHour(cfg: ShiftConfig, hour: number): number {
  const off = (((hour - cfg.s[0]) % 24) + 24) % 24
  let idx = 0
  for (let i = 0; i < cfg.s.length; i += 1) {
    const d = (((cfg.s[i] - cfg.s[0]) % 24) + 24) % 24
    if (d <= off) idx = i
  }
  return idx
}

/** 24 giờ bắt đầu từ giờ bắt đầu của ca đầu, vd [8..23,0..7]. */
export function hourOrder(cfg: ShiftConfig): number[] {
  return Array.from({ length: 24 }, (_, i) => (cfg.s[0] + i) % 24)
}

/** Các giờ của ca `i`, theo thứ tự hiển thị. */
export function shiftHours(cfg: ShiftConfig, i: number): number[] {
  return hourOrder(cfg).filter((h) => shiftIndexOfHour(cfg, h) === i)
}

export function shiftLength(cfg: ShiftConfig, i: number): number {
  return shiftHours(cfg, i).length
}

/** Nhãn khoảng giờ của ca, vd "8h–16h" (ca cuối nối vòng về ca đầu). */
export function shiftRangeLabel(cfg: ShiftConfig, i: number): string {
  if (cfg.s.length === 1) return 'Cả ngày'
  const start = cfg.s[i]
  const end = cfg.s[(i + 1) % cfg.s.length]
  return `${start}h–${end}h`
}

/** Nhãn một giờ, vd "8h–9h", "23h–0h". */
export function hourRangeLabel(hour: number): string {
  return `${hour}h–${(hour + 1) % 24}h`
}

// ===================== Parse dữ liệu server (phòng thủ) =====================

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v)
}

function checkMatrix(v: unknown, rows: number, name: string): number[][] {
  if (!Array.isArray(v) || v.length !== rows) throw new Error(`Dữ liệu bản đồ nhiệt không hợp lệ: "${name}" phải có ${rows} dòng.`)
  for (const row of v) {
    if (!Array.isArray(row) || row.length !== 24) throw new Error(`Dữ liệu bản đồ nhiệt không hợp lệ: "${name}" phải có 24 cột giờ.`)
    for (const cell of row) {
      if (!isInt(cell)) throw new Error(`Dữ liệu bản đồ nhiệt không hợp lệ: "${name}" chứa giá trị không phải số nguyên.`)
    }
  }
  return v as number[][]
}

function checkBlock(v: unknown, rows: number, name: string): MoneyBlock {
  if (typeof v !== 'object' || v === null) throw new Error(`Dữ liệu bản đồ nhiệt không hợp lệ: thiếu nhóm "${name}".`)
  const b = v as Record<string, unknown>
  return {
    amt: checkMatrix(b.amt, rows, `${name}.amt`),
    cnt: checkMatrix(b.cnt, rows, `${name}.cnt`),
    usr: checkMatrix(b.usr, rows, `${name}.usr`),
  }
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
/** Số ngày tối đa của một lần xem (khớp giới hạn server). */
export const HEATMAP_MAX_DAYS = 31

/** Thông điệp khi data của type 44 rỗng: server trả status 1 + data rỗng khi tham số sai hoặc lỗi DB (hành vi chung của /rptv2). */
export const HEATMAP_EMPTY_DATA_MESSAGE = 'Máy chủ trả dữ liệu rỗng (tham số sai hoặc lỗi cơ sở dữ liệu). Thử lại hoặc báo quản trị viên.'

/** Ngày lịch thật dạng YYYY-MM-DD (loại 2026-13-45, 2026-02-30). */
export function isValidYmd(s: unknown): s is string {
  if (typeof s !== 'string' || !YMD.test(s)) return false
  const [y, m, d] = parseYmd(s)
  if (m < 1 || m > 12 || d < 1) return false
  return d <= daysInMonth(y, m)
}

/** Nhận object HOẶC chuỗi JSON (chưa biết /rptv2 type 44 trả dạng nào). Rỗng ⇒ Error (lỗi, không phải "chưa có dữ liệu"); sai hình dạng ⇒ Error tiếng Việt, không bao giờ trả dữ liệu hỏng. */
export function parseHeatmapRaw(input: unknown): HeatmapRaw {
  let value = input
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) throw new Error(HEATMAP_EMPTY_DATA_MESSAGE)
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      throw new Error('Dữ liệu bản đồ nhiệt không đọc được (không phải JSON).')
    }
  }
  if (value === null || (Array.isArray(value) && value.length === 0)) throw new Error(HEATMAP_EMPTY_DATA_MESSAGE)
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: không phải đối tượng JSON.')
  }
  const o = value as Record<string, unknown>
  if (!isValidYmd(o.from) || !isValidYmd(o.to)) {
    throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: thiếu khoảng ngày.')
  }
  if (!Array.isArray(o.dates) || o.dates.length === 0) throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: danh sách ngày sai.')
  if (o.dates.length > HEATMAP_MAX_DAYS) throw new Error(`Dữ liệu bản đồ nhiệt không hợp lệ: quá ${HEATMAP_MAX_DAYS} ngày.`)
  // Ngày phải là ngày lịch thật, tăng dần liên tiếp, không trùng.
  for (let i = 0; i < o.dates.length; i += 1) {
    const d = o.dates[i]
    if (!isValidYmd(d) || (i > 0 && d !== addDays(o.dates[i - 1] as string, 1))) {
      throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: danh sách ngày sai.')
    }
  }
  const rows = o.dates.length
  if (!isInt(o.machineCount) || o.machineCount < 0) throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: số máy sai.')
  const money = o.money as Record<string, unknown> | undefined
  const online = o.online as Record<string, unknown> | undefined
  if (typeof money !== 'object' || money === null) throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: thiếu số liệu doanh thu.')
  if (typeof online !== 'object' || online === null) throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: thiếu số liệu máy online.')
  const na = o.newAccounts
  if (!Array.isArray(na) || na.length !== rows || !na.every(isInt)) {
    throw new Error('Dữ liệu bản đồ nhiệt không hợp lệ: số tài khoản tạo mới sai.')
  }
  return {
    from: o.from,
    to: o.to,
    dates: o.dates as string[],
    machineCount: o.machineCount,
    money: {
      all: checkBlock(money.all, rows, 'money.all'),
      topup: checkBlock(money.topup, rows, 'money.topup'),
      svc: checkBlock(money.svc, rows, 'money.svc'),
    },
    online: {
      machines: checkMatrix(online.machines, rows, 'online.machines'),
      sessions: checkMatrix(online.sessions, rows, 'online.sessions'),
      minutes: checkMatrix(online.minutes, rows, 'online.minutes'),
    },
    newAccounts: na as number[],
  }
}

/** Dữ liệu trả về phải đúng khoảng ngày đã hỏi (from/to/dates khớp); sai ⇒ ném Error. */
export function checkHeatmapRange(raw: HeatmapRaw, from: string, to: string): void {
  if (raw.from !== from || raw.to !== to || raw.dates[0] !== from || raw.dates[raw.dates.length - 1] !== to) {
    throw new Error('Dữ liệu bản đồ nhiệt không khớp khoảng ngày đã chọn.')
  }
}

// ===================== Giá trị ô, chi tiết tooltip =====================

/** Giá trị để tô màu/gom tổng: tiền = amt; lấp đầy = số máy online. */
export function cellValue(raw: HeatmapRaw, metric: Metric, dayIdx: number, hour: number): number {
  if (metric === 'occupancy') return raw.online.machines[dayIdx][hour]
  return raw.money[metric].amt[dayIdx][hour]
}

export type CellState = {
  value: number
  /** Chưa tới giờ đó (tương lai) và giá trị 0 ⇒ "—", KHÔNG phải số thấp. */
  noData: boolean
  /** Giờ chỉ có phiếu hoàn ⇒ số âm (không đưa vào thang màu). */
  negative: boolean
}

/** Giờ bắt đầu của ô có sau `now` (giờ local) không. */
export function isFutureCell(date: string, hour: number, now: Date): boolean {
  const [y, m, d] = parseYmd(date)
  return new Date(y, m - 1, d, hour, 0, 0, 0).getTime() > now.getTime()
}

export function cellState(raw: HeatmapRaw, metric: Metric, dayIdx: number, hour: number, now: Date): CellState {
  const value = cellValue(raw, metric, dayIdx, hour)
  const future = isFutureCell(raw.dates[dayIdx], hour, now)
  return { value, noData: future && value === 0, negative: value < 0 }
}

export type MoneyDetail = { amt: number; cnt: number; usr: number; avgPerUser: number | null; negative: boolean }
export type OccupancyDetail = {
  machines: number
  machineCount: number
  pct: number | null
  sessions: number
  minutes: number
  avgMinutesPerSession: number | null
}

export function moneyDetail(raw: HeatmapRaw, metric: 'all' | 'topup' | 'svc', dayIdx: number, hour: number): MoneyDetail {
  const b = raw.money[metric]
  const amt = b.amt[dayIdx][hour]
  const usr = b.usr[dayIdx][hour]
  return { amt, cnt: b.cnt[dayIdx][hour], usr, avgPerUser: usr > 0 ? amt / usr : null, negative: amt < 0 }
}

export function occupancyDetail(raw: HeatmapRaw, dayIdx: number, hour: number): OccupancyDetail {
  const machines = raw.online.machines[dayIdx][hour]
  const sessions = raw.online.sessions[dayIdx][hour]
  const minutes = raw.online.minutes[dayIdx][hour]
  const n = raw.machineCount
  return {
    machines,
    machineCount: n,
    pct: n > 0 ? machines / n : null,
    sessions,
    minutes,
    avgMinutesPerSession: sessions > 0 ? minutes / sessions : null,
  }
}

/** Có ít nhất một ô doanh thu hoặc máy online khác 0 (tháng trống hoàn toàn ⇒ UI báo thay vì vẽ bảng xám). */
export function hasAnyData(raw: HeatmapRaw): boolean {
  const any = (m: number[][]) => m.some((row) => row.some((v) => v !== 0))
  return any(raw.money.all.amt) || any(raw.money.topup.amt) || any(raw.money.svc.amt) || any(raw.online.machines)
}

// ===================== Gom ngày / ca =====================

export type DayAgg = {
  date: string
  /** Tổng 24 giờ của ngày (tiền hoặc máy-giờ). */
  total: number
  /** Tổng từng ca (cộng lại == total). */
  shiftTotals: number[]
  /** Lấp đầy: total/(24N). Tiền: null. */
  dayPct: number | null
  /** Lấp đầy: shiftTotal/(24N) ("tỷ trọng ca", cộng các ca == dayPct). Tiền: shiftTotal/total (null nếu total<=0). */
  shiftPct: (number | null)[]
  /** Chỉ lấp đầy: shiftTotal/(số giờ ca × N). Tiền: toàn null. */
  shiftPctInShift: (number | null)[]
  newAccounts: number
}

export type Aggregate = {
  metric: Metric
  shiftCount: number
  machineCount: number
  /** Số giờ của từng ca (cộng lại = 24). */
  shiftLens: number[]
  days: DayAgg[]
}

export function aggregate(raw: HeatmapRaw, cfg: ShiftConfig, metric: Metric): Aggregate {
  const k = cfg.s.length
  const n = raw.machineCount
  const lens = Array.from({ length: k }, (_, i) => shiftLength(cfg, i))
  const shiftOf = Array.from({ length: 24 }, (_, h) => shiftIndexOfHour(cfg, h))
  const days: DayAgg[] = raw.dates.map((date, d) => {
    const shiftTotals = new Array<number>(k).fill(0)
    for (let h = 0; h < 24; h += 1) shiftTotals[shiftOf[h]] += cellValue(raw, metric, d, h)
    const total = shiftTotals.reduce((a, b) => a + b, 0)
    if (metric === 'occupancy') {
      const denom = 24 * n
      return {
        date,
        total,
        shiftTotals,
        dayPct: n > 0 ? total / denom : null,
        shiftPct: shiftTotals.map((v) => (n > 0 ? v / denom : null)),
        shiftPctInShift: shiftTotals.map((v, i) => (n > 0 && lens[i] > 0 ? v / (lens[i] * n) : null)),
        newAccounts: raw.newAccounts[d],
      }
    }
    return {
      date,
      total,
      shiftTotals,
      dayPct: null,
      shiftPct: shiftTotals.map((v) => (total > 0 ? v / total : null)),
      shiftPctInShift: shiftTotals.map(() => null),
      newAccounts: raw.newAccounts[d],
    }
  })
  return { metric, shiftCount: k, machineCount: n, shiftLens: lens, days }
}

/** Tổng theo từng giờ trong khoảng đang xem (chế độ tuần: "giờ vàng"). `hours` đánh chỉ số theo GIỜ 0..23 (không theo thứ tự hiển thị). */
export type HourAgg = {
  /** Tổng 7 (hoặc n) ngày của từng giờ 0..23. */
  hours: number[]
  /** Tổng toàn khoảng (== tổng `hours` == tổng ngày của `aggregate`). */
  total: number
  /** Chỉ lấp đầy: hours[h] / (số ngày × N). Tiền: null. N = 0 ⇒ null từng ô. */
  pct: (number | null)[] | null
}

export function aggregateByHour(raw: HeatmapRaw, metric: Metric): HourAgg {
  const hours = new Array<number>(24).fill(0)
  for (let d = 0; d < raw.dates.length; d += 1) {
    for (let h = 0; h < 24; h += 1) hours[h] += cellValue(raw, metric, d, h)
  }
  const total = hours.reduce((a, b) => a + b, 0)
  const denom = raw.dates.length * raw.machineCount
  const pct = metric === 'occupancy' ? hours.map((v) => (denom > 0 ? v / denom : null)) : null
  return { hours, total, pct }
}

// ===================== Thang màu =====================

/** Phân vị 95 (nearest-rank) của các giá trị KHÔNG âm đã cho. Rỗng ⇒ 0. Số âm bị bỏ khỏi thang. */
export function buildScale(values: readonly number[]): number {
  const v = values.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b)
  if (v.length === 0) return 0
  const p = v[Math.max(0, Math.ceil(0.95 * v.length) - 1)]
  if (p > 0) return p
  // Metric thưa (vd Dịch vụ: đa số ô 0): p95 = 0 mà vẫn có ô dương ⇒ lấy p95 của riêng các ô dương để không bị "tắt" cả thang.
  const pos = v.filter((x) => x > 0)
  return pos.length === 0 ? 0 : pos[Math.max(0, Math.ceil(0.95 * pos.length) - 1)]
}

/** Mức đậm 0..1. Âm ⇒ 0 (UI vẽ riêng theo cờ negative). p95<=0 ⇒ 0, không chia 0. */
export function colorLevel(p95: number, v: number): number {
  if (!(p95 > 0) || !Number.isFinite(v) || v <= 0) return 0
  return Math.min(1, v / p95)
}

/** Các giá trị đưa vào thang: ô đã có dữ liệu (không noData) và không âm. */
export function scaleValues(raw: HeatmapRaw, metric: Metric, now: Date): number[] {
  const out: number[] = []
  for (let d = 0; d < raw.dates.length; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      const st = cellState(raw, metric, d, h, now)
      if (!st.noData && !st.negative) out.push(st.value)
    }
  }
  return out
}

type Rgb = [number, number, number]
const LOW: Rgb = [237, 244, 248]
const HIGH: Record<Metric, Rgb> = {
  all: [14, 74, 110],
  topup: [18, 100, 66],
  svc: [92, 48, 148],
  occupancy: [150, 62, 8],
}

function lerp(a: Rgb, b: Rgb, t: number): Rgb {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]
}

function luminance(c: Rgb): number {
  const f = (x: number) => {
    const s = x / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
}

/** Tỉ lệ tương phản WCAG giữa hai màu. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const WHITE: Rgb = [255, 255, 255]
const INK: Rgb = [0, 0, 0]

/** Chữ trắng/đen theo độ sáng nền: chọn bên có tương phản cao hơn (luôn >= ~4.58:1 nhờ chữ đen/trắng thuần). */
export function textTone(bg: Rgb): 'light' | 'dark' {
  return contrastRatio(bg, WHITE) >= contrastRatio(bg, INK) ? 'light' : 'dark'
}

export type HeatColors = { bg: string; fg: string; bgRgb: Rgb }
const colorCache = new Map<string, HeatColors>()

/** Màu nền + chữ cho một mức đậm (lượng tử hoá 1/64 để cache). */
export function heatColors(level: number, metric: Metric): HeatColors {
  const q = Math.round(Math.min(1, Math.max(0, level)) * 64)
  const key = `${metric}:${q}`
  const hit = colorCache.get(key)
  if (hit) return hit
  const rgb = lerp(LOW, HIGH[metric], q / 64)
  const out: HeatColors = {
    bg: `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`,
    fg: textTone(rgb) === 'light' ? '#ffffff' : '#000000',
    bgRgb: rgb,
  }
  colorCache.set(key, out)
  return out
}

/** Hai đầu dải màu cho legend. */
export function heatGradient(metric: Metric): string {
  const hi = HIGH[metric]
  return `linear-gradient(to right, rgb(${LOW.join(' ')}), rgb(${hi.join(' ')}))`
}

// ===================== Định dạng =====================

const MINUS = '−'

function trimDecimal(x: number, digits: number): string {
  return x.toFixed(digits).replace('.', ',').replace(/,0+$/, '')
}

/** 350k, 1,2tr, 12tr, 1,5tỷ; số âm dùng dấu −. */
export function formatMoneyCompact(v: number): string {
  if (!Number.isFinite(v)) return '—'
  const sign = v < 0 ? MINUS : ''
  const a = Math.abs(v)
  if (a < 1000) return `${sign}${Math.round(a)}`
  if (a < 1_000_000 && Math.round(a / 1000) < 1000) {
    return `${sign}${a < 10_000 ? trimDecimal(a / 1000, 1) : String(Math.round(a / 1000))}k`
  }
  if (a < 1_000_000_000 && Math.round(a / 1_000_000) < 1000) {
    const m = a / 1_000_000
    return `${sign}${m < 100 ? trimDecimal(m, 1) : String(Math.round(m))}tr`
  }
  return `${sign}${trimDecimal(a / 1_000_000_000, 1)}tỷ`
}

/** 1.234.567 (dấu chấm ngăn nghìn); số âm dùng dấu −. */
export function formatMoneyFull(v: number): string {
  if (!Number.isFinite(v)) return '—'
  const r = Math.round(Math.abs(v))
  const s = String(r).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${v < 0 && r !== 0 ? MINUS : ''}${s}`
}

/** `frac` là tỉ lệ (0.4 = 40%). null ⇒ "—". */
export function formatPercent(frac: number | null, digits = 0): string {
  if (frac === null || !Number.isFinite(frac)) return '—'
  return `${(frac * 100).toFixed(digits).replace('.', ',')}%`
}

/** Phút ⇒ "2g05"; dưới 1 giờ ⇒ "35 phút". */
export function formatHours(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  const r = m % 60
  return h > 0 ? `${h}g${String(r).padStart(2, '0')}` : `${r} phút`
}

// ===================== Lịch (không dùng new Date('YYYY-MM-DD') để khỏi lệch múi giờ) =====================

const pad2 = (n: number) => String(n).padStart(2, '0')

export function parseYmd(s: string): [number, number, number] {
  const [y, m, d] = s.split('-').map(Number)
  return [y, m, d]
}

export function toYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`
}

const SHORT_DAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const LONG_DAY = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

/** 0 = Chủ nhật … 6 = Thứ bảy. */
export function weekdayOf(ymd: string): number {
  const [y, m, d] = parseYmd(ymd)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
export const weekdayShort = (ymd: string) => SHORT_DAY[weekdayOf(ymd)]
export const weekdayLong = (ymd: string) => LONG_DAY[weekdayOf(ymd)]
export const isWeekend = (ymd: string) => {
  const w = weekdayOf(ymd)
  return w === 0 || w === 6
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number)
  return { from: toYmd(y, m, 1), to: toYmd(y, m, daysInMonth(y, m)) }
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = parseYmd(ymd)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return toYmd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** Thứ 2 → Chủ nhật của tuần chứa `ymd` (có thể vắt qua 2 tháng/2 năm). */
export function weekRange(ymd: string): { from: string; to: string } {
  const w = weekdayOf(ymd)
  const back = w === 0 ? 6 : w - 1
  const from = addDays(ymd, -back)
  return { from, to: addDays(from, 6) }
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const idx = y * 12 + (m - 1) + delta
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${pad2((idx % 12) + 1)}`
}

export function shiftWeek(ymd: string, delta: number): string {
  return addDays(ymd, delta * 7)
}

/** "2026-12-12" ⇒ "12/12". */
export function formatDayMonth(ymd: string): string {
  const [, m, d] = parseYmd(ymd)
  return `${pad2(d)}/${pad2(m)}`
}

/** Nhãn tuần "Tuần 14/12 – 20/12/2026"; vắt qua 2 năm ghi đủ năm hai đầu: "Tuần 28/12/2026 – 03/01/2027". */
export function formatWeekLabel(from: string, to: string): string {
  const fy = parseYmd(from)[0]
  const [ty, tm, td] = parseYmd(to)
  const end = `${pad2(td)}/${pad2(tm)}/${ty}`
  const start = fy === ty ? formatDayMonth(from) : `${formatDayMonth(from)}/${fy}`
  return `Tuần ${start} – ${end}`
}

/** Nhãn hàng của chế độ tuần: "Thứ Hai 14/12". */
export function weekRowLabel(ymd: string): string {
  return `${weekdayLong(ymd)} ${formatDayMonth(ymd)}`
}

/** "2026-12-12" ⇒ "12" (số ngày, bỏ số 0 đầu). */
export function dayOfMonth(ymd: string): number {
  return parseYmd(ymd)[2]
}

/** Số ngày tính cả hai đầu. */
export function inclusiveDaySpan(from: string, to: string): number {
  const [fy, fm, fd] = parseYmd(from)
  const [ty, tm, td] = parseYmd(to)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
}

// ===================== Lưu khung ca: ánh xạ lỗi server → tiếng Việt (FE-B) =====================

export type ShiftSaveErrorInfo = {
  /** Lỗi từ ApiError (có phản hồi của server). Không có ⇒ lỗi mạng/không kết nối được. */
  fromServer: boolean
  /** 403/RBAC_DENIED/"forbidden" (isForbiddenError của client.ts) — thiếu quyền, không phải lỗi mạng. */
  forbidden?: boolean
  message?: string
  code?: string
  httpStatus?: number
  details?: unknown
}

function flatText(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v)
  } catch {
    return ''
  }
}

/**
 * Mã lỗi `PUT /settings/report-shifts` (HANDOFF B2 mục 4.3): invalid_request (+ field: s, n, s.order, n.empty, n.length, count, no_field),
 * too_long, db_error; không phải admin ⇒ "forbidden"/403. Mã có thể nằm ở message, code hoặc details ⇒ gộp lại rồi tìm.
 */
export function describeShiftSaveError(info: ShiftSaveErrorInfo): string {
  if (info.forbidden) return 'Chỉ quản trị viên được thay đổi khung ca.'
  if (!info.fromServer) return 'Không kết nối được máy chủ. Bản nháp vẫn được giữ, hãy thử lưu lại.'
  const status = info.httpStatus ?? 0
  const text = `${flatText(info.message)} ${flatText(info.code)} ${flatText(info.details)}`.toLowerCase()
  if (status === 404 || status === 501) return 'Máy chủ chưa hỗ trợ khung ca báo cáo (cần cập nhật Server).'
  if (status === 403 || text.includes('forbidden')) return 'Chỉ quản trị viên được thay đổi khung ca.'
  if (text.includes('too_long')) return 'Cấu hình khung ca quá dài để lưu. Hãy rút ngắn tên các ca.'
  if (text.includes('db_error')) return 'Máy chủ không ghi được cấu hình vào cơ sở dữ liệu. Hãy thử lại sau.'
  if (text.includes('invalid_request')) {
    if (text.includes('s.order')) return 'Máy chủ từ chối: các mốc giờ phải tăng dần theo vòng 24 giờ, không trùng nhau.'
    if (text.includes('n.empty')) return 'Máy chủ từ chối: tên ca không được để trống.'
    if (text.includes('n.length')) return 'Máy chủ từ chối: tên ca quá dài hoặc chứa ký tự không được phép.'
    if (text.includes('not_object')) return 'Dữ liệu gửi lên không đúng định dạng.'
    if (text.includes('count')) return 'Máy chủ từ chối: số ca phải từ 1 đến 5.'
    if (text.includes('no_field')) return 'Máy chủ từ chối: thiếu danh sách giờ hoặc tên ca.'
    if (/\bn\b/.test(text)) return 'Máy chủ từ chối tên ca (không được chứa dấu " hoặc \\, biểu tượng cảm xúc).'
    if (/\bs\b/.test(text)) return 'Máy chủ từ chối giờ bắt đầu ca (phải là số nguyên 0 đến 23).'
    return 'Máy chủ từ chối cấu hình khung ca (dữ liệu không hợp lệ).'
  }
  const msg = (info.message ?? '').trim()
  return msg ? `Không lưu được khung ca: ${msg}` : 'Không lưu được khung ca. Hãy thử lại.'
}

/** Thứ Hai đầu tuần muộn nhất được phép xem (tuần chứa hôm nay) — không cho tuần bắt đầu sau hôm nay. */
export function maxWeekStart(todayYmd: string): string {
  return weekRange(todayYmd).from
}
