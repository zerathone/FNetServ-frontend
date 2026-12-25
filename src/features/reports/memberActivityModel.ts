// Model thuần (không React/DOM, không enum/namespace — chạy được bằng node --test --experimental-strip-types) cho trang
// "Phân tích hội viên" (task member-activity-FE). Nguồn: /rptv2 type 45 (tổng quan) và type 46 (danh sách Cũ chưa quay lại);
// định nghĩa nghiệp vụ ở ARCHITECT/DESIGN_MEMBER_ACTIVITY.md. Server đã tính trạng thái — FE chỉ chuẩn hoá, định dạng,
// sắp xếp/lọc, dựng toạ độ biểu đồ và phần trăm hiển thị. Dữ liệu có họ tên + số điện thoại: không log ra console.

import { addDays, formatDayMonth, inclusiveDaySpan, isValidYmd } from './hourlyHeatmapModel.ts'
import { formatIsoDateDisplay } from './reportExportModel.ts'
import { sortRows, type SortState } from '../../lib/tableSort.ts'

// ===================== Hằng số =====================

export const MEMBER_ACTIVITY_TYPE = 45
export const MEMBER_DORMANT_TYPE = 46
/** Mã quyền xem — PHẢI khớp `viewRight` ở reportCatalog.ts và mã server đòi cho type 45/46 (ReportRightPolicy). */
export const MEMBER_ACTIVITY_VIEW_RIGHT = 931044
export const MEMBER_ACTIVITY_MAX_DAYS = 31
export const MEMBER_ACTIVITY_DEFAULT_DAYS = 30
const MIN_FROM_DAY = '2000-01-01'

/** Hiển thị cho hội viên không có dòng đăng nhập nào trong nhật ký (không ghi "chưa từng đăng nhập": log có thể đã bị xoá — D11). */
export const NEVER_LOGGED_IN_TEXT = 'Không có trong nhật ký'
export const MEMBER_EMPTY_DATA_MESSAGE =
  'Máy chủ không trả dữ liệu phân tích hội viên (tham số sai, lỗi đọc cơ sở dữ liệu hoặc không đủ quyền). Hãy thử lại hoặc xem nhật ký máy chủ.'

// ===================== Kiểu dữ liệu đã chuẩn hoá =====================

export type ActivitySnapshot = {
  total: number
  new: number
  current: number
  old: number
  active7: number
  active30: number
  currentNeverLoggedIn: number
  oldNeverLoggedIn: number
}

export type ActivityTrend = {
  new: number[]
  current: number[]
  old: number[]
  active7: number[]
  active30: number[]
  dau: number[]
  registered: number[]
  returned: number[]
}

export type ReturnedRow = {
  userId: number
  userName: string
  fullName: string
  phone: string
  recordDate: string
  /** null khi `neverLoggedIn` (không có đăng nhập trước đó trong nhật ký). */
  prevLogin: string | null
  returnDate: string
  gapDays: number
  returnCount: number
  neverLoggedIn: boolean
}

export type ActivityHistory = {
  earliestLog: string | null
  limited: boolean
}

export type ActivityRaw = {
  from: string
  to: string
  dates: string[]
  history: ActivityHistory
  snapshot: ActivitySnapshot
  trend: ActivityTrend
  returnRate: { oldAtStart: number; returned: number }
  returned: ReturnedRow[]
}

export type DormantRow = {
  userId: number
  userName: string
  fullName: string
  phone: string
  recordDate: string
  lastLogin: string | null
  daysAway: number
  remainMoney: number
  neverLoggedIn: boolean
}

export type DormantRaw = {
  asOf: string
  old: DormantRow[]
}

// ===================== Chuẩn hoá JSON =====================

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isNonNegInt = (v: unknown): v is number => isInt(v) && v >= 0
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Nhận object HOẶC chuỗi JSON (`/rptv2` có thể trả cả hai). Rỗng ⇒ Error (lỗi, không phải "không có hội viên"). */
function toRecord(input: unknown, what: string): Record<string, unknown> {
  let value = input
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) throw new Error(MEMBER_EMPTY_DATA_MESSAGE)
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      throw new Error(`Dữ liệu ${what} không đọc được (không phải JSON).`)
    }
  }
  if (value === null || (Array.isArray(value) && value.length === 0)) throw new Error(MEMBER_EMPTY_DATA_MESSAGE)
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`Dữ liệu ${what} không hợp lệ: không phải đối tượng JSON.`)
  return value as Record<string, unknown>
}

function parseCounts<K extends string>(o: unknown, keys: readonly K[], what: string): Record<K, number> {
  const rec = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>
  const out = {} as Record<K, number>
  for (const k of keys) {
    const v = rec[k]
    if (!isNonNegInt(v)) throw new Error(`Dữ liệu ${what} không hợp lệ: thiếu hoặc sai trường "${k}".`)
    out[k] = v
  }
  return out
}

const SNAPSHOT_KEYS = ['total', 'new', 'current', 'old', 'active7', 'active30', 'currentNeverLoggedIn', 'oldNeverLoggedIn'] as const
const TREND_KEYS = ['new', 'current', 'old', 'active7', 'active30', 'dau', 'registered', 'returned'] as const

function parseReturnedRow(v: unknown, index: number): ReturnedRow {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const bad = () => new Error(`Dữ liệu khách quay lại không hợp lệ ở dòng ${index + 1}.`)
  if (!isInt(o.userId) || !isValidYmd(o.recordDate) || !isValidYmd(o.returnDate)) throw bad()
  if (!isNonNegInt(o.gapDays) || !isNonNegInt(o.returnCount) || typeof o.neverLoggedIn !== 'boolean') throw bad()
  if (o.prevLogin !== null && o.prevLogin !== undefined && !isValidYmd(o.prevLogin)) throw bad()
  return {
    userId: o.userId,
    userName: str(o.userName),
    fullName: str(o.fullName),
    phone: str(o.phone),
    recordDate: o.recordDate,
    prevLogin: o.neverLoggedIn ? null : ((o.prevLogin as string | null | undefined) ?? null),
    returnDate: o.returnDate,
    gapDays: o.gapDays,
    returnCount: o.returnCount,
    neverLoggedIn: o.neverLoggedIn,
  }
}

function parseDormantRow(v: unknown, index: number): DormantRow {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const bad = () => new Error(`Dữ liệu hội viên cũ không hợp lệ ở dòng ${index + 1}.`)
  if (!isInt(o.userId) || !isValidYmd(o.recordDate) || !isNonNegInt(o.daysAway) || typeof o.neverLoggedIn !== 'boolean') throw bad()
  if (typeof o.remainMoney !== 'number' || !Number.isFinite(o.remainMoney)) throw bad()
  if (o.lastLogin !== null && o.lastLogin !== undefined && !isValidYmd(o.lastLogin)) throw bad()
  return {
    userId: o.userId,
    userName: str(o.userName),
    fullName: str(o.fullName),
    phone: str(o.phone),
    recordDate: o.recordDate,
    lastLogin: o.neverLoggedIn ? null : ((o.lastLogin as string | null | undefined) ?? null),
    daysAway: o.daysAway,
    remainMoney: o.remainMoney,
    neverLoggedIn: o.neverLoggedIn,
  }
}

/** type 45. Rỗng/không parse được/sai hình dạng ⇒ Error tiếng Việt (không bao giờ trả dữ liệu hỏng). */
export function parseActivityRaw(input: unknown): ActivityRaw {
  const o = toRecord(input, 'phân tích hội viên')
  if (!isValidYmd(o.from) || !isValidYmd(o.to)) throw new Error('Dữ liệu phân tích hội viên không hợp lệ: thiếu khoảng ngày.')
  if (!Array.isArray(o.dates) || o.dates.length === 0 || o.dates.length > MEMBER_ACTIVITY_MAX_DAYS) {
    throw new Error('Dữ liệu phân tích hội viên không hợp lệ: danh sách ngày sai.')
  }
  for (let i = 0; i < o.dates.length; i += 1) {
    const d = o.dates[i]
    if (!isValidYmd(d) || (i > 0 && d !== addDays(o.dates[i - 1] as string, 1))) {
      throw new Error('Dữ liệu phân tích hội viên không hợp lệ: danh sách ngày sai.')
    }
  }
  const dates = o.dates as string[]
  if (dates[0] !== o.from || dates[dates.length - 1] !== o.to) {
    throw new Error('Dữ liệu phân tích hội viên không hợp lệ: khoảng ngày và danh sách ngày không khớp.')
  }

  const snapshot = parseCounts(o.snapshot, SNAPSHOT_KEYS, 'phân tích hội viên') as ActivitySnapshot

  const t = (o.trend && typeof o.trend === 'object' ? o.trend : {}) as Record<string, unknown>
  const trend = {} as ActivityTrend
  for (const k of TREND_KEYS) {
    const arr = t[k]
    if (!Array.isArray(arr) || arr.length !== dates.length || !arr.every(isNonNegInt)) {
      throw new Error(`Dữ liệu phân tích hội viên không hợp lệ: xu hướng "${k}" sai độ dài hoặc giá trị.`)
    }
    trend[k] = arr as number[]
  }

  const rr = parseCounts(o.returnRate, ['oldAtStart', 'returned'] as const, 'phân tích hội viên')

  const h = (o.history && typeof o.history === 'object' ? o.history : {}) as Record<string, unknown>
  const history: ActivityHistory = {
    earliestLog: isValidYmd(h.earliestLog) ? h.earliestLog : null,
    limited: h.limited === true,
  }

  if (!Array.isArray(o.returned)) throw new Error('Dữ liệu phân tích hội viên không hợp lệ: danh sách khách quay lại sai.')
  const returned = o.returned.map(parseReturnedRow)

  return { from: o.from, to: o.to, dates, history, snapshot, trend, returnRate: rr, returned }
}

/** type 46. */
export function parseDormantRaw(input: unknown): DormantRaw {
  const o = toRecord(input, 'hội viên cũ')
  if (!isValidYmd(o.asOf)) throw new Error('Dữ liệu hội viên cũ không hợp lệ: thiếu ngày tính.')
  if (!Array.isArray(o.old)) throw new Error('Dữ liệu hội viên cũ không hợp lệ: danh sách sai.')
  return { asOf: o.asOf, old: o.old.map(parseDormantRow) }
}

/** Server có thể cắt `to` về hôm nay (giờ máy chủ) nên chấp nhận `to` nhỏ hơn yêu cầu; `from` phải khớp. */
export function checkActivityRange(raw: ActivityRaw, from: string, to: string): void {
  if (raw.from !== from || raw.to > to) throw new Error('Dữ liệu phân tích hội viên không khớp khoảng ngày đã chọn.')
}

export function checkDormantRange(raw: DormantRaw, to: string): void {
  if (raw.asOf > to) throw new Error('Dữ liệu hội viên cũ không khớp ngày đã chọn.')
}

// ===================== Khoảng ngày =====================

export function defaultRange(today: string, days = MEMBER_ACTIVITY_DEFAULT_DAYS): { from: string; to: string } {
  return { from: addDays(today, -(days - 1)), to: today }
}

/** Thông báo lỗi tiếng Việt hoặc null nếu khoảng ngày hợp lệ để gọi server. */
export function checkRange(from: string, to: string, today: string): string | null {
  if (!isValidYmd(from) || !isValidYmd(to)) return 'Hãy chọn khoảng ngày.'
  if (from > to) return 'Ngày bắt đầu không được sau ngày kết thúc.'
  if (to > today) return 'Ngày kết thúc không được sau hôm nay.'
  if (from < MIN_FROM_DAY) return 'Ngày bắt đầu quá xa.'
  if (inclusiveDaySpan(from, to) > MEMBER_ACTIVITY_MAX_DAYS) return `Chỉ xem tối đa ${MEMBER_ACTIVITY_MAX_DAYS} ngày mỗi lần.`
  return null
}

/** Lỗi do thiếu quyền (403 RBAC_DENIED của server khi khách bật enforce, hoặc thông báo của fetchDynamicReport). */
export function isPermissionError(message: string): boolean {
  return /\(403\)|RBAC_DENIED|không có quyền/i.test(message)
}

// ===================== Định dạng =====================

export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** Phần mười của phần trăm (423 ⇒ "42,3%"); null ⇒ "—". */
export function formatTenths(tenths: number | null): string {
  if (tenths === null || !Number.isFinite(tenths)) return '—'
  return `${Math.floor(tenths / 10)},${tenths % 10}%`
}

/** value/total theo phần mười của phần trăm (làm tròn thường); total 0 ⇒ null. */
export function pctTenths(value: number, total: number): number | null {
  if (!(total > 0)) return null
  return Math.round((value * 1000) / total)
}

/**
 * Ba nhóm Mới/Hiện tại/Cũ theo phần mười của phần trăm, đảm bảo CỘNG ĐÚNG 1000 (=100,0%) bằng phương pháp phần dư lớn nhất.
 * Tổng 0 ⇒ null. Cơ sở là tổng ba nhóm (không dùng `snapshot.total` để luôn cộng đủ 100%).
 */
export function shareTenths(snapshot: Pick<ActivitySnapshot, 'new' | 'current' | 'old'>): [number, number, number] | null {
  const vals = [snapshot.new, snapshot.current, snapshot.old]
  const base = vals[0] + vals[1] + vals[2]
  if (!(base > 0)) return null
  const q = vals.map((v) => Math.floor((v * 1000) / base))
  const r = vals.map((v) => (v * 1000) % base)
  let left = 1000 - (q[0] + q[1] + q[2])
  const order = [0, 1, 2].sort((a, b) => r[b] - r[a] || a - b)
  for (const i of order) {
    if (left <= 0) break
    q[i] += 1
    left -= 1
  }
  return [q[0], q[1], q[2]]
}

/** "21/12/2026"; null/rỗng ⇒ "—". */
export function formatDate(ymd: string | null | undefined): string {
  return ymd && isValidYmd(ymd) ? formatIsoDateDisplay(ymd) : '—'
}

export function formatDays(n: number): string {
  return `${formatCount(n)} ngày`
}

/** Số ngày vắng trung bình: 1 chữ số thập phân, dấu phẩy ("47,5 ngày"). */
export function formatAvgDays(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—'
  return `${(Math.round(n * 10) / 10).toFixed(1).replace('.', ',')} ngày`
}

export function lastLoginText(neverLoggedIn: boolean, ymd: string | null): string {
  return neverLoggedIn ? NEVER_LOGGED_IN_TEXT : formatDate(ymd)
}

// ===================== Thẻ KPI =====================

export type KpiKey = 'new' | 'current' | 'old' | 'active7' | 'active30' | 'total'
export type KpiItem = {
  key: KpiKey
  label: string
  value: number
  /** Phần trăm trên tổng hội viên (đã định dạng); null = không hiện. */
  pctText: string | null
  /** Dòng nhỏ phía dưới (vd "trong đó không có trong nhật ký đăng nhập: 3"). */
  note: string | null
  hint: string
}

export function buildKpis(s: ActivitySnapshot): KpiItem[] {
  const share = shareTenths(s)
  return [
    {
      key: 'new',
      label: 'Mới',
      value: s.new,
      pctText: formatTenths(share ? share[0] : null),
      note: null,
      hint: 'Tài khoản tạo từ 0 đến 15 ngày.',
    },
    {
      key: 'current',
      label: 'Hiện tại',
      value: s.current,
      pctText: formatTenths(share ? share[1] : null),
      note: `trong đó không có trong nhật ký đăng nhập: ${formatCount(s.currentNeverLoggedIn)}`,
      hint: 'Tài khoản tạo từ 16 ngày trở lên và vắng không quá 30 ngày.',
    },
    {
      key: 'old',
      label: 'Cũ',
      value: s.old,
      pctText: formatTenths(share ? share[2] : null),
      note: `trong đó không có trong nhật ký đăng nhập: ${formatCount(s.oldNeverLoggedIn)}`,
      hint: 'Tài khoản tạo từ 16 ngày trở lên và vắng quá 30 ngày.',
    },
    {
      key: 'active7',
      label: 'Active 7',
      value: s.active7,
      pctText: formatTenths(pctTenths(s.active7, s.total)),
      note: null,
      hint: 'Có đăng nhập trong 7 ngày gần nhất (tính cả ngày cuối kỳ).',
    },
    {
      key: 'active30',
      label: 'Active 30',
      value: s.active30,
      pctText: formatTenths(pctTenths(s.active30, s.total)),
      note: null,
      hint: 'Có đăng nhập trong 30 ngày gần nhất (tính cả ngày cuối kỳ).',
    },
    {
      key: 'total',
      label: 'Tổng hội viên',
      value: s.total,
      pctText: null,
      note: null,
      hint: 'Hội viên còn hoạt động đã tồn tại tại ngày cuối kỳ (Mới + Hiện tại + Cũ).',
    },
  ]
}

// ===================== Khách quay lại =====================

export type ReturnSummary = {
  /** Số dòng khách quay lại trong kỳ (`returned.length`). */
  count: number
  oldAtStart: number
  returnedFromOld: number
  /** Tỷ lệ kéo về (0..1); null khi `oldAtStart = 0`. Khác mẫu số với `count` — hai số đếm trên hai tập khác nhau. */
  rate: number | null
  rateText: string
  avgGap: number | null
  maxGap: number | null
}

export function buildReturnSummary(raw: Pick<ActivityRaw, 'returned' | 'returnRate'>): ReturnSummary {
  const rows = raw.returned
  const { oldAtStart, returned: returnedFromOld } = raw.returnRate
  const rate = oldAtStart > 0 ? returnedFromOld / oldAtStart : null
  const gaps = rows.map((r) => r.gapDays)
  return {
    count: rows.length,
    oldAtStart,
    returnedFromOld,
    rate,
    rateText: formatTenths(rate === null ? null : Math.round(rate * 1000)),
    avgGap: gaps.length > 0 ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
    maxGap: gaps.length > 0 ? Math.max(...gaps) : null,
  }
}

/** Lọc "vắng từ N ngày": giữ dòng có `gapDays >= N`; N null ⇒ không lọc. */
export const DEFAULT_MIN_GAP_DAYS = 31

export function filterReturnedByGap(rows: ReturnedRow[], minDays: number | null): ReturnedRow[] {
  if (minDays === null) return rows
  return rows.filter((r) => r.gapDays >= minDays)
}

/** Ô nhập "vắng từ … ngày": rỗng hoặc không phải số nguyên không âm ⇒ null (không lọc). */
export function parseMinGapDays(text: string): number | null {
  const t = text.trim()
  if (!/^\d{1,4}$/.test(t)) return null
  return Number(t)
}

export type ReturnedSortKey = 'userName' | 'fullName' | 'phone' | 'recordDate' | 'prevLogin' | 'returnDate' | 'gapDays' | 'returnCount'
export type DormantSortKey = 'userName' | 'fullName' | 'phone' | 'recordDate' | 'lastLogin' | 'daysAway' | 'remainMoney'

export const DEFAULT_RETURNED_SORT: SortState<ReturnedSortKey> = { key: 'gapDays', dir: 'desc' }
export const DEFAULT_DORMANT_SORT: SortState<DormantSortKey> = { key: 'daysAway', dir: 'desc' }

/** Chuỗi rỗng xếp cuối (null) thay vì đứng đầu khi sắp tăng dần. */
const textKey = (s: string): string | null => (s === '' ? null : s)

export function sortReturned(rows: ReturnedRow[], sort: SortState<ReturnedSortKey>): ReturnedRow[] {
  return sortRows(rows, sort, {
    userName: (r) => textKey(r.userName),
    fullName: (r) => textKey(r.fullName),
    phone: (r) => textKey(r.phone),
    recordDate: (r) => r.recordDate,
    prevLogin: (r) => r.prevLogin,
    returnDate: (r) => r.returnDate,
    gapDays: (r) => r.gapDays,
    returnCount: (r) => r.returnCount,
  })
}

export function sortDormant(rows: DormantRow[], sort: SortState<DormantSortKey>): DormantRow[] {
  return sortRows(rows, sort, {
    userName: (r) => textKey(r.userName),
    fullName: (r) => textKey(r.fullName),
    phone: (r) => textKey(r.phone),
    recordDate: (r) => r.recordDate,
    lastLogin: (r) => r.lastLogin,
    daysAway: (r) => r.daysAway,
    remainMoney: (r) => r.remainMoney,
  })
}

// ===================== Ghi chú lịch sử nhật ký =====================

/** `history.limited` chỉ là ghi chú (không phải lỗi, không đổi cách tính). null = không cần hiện. */
export function historyNote(h: ActivityHistory): string | null {
  if (!h.limited) return null
  const tail = 'Khách không có trong nhật ký được tính vắng từ ngày tạo tài khoản.'
  if (h.earliestLog === null) return `Chưa có nhật ký đăng nhập nào. ${tail}`
  return `Nhật ký đăng nhập chỉ còn từ ngày ${formatIsoDateDisplay(h.earliestLog)}. ${tail}`
}

// ===================== Biểu đồ xu hướng =====================

export type ChartSize = { width: number; height: number; padLeft: number; padRight: number; padTop: number; padBottom: number }
export const DEFAULT_CHART_SIZE: ChartSize = { width: 880, height: 300, padLeft: 48, padRight: 16, padTop: 16, padBottom: 34 }

/** Nhóm cột xếp chồng, thứ tự từ DƯỚI lên trên. */
export const STACK_KEYS = ['old', 'current', 'new'] as const
export type StackKey = (typeof STACK_KEYS)[number]
export const STACK_LABEL: Record<StackKey, string> = { new: 'Mới', current: 'Hiện tại', old: 'Cũ' }

export const LINE_KEYS = ['active7', 'active30', 'dau'] as const
export type LineKey = (typeof LINE_KEYS)[number]
export const LINE_LABEL: Record<LineKey, string> = { active7: 'Active 7', active30: 'Active 30', dau: 'Người chơi trong ngày' }

export type NiceScale = { max: number; step: number; ticks: number[] }

/** Thang trục Y đếm số nguyên: bước 1/2/5 × 10^k, ~4 vạch; giá trị 0 ⇒ thang 0..4 (không vẽ trục rỗng/chia 0). */
export function niceScale(maxValue: number, targetTicks = 4): NiceScale {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { max: 4, step: 1, ticks: [0, 1, 2, 3, 4] }
  const rough = maxValue / targetTicks
  const mag = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / mag
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
  step = Math.max(1, Math.round(step))
  const max = Math.ceil(maxValue / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= max; v += step) ticks.push(v)
  return { max, step, ticks }
}

export type ChartSeg = { key: StackKey; value: number; y: number; h: number }
export type ChartDay = {
  index: number
  date: string
  label: string
  /** Tâm cột theo trục X. */
  x: number
  barX: number
  barW: number
  total: number
  segs: ChartSeg[]
  showLabel: boolean
}
export type ChartLine = { key: LineKey; label: string; path: string; points: { x: number; y: number; value: number }[] }
export type TrendChart = {
  size: ChartSize
  plotLeft: number
  plotRight: number
  plotTop: number
  plotBottom: number
  yMax: number
  ticks: { value: number; y: number }[]
  days: ChartDay[]
  lines: ChartLine[]
}

export function buildTrendChart(raw: Pick<ActivityRaw, 'dates' | 'trend'>, size: ChartSize = DEFAULT_CHART_SIZE): TrendChart {
  const n = raw.dates.length
  const plotLeft = size.padLeft
  const plotRight = size.width - size.padRight
  const plotTop = size.padTop
  const plotBottom = size.height - size.padBottom
  const plotW = plotRight - plotLeft
  const plotH = plotBottom - plotTop
  const t = raw.trend

  let maxValue = 0
  for (let i = 0; i < n; i += 1) {
    maxValue = Math.max(maxValue, t.new[i] + t.current[i] + t.old[i], t.active7[i], t.active30[i], t.dau[i])
  }
  const scale = niceScale(maxValue)
  const yOf = (v: number) => plotBottom - (v / scale.max) * plotH

  const bandW = n > 0 ? plotW / n : plotW
  const barW = Math.max(2, bandW * 0.62)
  const every = Math.max(1, Math.ceil(40 / Math.max(bandW, 1)))

  const days: ChartDay[] = raw.dates.map((date, i) => {
    const x = plotLeft + (i + 0.5) * bandW
    let acc = 0
    const segs: ChartSeg[] = STACK_KEYS.map((key) => {
      const value = t[key][i]
      const y0 = yOf(acc)
      acc += value
      const y1 = yOf(acc)
      return { key, value, y: y1, h: Math.max(0, y0 - y1) }
    })
    return { index: i, date, label: formatDayMonth(date), x, barX: x - barW / 2, barW, total: acc, segs, showLabel: i % every === 0 }
  })

  const lines: ChartLine[] = LINE_KEYS.map((key) => {
    const points = raw.dates.map((_, i) => ({ x: days[i].x, y: yOf(t[key][i]), value: t[key][i] }))
    const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${round2(p.x)},${round2(p.y)}`).join(' ')
    return { key, label: LINE_LABEL[key], path, points }
  })

  return {
    size,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    yMax: scale.max,
    ticks: scale.ticks.map((value) => ({ value, y: yOf(value) })),
    days,
    lines,
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** Đủ số của một ngày (tooltip). */
export function dayDetail(raw: Pick<ActivityRaw, 'dates' | 'trend'>, index: number): { title: string; rows: [string, string][] } | null {
  if (index < 0 || index >= raw.dates.length) return null
  const t = raw.trend
  const total = t.new[index] + t.current[index] + t.old[index]
  return {
    title: formatDate(raw.dates[index]),
    rows: [
      ['Tổng hội viên', formatCount(total)],
      ['Mới', formatCount(t.new[index])],
      ['Hiện tại', formatCount(t.current[index])],
      ['Cũ', formatCount(t.old[index])],
      ['Active 7', formatCount(t.active7[index])],
      ['Active 30', formatCount(t.active30[index])],
      ['Người chơi trong ngày', formatCount(t.dau[index])],
      ['Tài khoản tạo mới', formatCount(t.registered[index])],
      ['Khách cũ quay lại', formatCount(t.returned[index])],
    ],
  }
}

/** Mô tả chữ ngắn cho trình đọc màn hình (biểu đồ không đọc được bằng SVG). */
export function trendSummaryText(raw: Pick<ActivityRaw, 'dates' | 'trend'>): string {
  const n = raw.dates.length
  if (n === 0) return 'Không có dữ liệu xu hướng.'
  const last = n - 1
  const t = raw.trend
  return `Xu hướng hội viên từ ${formatDate(raw.dates[0])} đến ${formatDate(raw.dates[last])}. Ngày cuối: Mới ${t.new[last]}, Hiện tại ${t.current[last]}, Cũ ${t.old[last]}, Active 7 ${t.active7[last]}, Active 30 ${t.active30[last]}.`
}

/** Bảng số liệu theo ngày (thay thế dạng chữ của biểu đồ). */
export function trendTableRows(raw: Pick<ActivityRaw, 'dates' | 'trend'>): (string | number)[][] {
  const t = raw.trend
  return raw.dates.map((date, i) => [
    formatDate(date),
    t.new[i],
    t.current[i],
    t.old[i],
    t.active7[i],
    t.active30[i],
    t.dau[i],
    t.registered[i],
    t.returned[i],
  ])
}
export const TREND_TABLE_HEADERS = [
  'Ngày',
  'Mới',
  'Hiện tại',
  'Cũ',
  'Active 7',
  'Active 30',
  'Người chơi trong ngày',
  'Tài khoản tạo mới',
  'Khách cũ quay lại',
]
