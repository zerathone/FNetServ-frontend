import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  AppWindow,
  ArrowDown,
  ArrowUp,
  CaretDown,
  CaretRight,
  Circuitry,
  ClockCountdown,
  Cpu,
  Desktop,
  Fan,
  Fire,
  FrameCorners,
  Funnel,
  GraphicsCard,
  HardDrive,
  Lightning,
  MagnifyingGlass,
  Memory,
  MinusCircle,
  Network,
  PlusCircle,
  SelectionForeground,
  Speedometer,
  TextColumns,
  Thermometer,
  TrendUp,
  Warning,
  WindowsLogo,
  X,
  XCircle,
} from '@phosphor-icons/react'
import {
  getWorkstationHardware,
  getWorkstationsHardwareAll,
  getWorkstationsRuntime,
  type WorkstationAppActivity,
  type WorkstationHardware,
  type WorkstationHotMetricId,
  type WorkstationHotProcess,
  type WorkstationHotProcesses,
  type WorkstationRuntime,
} from '../../api/workstations'
import { appNameHint } from './appNames'
import { appsApi } from '../../api/apps'
import { Button, PageHeader, SearchListButton, StateView, type StatusTone } from '../../design-system/components'

const HM_PC_LIST_ID = 'hm-pc-options'
import {
  dataVolume,
  FAN_DANGER_PCT,
  FAN_WARN_PCT,
  fanTone,
  hardwareErrorsTitle,
  joinParts,
  LOAD_DANGER_PCT,
  LOAD_WARN_PCT,
  loadTone,
  num,
  TEMP_DANGER_C,
  TEMP_WARN_C,
  tempTone,
} from '../workstations/MachineTechExtras'
import { getWinLicenseView, WORKSTATION_STATUS } from '../workstations/workstationModel'
import {
  ALERT_DEVICES,
  ALERT_TONES,
  alertKey,
  hwErrorTone,
  type AlertDevice,
  type AlertMetric,
  type AlertTone,
} from './healthAlertModel'
// Dung chung khung/ban/toolbar cua trang May tram (.ws-workspace, .ws-toolbar, .ws-content, .ws-table__*).
import '../workstations/workstations.css'
import './health-monitor.css'

// Trang "Theo doi hoat dong" (/health_monitor). Bang dang luoi (giong trang May tram): header LUON hien
// du cot, ke ca luc dang tai / loi / rong -- trang thai nam trong than bang. O du lieu chi dung CHU + MAU:
// binh thuong = chu thuong; warning/danger = cham tron mau + chu dam (mau chu van la mau thuong) + tooltip.
// Icon loai chi so (CPU/GPU/RAM..., nhiet ke, dong ho tai) nam o HEADER. Nguong mau DUNG CHUNG voi drawer
// chi tiet may (MachineTechExtras).

const NO_DATA = '—'
const POLL_MS = 30_000
const FLASH_MS = 3_000
const POLL_STEP_COUNT = 5
const POLL_STEP_FLASH_MS = 700

// Cot SO LIEU (sau cot ten may), khai bao 1 cho: thu tu = thu tu hien tren bang. `min` (rem) = do rong toi
// thieu cua track -- dung de tinh min-width chung cho header + than (2 luoi rieng phai bang nhau moi thang cot),
// KHONG go tay. `optional` = nguoi dung an/hien duoc qua nut "Cot hien thi" (luu localStorage); cot bat buoc
// (nhiet do, Dung/Tong, Mang) luon hien. Mang chi co 2 cot nen khong dua vao menu.
const flex = (min: number, fr = 1) => ({ min, track: `minmax(${min}rem, ${fr}fr)` })
const fixed = (rem: number) => ({ min: rem, track: `${rem}rem` })

type GroupId = 'use' | 'cpu' | 'gpu' | 'ram' | 'disk' | 'net'
type DataCol = {
  id: string
  group: GroupId
  label: string
  icon?: typeof Thermometer
  track: { min: number; track: string }
  optional?: boolean
}

const GROUPS: Record<GroupId, { label: string; icon: typeof Cpu }> = {
  use: { label: 'Đang sử dụng', icon: AppWindow },
  cpu: { label: 'CPU', icon: Cpu },
  gpu: { label: 'GPU', icon: GraphicsCard },
  ram: { label: 'RAM', icon: Memory },
  disk: { label: 'Ổ cứng', icon: HardDrive },
  net: { label: 'Mạng', icon: Network },
}

const DATA_COLS: DataCol[] = [
  // Cot "Dang su dung" (task hwm-app-activity): app + tieu de cua so dang active, ngay sau cot Ten may. Nhom chi
  // co 1 cot nen nhan nhom ("Dang su dung") va nhan cot khac chu. O cot render rieng (ActiveAppCell), khong
  // qua renderDataCell vi can biet may offline / du lieu qua han / nut mo rong.
  { id: 'use.active', group: 'use', label: 'Ứng dụng · Cửa sổ', track: flex(15, 3), optional: true },
  { id: 'cpu.temp', group: 'cpu', label: 'Nhiệt độ', icon: Thermometer, track: flex(5.5) },
  { id: 'cpu.load', group: 'cpu', label: 'Tải', icon: Speedometer, track: flex(5.5), optional: true },
  { id: 'cpu.power', group: 'cpu', label: 'Công suất', icon: Lightning, track: flex(5.5), optional: true },
  { id: 'gpu.temp', group: 'gpu', label: 'Nhiệt độ', icon: Thermometer, track: flex(5.5) },
  { id: 'gpu.load', group: 'gpu', label: 'Tải', icon: Speedometer, track: flex(5.5), optional: true },
  { id: 'gpu.fan', group: 'gpu', label: 'Quạt', icon: Fan, track: flex(8), optional: true }, // % + RPM cung dong
  { id: 'gpu.power', group: 'gpu', label: 'Công suất', icon: Lightning, track: flex(5.5), optional: true },
  { id: 'ram.load', group: 'ram', label: 'Tải', icon: Speedometer, track: flex(5.5), optional: true },
  { id: 'ram.usage', group: 'ram', label: 'Dùng / Tổng', track: fixed(8.5) },
  { id: 'disk.temp', group: 'disk', label: 'Nhiệt độ', icon: Thermometer, track: flex(5.5), optional: true },
  { id: 'disk.load', group: 'disk', label: 'Tải', icon: Speedometer, track: flex(5.5), optional: true },
  { id: 'net.up', group: 'net', label: 'Tải lên', icon: ArrowUp, track: flex(6) },
  { id: 'net.down', group: 'net', label: 'Tải xuống', icon: ArrowDown, track: flex(6) },
]
const OPTIONAL_COL_IDS = new Set(DATA_COLS.filter((col) => col.optional).map((col) => col.id))
// Nhom co it nhat 1 cot tuy chon -> hien trong menu (kem cot bat buoc cua nhom, mo + khoa).
const MENU_GROUPS = (Object.keys(GROUPS) as GroupId[]).filter((g) => DATA_COLS.some((col) => col.group === g && col.optional))
// Luu = danh sach id cot tuy chon dang HIEN (key v2) + danh sach id cot tuy chon NGUOI DUNG DA TUNG THAY
// (key "known"). Chi luu "dang hien" thi khong phan biet duoc "nguoi dung chu dong an" voi "chua tung thay cot
// nay" -> cot tuy chon them sau se khong bao gio hien voi nguoi da luu cau hinh. Co danh sach "da biet": luc
// tai, cot tuy chon NAO CHUA TUNG BIET (khong nam trong known) duoc cong vao danh sach hien (mac dinh hien); cot
// da biet ma nguoi dung an thi giu an. Ghi lai known = toan bo cot tuy chon hien co (effect luu cau hinh).
// => them cot tuy chon moi sau nay: chi cap nhat DATA_COLS, KHONG can sua gi o day.
// Di cu: .v1 (khong co known) -> known = LEGACY_KNOWN_V1 (cac cot co o thoi v1, khong gom use.active) nen use.active
// duoc hien. .v2 san co ma chua co known (ban dau cua task nay) -> known = v1 + use.active nen cot nguoi dung da an
// van an. v1 giu nguyen (khong xoa) de quay ve ban cu van doc duoc. JSON hong / localStorage bi chan -> mac dinh.
const COLUMN_STORAGE_KEY = 'fnet.health-monitor.visible-columns.v2'
const COLUMN_KNOWN_STORAGE_KEY = 'fnet.health-monitor.known-columns.v2'
const COLUMN_STORAGE_KEY_V1 = 'fnet.health-monitor.visible-columns.v1'
const LEGACY_KNOWN_V1 = ['cpu.load', 'cpu.power', 'gpu.load', 'gpu.fan', 'gpu.power', 'ram.load', 'disk.load']
const LEGACY_KNOWN_V2_FIRST = [...LEGACY_KNOWN_V1, 'use.active']
// Cột ẨN MẶC ĐỊNH: nhóm Ổ cứng (nhiệt độ + tải) -- ổ cứng máy trạm chạy bootrom/diskless là ổ ảo hóa nên số đo vô nghĩa.
// Vẫn bật lại được ở menu "Tùy chọn". Cấu hình đã lưu từ trước đợt đổi này: ẩn luôn cả nhóm MỘT lần, nhận biết bằng cờ riêng
// (chưa có cờ = chưa áp). Cờ chỉ ghi ở effect lưu cấu hình, sau khi state đã tính xong; sau đó người dùng bật lại là giữ.
// KHÔNG dùng known-columns làm mốc: effect lưu ghi known = mọi cột hiện có, chạy lại cả khi HMR/sửa code giữ state cũ.
const DEFAULT_HIDDEN_COL_IDS = ['disk.temp', 'disk.load']
const DEFAULT_HIDDEN_APPLIED_KEY = 'fnet.health-monitor.disk-hidden-default.v1'

function defaultHiddenApplied(): boolean {
  try {
    return window.localStorage.getItem(DEFAULT_HIDDEN_APPLIED_KEY) === '1'
  } catch {
    return false
  }
}

/** Doc 1 danh sach id cot tuy chon tu localStorage; loi/hong/khong phai mang -> null. Id la bi bo. */
function readStoredColumns(key: string): Set<string> | null {
  try {
    const stored = window.localStorage.getItem(key)
    if (!stored) return null
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed)) return null
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && OPTIONAL_COL_IDS.has(id)))
  } catch {
    return null
  }
}

/** Mac dinh: hien cot tuy chon TRU DEFAULT_HIDDEN_COL_IDS. Luu = danh sach id cot tuy
    chon dang HIEN; id la/khong con tuy chon bi bo; cot tuy chon chua tung biet -> hien (xem chu thich tren). */
function getInitialVisibleOptional(): Set<string> {
  const current = readStoredColumns(COLUMN_STORAGE_KEY)
  const visible = current ?? readStoredColumns(COLUMN_STORAGE_KEY_V1)
  if (!visible) return new Set([...OPTIONAL_COL_IDS].filter((id) => !DEFAULT_HIDDEN_COL_IDS.includes(id)))
  // known chi tin khi v2 doc duoc (2 key luon ghi cung luc); v2 hong ma con v1 -> coi nhu di cu tu v1.
  const known = new Set(
    current ? (readStoredColumns(COLUMN_KNOWN_STORAGE_KEY) ?? LEGACY_KNOWN_V2_FIRST) : LEGACY_KNOWN_V1,
  )
  for (const id of OPTIONAL_COL_IDS) {
    if (!known.has(id)) visible.add(id)
  }
  if (!defaultHiddenApplied()) DEFAULT_HIDDEN_COL_IDS.forEach((id) => visible.delete(id))
  return visible
}

const GRID_GAP_REM = 0.5 // column-gap: var(--space-2)
const GRID_PAD_REM = 0.75 // padding ngang .hm-head/.hm-row: var(--space-3) moi ben
// Cot ten may CO GIAN THEO NOI DUNG: rong dung bang dong dai nhat (cham + ten + canh bao + thoi gian can
// phai) -- do bang DOM sau khi render (moi dong la 1 luoi rieng nen CSS khong tu dong bo duoc). Chua do
// xong (render dau) -> tam NAME_FALLBACK_REM.
const NAME_FALLBACK_REM = 11

function gridStyleFor(nameColPx: number | null, cols: DataCol[]) {
  const nameTrack = nameColPx ? `${nameColPx}px` : `${NAME_FALLBACK_REM}rem`
  const dataMinRem = cols.reduce((sum, col) => sum + col.track.min, 0) + GRID_GAP_REM * cols.length + GRID_PAD_REM * 2
  return {
    '--hm-columns': [nameTrack, ...cols.map((col) => col.track.track)].join(' '),
    '--hm-min-width': `calc(${nameTrack} + ${dataMinRem}rem)`,
  } as CSSProperties
}
/** Do rong tu nhien (khong bi cat) cua o ten may o tung dong -> lay lon nhat. Cong scrollWidth cua tung
    phan tu con tren dong ten (ten / canh bao / thoi gian -- khoang cach giua chung la PADDING nen da nam
    trong scrollWidth) + dong phien ban/ban quyen Windows (cung cach cong), cong o cham dau dong. */
function measureNameColumn(table: HTMLElement): number {
  let max = 0
  table.querySelectorAll<HTMLElement>('.hm-row').forEach((row) => {
    const expandBtn = row.querySelector<HTMLElement>('.hm-expand-btn')
    const dot = row.querySelector<HTMLElement>('.hm-fresh')
    const line = row.querySelector<HTMLElement>('.hm-name-line')
    const sub = row.querySelector<HTMLElement>('.hm-sub-line')
    let lineW = 0
    if (line) {
      for (const child of Array.from(line.children) as HTMLElement[]) lineW += child.scrollWidth
    }
    const expandW = expandBtn ? expandBtn.offsetWidth + parseFloat(getComputedStyle(expandBtn).marginRight || '0') : 0
    const dotW = dot ? dot.offsetWidth + parseFloat(getComputedStyle(dot).marginRight || '0') : 0
    let subW = 0
    if (sub) {
      for (const child of Array.from(sub.children) as HTMLElement[]) subW += child.scrollWidth
    }
    max = Math.max(max, expandW + dotW + Math.max(lineW, subW))
  })
  // Chi theo noi dung cac dong; header "Ten may" khong tham gia (can giua, tag loc tu cat "..." neu chat).
  return max > 0 ? Math.ceil(max) + 2 : 0
}

// Thong ke canh bao (tren bang): luat + nhom (GPU/CPU/loi may tram) nam o healthAlertModel.ts, dung chung voi
// badge o menu trai. Chi nut co so may > 0 moi hien; khong co nut nao -> an ca khoi. Bam = loc bang.

function Empty() {
  return <span className="hm-empty">{NO_DATA}</span>
}

type FlashArrow = 'up' | 'down' | null

/** `text` doi so voi lan render truoc -> flash=true trong FLASH_MS (sang mau chu) roi tu tat.
    Neu co `numeric` va no doi, kem huong tang/giam (▲/▼); numeric giu nguyen/khong co -> khong mui ten. */
function useFlashDirection(text: string | null, numeric?: number | null) {
  const [flash, setFlash] = useState(false)
  const [arrow, setArrow] = useState<FlashArrow>(null)
  const prevTextRef = useRef(text)
  const prevNumRef = useRef(numeric)

  useEffect(() => {
    if (prevTextRef.current === text) return
    const prevNum = prevNumRef.current
    const dir: FlashArrow =
      numeric != null && prevNum != null && numeric !== prevNum ? (numeric > prevNum ? 'up' : 'down') : null
    prevTextRef.current = text
    prevNumRef.current = numeric
    setFlash(true)
    setArrow(dir)
    const timer = setTimeout(() => {
      setFlash(false)
      setArrow(null)
    }, FLASH_MS)
    return () => clearTimeout(timer)
  }, [text, numeric])

  return { flash, arrow }
}

/** O du lieu: binh thuong = chu thuong; warning/danger = cham tron mau + chu dam + tooltip.
    Gia tri vua doi so voi lan cap nhat truoc -> chu sang mau trong FLASH_MS roi tu mo dan ve binh
    thuong; neu truyen kem `value` so va no tang/giam thi them ▲/▼ trong luc sang mau. */
function Cell({
  text,
  tone = 'neutral',
  tip,
  value,
}: {
  text: string | null
  tone?: StatusTone
  tip?: string
  value?: number | null
}) {
  const { flash, arrow } = useFlashDirection(text, value)
  if (text === null) return <Empty />
  const arrowGlyph = arrow === 'up' ? '▲ ' : arrow === 'down' ? '▼ ' : ''
  // Mau flash theo huong: tang = xanh, giam = do, doi ma khong ro huong (vd text thuong) = xanh duong.
  const flashClass = flash ? `hm-flash${arrow ? ` hm-flash--${arrow}` : ''}` : undefined
  if (tone !== 'warning' && tone !== 'danger') {
    return (
      <span className={flashClass}>
        {arrowGlyph}
        {text}
      </span>
    )
  }
  return (
    <span className="hm-cell" title={tip}>
      <span className={`hm-dot hm-dot--${tone}`} aria-hidden="true" />
      <strong className={flashClass}>
        {arrowGlyph}
        {text}
      </strong>
    </span>
  )
}

function TempCell({ value }: { value: number | null | undefined }) {
  const tone = tempTone(value ?? null)
  return (
    <Cell
      text={num(value, '°C')}
      value={value ?? null}
      tone={tone}
      tip={tone === 'danger' ? `Quá nhiệt: trên ${TEMP_DANGER_C}°C` : `Nóng: trên ${TEMP_WARN_C}°C`}
    />
  )
}

/** `culprit` = dong "Dang ngon: <exe> <v>" (task hwm-hot-procs) -- chi hien trong tooltip khi o o muc warning/danger. */
function LoadCell({ value, culprit }: { value: number | null | undefined; culprit?: string | null }) {
  const tone = loadTone(value ?? null)
  const base = tone === 'danger' ? `Quá tải: trên ${LOAD_DANGER_PCT}%` : `Tải cao: trên ${LOAD_WARN_PCT}%`
  return (
    <Cell
      text={num(value, '%')}
      value={value ?? null}
      tone={tone}
      tip={culprit ? `${base}\n${culprit}` : base}
    />
  )
}

/** Quat GPU: % dieu khien (tinh mau canh bao) + toc do RPM ngay canh ben phai, cung dong. Server cu / GPU
    khong co cam bien RPM -> chi co %. */
function FanCell({ pct, rpm }: { pct: number | null | undefined; rpm: number | null | undefined }) {
  const tone = fanTone(pct ?? null)
  const rpmText = num(rpm, ' RPM')
  return (
    <span className="hm-fan">
      <Cell
        text={num(pct, '%')}
        value={pct ?? null}
        tone={tone}
        tip={tone === 'danger' ? `Quạt quay rất mạnh: trên ${FAN_DANGER_PCT}%` : `Quạt quay mạnh: trên ${FAN_WARN_PCT}%`}
      />
      {rpmText ? (
        <span className="hm-fan__rpm" title="Tốc độ quạt GPU (vòng/phút)">
          {rpmText}
        </span>
      ) : null}
    </span>
  )
}
// hwm.exe gui moi ~3,5-4 phut (timer 213s cua Scheduler) -> trong 10 phut van co du lieu = gui deu.
const DATA_FRESH_MS = 10 * 60_000

/** Cham DO TUOI du lieu phan cung o DAU dong (truoc ten may): xanh = nhan du lieu trong 10 phut,
    vang = lau hon, xam mo = may da tat. Chua tung co du lieu (hwm tat / Server vua khoi dong) ->
    o trong cung kich thuoc (giu ten may thang hang). */
function DataFreshDot({
  hw,
  offline,
  nowMs,
}: {
  hw: WorkstationHardware | null
  offline: boolean
  nowMs: number
}) {
  let dot: 'success' | 'warning' | 'off' | null = null
  let tip: string | undefined
  if (offline) {
    dot = 'off'
    tip = 'Máy đã tắt / mất kết nối'
  } else if (hw?.updatedAtSec) {
    const fresh = nowMs - hw.updatedAtSec * 1000 <= DATA_FRESH_MS
    const last = formatUpdated(hw.updatedAtSec, nowMs)
    dot = fresh ? 'success' : 'warning'
    tip = fresh
      ? `Máy trạm gửi dữ liệu phần cứng đều đặn (lần gần nhất: ${last})`
      : `Quá ${DATA_FRESH_MS / 60_000} phút chưa nhận dữ liệu phần cứng (lần gần nhất: ${last})`
  }
  return (
    <span
      className={`hm-dot hm-fresh${dot ? ` hm-dot--${dot}` : ''}`}
      title={tip}
      role={tip ? 'img' : undefined}
      aria-label={tip}
      aria-hidden={tip ? undefined : true}
    />
  )
}

/** Ban quyen Windows o dong DUOI ten may, canh phai (duoi thoi diem cap nhat): logo Windows + key (5 ky tu
    cuoi) -- cung nguon `winLicense` + cung nhan/mau voi cot Windows o trang May tram. Mau logo + chu theo
    trang thai: success = da kich hoat; danger = chua kich hoat; warning = dung thu / het han dung thu /
    ban khong chinh hang / dang thong bao / gia han tam. Khong co key (WMI khong tra) -> hien nhan trang thai
    thay key. Tooltip day du: nhan · kenh · key · so ngay gia han. Chua co du lieu -> null (KHONG hien gi:
    may co the chay client cu / tat hwm / Server vua restart, hien "—" de bi doc thanh "chua kich hoat"). */
function WinLicenseMark({ machine }: { machine: WorkstationRuntime }) {
  const lic = getWinLicenseView(machine)
  if (!lic) return null
  const title = [lic.label, lic.channel, lic.pkey ? `Key ...${lic.pkey}` : '', lic.graceText].filter(Boolean).join(' · ')
  return (
    <span className={`hm-winlic hm-winlic--${lic.tone}`} title={`Windows: ${title}`}>
      <WindowsLogo size={13} weight="fill" aria-hidden="true" />
      <span className="hm-winlic__text">{lic.pkey || lic.label}</span>
    </span>
  )
}

function ramUsage(ram: WorkstationHardware['ram'] | undefined) {
  if (!ram || ram.usedGB === null || ram.availableGB === null) return null
  return `${ram.usedGB.toFixed(1)} / ${(ram.usedGB + ram.availableGB).toFixed(1)} GB`
}

/** "Vừa xong" / "1 ph trước" / "2 giờ trước"...; qua 24h thi hien ngay gio tuyet doi. Dang thu gon
    (vd "phút" -> "ph") cho vua cot hep -- Intl.RelativeTimeFormat 'vi' khong co dang ngan nay.
    nowMs = gio SERVER uoc tinh (updatedAtSec la gio Server nhan du lieu; trinh duyet co the lech gio). */
function formatUpdated(sec: number | null | undefined, nowMs: number) {
  if (!sec) return null
  const ms = sec * 1000
  const diffMinutes = Math.round((ms - nowMs) / 60_000)
  if (Math.abs(diffMinutes) < 1) return 'vừa xong'
  if (Math.abs(diffMinutes) < 60) return `${Math.abs(diffMinutes)} ph trước`
  const diffHours = Math.round(diffMinutes / 60)
  if (Math.abs(diffHours) < 24) return `${Math.abs(diffHours)} giờ trước`
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ms)
}

/** O tieu de dat TUONG MINH vao luoi 2 hang (nhom o hang 1, cot con o hang 2, cot don chiem ca 2 hang). */
function Head({
  col,
  span = 1,
  row,
  icon: Icon,
  start,
  group,
  divider,
  stack,
  children,
}: {
  col: number
  span?: number
  row: 1 | 2 | 'both'
  icon?: typeof Thermometer
  start?: boolean
  group?: boolean
  /** Vien doc nhe o canh trai o nay -- danh dau ranh gioi giua cac cum cot chinh (CPU/GPU/RAM...). */
  divider?: boolean
  /** Xep doc (tieu de tren, tag loc duoi) -- cho cot hep chiem ca 2 hang header (vd "Ten may"),
      tag nam ngang se tran sang cot ben canh. */
  stack?: boolean
  children: ReactNode
}) {
  return (
    <div
      role="columnheader"
      className={`hm-hc${start ? ' hm-hc--start' : ''}${group ? ' hm-hc--group' : ''}${divider ? ' hm-hc--divider' : ''}${stack ? ' hm-hc--stack' : ''}`}
      style={{
        gridColumn: span > 1 ? `${col} / span ${span}` : col,
        gridRow: row === 'both' ? '1 / span 2' : row,
      }}
    >
      {Icon ? <Icon size={14} weight="bold" aria-hidden="true" /> : null}
      {children}
    </div>
  )
}

function Body({
  children,
  start,
  divider,
}: {
  children: ReactNode
  start?: boolean
  /** Vien doc nhe o canh trai o nay -- danh dau ranh gioi giua cac cum cot chinh (CPU/GPU/RAM...). */
  divider?: boolean
}) {
  return (
    <div role="cell" className={`hm-cw${start ? ' hm-cw--start' : ''}${divider ? ' hm-cw--divider' : ''}`}>
      {children}
    </div>
  )
}

/** "Dang tai" / "X truoc" khi loi -- giong format cua PollingStatus dung chung (component.tsx rieng,
    khong export ham nay nen copy local cho gon). */
function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1_000))
  if (totalSec < 60) return `${totalSec} giây`
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) return `${totalMin} phút`
  return `${Math.floor(totalMin / 60)} giờ`
}

/** Cum "Lam moi" cho trang nay: trang CHI polling thuan (khong co WS day su kien rieng). Truoc day
    vach tien trinh dua vao dataUpdatedAt cua 2 query (runtimeQuery/hardwareQuery) -- nhung 2 query
    nay refetchInterval RIENG, moi cai tinh 30s ke tu lan FETCH XONG cua chinh no (khong phai tu mot
    moc chung), nen lech pha nhau dan theo jitter mang -> vach reset/chop vao nhung thoi diem khac
    nhau, nhin nhu vo nguyen tac. Sua: component nay la DONG HO DUY NHAT -- tu dem gio va la noi GOI
    onRefresh moi intervalMs (xem usage: 2 query khong con tu dong refetchInterval nua), vach la tien
    trinh toi lan tu goi ke tiep CUA CHINH NO, het 5 vach thi chop + goi onRefresh + reset. Bam cum =
    lam moi thu cong, dong thoi doi lich cho chu ky ke tiep bat dau lai tu luc bam. Mat polling (dang
    goi lai REST) hoac loi -- hien spinner "Dang tai" / chu "X truoc" mau do, giong trang May tram luc
    mat WS (xem PollingStatus.tsx). */
function PollSteps({
  intervalMs,
  isFetching,
  isError,
  onRefresh,
  className = '',
}: {
  intervalMs: number
  isFetching: boolean
  isError: boolean
  onRefresh: () => void
  className?: string
}) {
  const [now, setNow] = useState(() => Date.now())
  const [justPolled, setJustPolled] = useState(false)
  const anchorRef = useRef(Date.now())
  const errorSinceRef = useRef<number | null>(null)
  const cycleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Luon goi ban onRefresh moi nhat ma khong bat effect lich chay lai (tranh reset dong ho giua chung).
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (isError) errorSinceRef.current ??= Date.now()
    else errorSinceRef.current = null
  }, [isError])

  const poll = useCallback(() => {
    anchorRef.current = Date.now()
    setNow(anchorRef.current)
    setJustPolled(true)
    onRefreshRef.current()
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current)
    flashTimeoutRef.current = setTimeout(() => setJustPolled(false), POLL_STEP_FLASH_MS)
  }, [])

  const scheduleNext = useCallback(() => {
    cycleTimeoutRef.current = setTimeout(() => {
      poll()
      scheduleNext()
    }, intervalMs)
  }, [poll, intervalMs])

  useEffect(() => {
    scheduleNext()
    return () => {
      if (cycleTimeoutRef.current) clearTimeout(cycleTimeoutRef.current)
    }
  }, [scheduleNext])

  useEffect(
    () => () => {
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current)
    },
    [],
  )

  function handleManualRefresh() {
    if (cycleTimeoutRef.current) clearTimeout(cycleTimeoutRef.current)
    poll()
    scheduleNext()
  }

  const fraction = Math.min(1, Math.max(0, (now - anchorRef.current) / intervalMs))
  const filled = Math.min(POLL_STEP_COUNT, Math.floor(fraction * POLL_STEP_COUNT))
  // Dang goi lai REST thuc su (khong tinh luc dang loi, da co chu "X truoc" rieng) -> spinner.
  const showSpinner = isFetching && !isError

  let status: ReactNode
  let statusLabel: string
  if (isError) {
    const elapsed = formatElapsed(now - (errorSinceRef.current ?? now))
    status = <span className="hm-poll__error">{elapsed} trước</span>
    statusLabel = `lỗi ${elapsed} trước`
  } else if (showSpinner) {
    status = (
      <span className="hm-poll__loading">
        <span className="ds-spinner" aria-hidden="true" />
        Đang tải
      </span>
    )
    statusLabel = 'đang tải'
  } else {
    status = (
      <span className={`hm-poll__steps${justPolled ? ' hm-poll__steps--flash' : ''}`} aria-hidden="true">
        {Array.from({ length: POLL_STEP_COUNT }, (_, i) => (
          <span key={i} className={`hm-poll__step${i < filled ? ' is-filled' : ''}`} />
        ))}
      </span>
    )
    statusLabel = `đã qua ${filled}/${POLL_STEP_COUNT} vạch tới lần tự làm mới kế tiếp`
  }

  return (
    <button
      type="button"
      className={`hm-poll${isError ? ' hm-poll--error' : ''} ${className}`.trim()}
      onClick={handleManualRefresh}
      disabled={isFetching}
      title="Làm mới"
      aria-label={`Làm mới. Trạng thái: ${statusLabel}.`}
    >
      <span className="hm-poll__label">Làm mới</span>
      <span className="hm-poll__status">{status}</span>
    </button>
  )
}

// ---------- Cot "Dang su dung" (task hwm-app-activity) ----------
// Du lieu `hardware.apps` do hwm.exe gui moi ~213s (3,5 phut); Server giu ban cuoi trong RAM VO THOI HAN (hwm tat,
// hwm.exe loi, khach da roi may...) -> khong duoc hien app cu nhu the dang dung. Qua 2 chu ky (~7 phut) coi la
// qua han: o hien "—", khong co nut mo rong.
const APPS_STALE_MS = 7 * 60_000
const APP_IDLE_SHOW_SEC = 60
// Khong thao tac tu 16 phut tro len: doi sang bieu tuong dong ho dem nguoc + thoi gian (user chot 2026-12-15).
const APP_IDLE_LONG_SEC = 16 * 60
// `exe` / `title` la chuoi DO KHACH DIEU KHIEN (ten cua so): chi render bang text React, khong innerHTML.

type ActiveApps =
  | { state: 'none' }
  | { state: 'stale'; updatedAtSec: number | null }
  | { state: 'ok'; apps: WorkstationAppActivity }

function resolveActiveApps(hw: WorkstationHardware | null, offline: boolean, nowMs: number): ActiveApps {
  if (offline) return { state: 'none' }
  const apps = hw?.apps
  if (!hw || !apps || typeof apps !== 'object') return { state: 'none' }
  const updatedAtSec = hw.updatedAtSec
  if (!updatedAtSec || nowMs - updatedAtSec * 1000 > APPS_STALE_MS) return { state: 'stale', updatedAtSec }
  return { state: 'ok', apps }
}

/** "45 giây" / "3 phút 20 giây" / "1 giờ 5 phút". */
function formatSeconds(totalSec: number): string {
  const s = Number.isFinite(totalSec) ? Math.max(0, Math.round(totalSec)) : 0
  if (s < 60) return `${s} giây`
  const m = Math.floor(s / 60)
  const rest = s % 60
  if (m < 60) return rest ? `${m} phút ${rest} giây` : `${m} phút`
  const h = Math.floor(m / 60)
  const restMin = m % 60
  return restMin ? `${h} giờ ${restMin} phút` : `${h} giờ`
}

/** Viet tat: "4ph" / "1h 5ph" / "55s" -- du 1 phut thi bo giay le, chua du 1 phut moi tinh giay. */
function formatShort(totalSec: number): string {
  const s = Number.isFinite(totalSec) ? Math.max(0, Math.round(totalSec)) : 0
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}ph`
  const h = Math.floor(m / 60)
  const restMin = m % 60
  return restMin ? `${h}h ${restMin}ph` : `${h}h`
}

/** "Không thao tác N phút" (làm tròn xuống phút; chỉ gọi khi idleSec >= APP_IDLE_SHOW_SEC). */
function idleText(idleSec: number): string {
  return `Không thao tác ${formatSeconds(Math.floor(idleSec / 60) * 60)}`
}

/** Thoi gian khong thao tac ben canh cua so dang dung: bieu tuong dong ho dem nguoc + "N phut" (khong viet chu
    "Khong thao tac" -- y nghia nam o bieu tuong + tooltip/aria-label). Tu 16 phut tro len: nen canh bao de nhan ra
    may bo quen. Dung chung cho dong co cua so lan dong "man hinh cho". */
function IdleLabel({ idleSec }: { idleSec: number }) {
  const long = idleSec >= APP_IDLE_LONG_SEC
  const minutes = formatSeconds(Math.floor(idleSec / 60) * 60)
  return (
    <span
      className={`hm-app__idle${long ? ' hm-app__idle--long' : ''}`}
      title={idleText(idleSec)}
      aria-label={idleText(idleSec)}
    >
      <ClockCountdown size={13} weight="bold" aria-hidden="true" />
      {minutes}
    </span>
  )
}

// Du lieu tu may tram (qua Server) co the thieu truong / sai kieu (hwm moi hon, loi nen tang...). Chi render
// chuoi that; phan tu hong thi bo qua -- khong de 1 may lam sap ca trang (React se nem loi neu render object).
function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Mang phan tu co `exe` la chuoi; khong phai mang / phan tu hong -> bo. */
function validAppItems<T extends { exe: string }>(value: unknown): T[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is T => !!item && typeof item === 'object' && typeof (item as { exe?: unknown }).exe === 'string',
  )
}

// ---------- Thu pham ngon tai nguyen (task hwm-hot-procs) ----------
// `apps.hot` do hwm.exe gui khi CPU/GPU/RAM > 80%. DU LIEU KHONG TIN CAY: `trig` co the liet ke metric KHONG co khoa
// tuong ung (snapshot hong: diag.err khac rong), `hasWindow` / `windowTotalPct` co the vang (client cu), `exe` do may
// tram dieu khien -> chi render bang text React (khong innerHTML), moi truy cap deu kiem kieu truoc.
const HOT_METRICS: { id: WorkstationHotMetricId; label: string; icon: typeof Cpu }[] = [
  { id: 'cpu', label: 'CPU', icon: Cpu },
  { id: 'gpu', label: 'GPU', icon: GraphicsCard },
  { id: 'ram', label: 'RAM', icon: Memory },
]

interface HotMetricView {
  totalPct: number | null
  windowTotalPct: number | null
  diffuse: boolean
  top: WorkstationHotProcess[]
}

function finiteNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Metric `id` da kiem kieu; khoa vang / sai kieu -> null (bo qua em, KHONG suy tu `trig`). */
function hotMetricView(hot: WorkstationHotProcesses | null | undefined, id: WorkstationHotMetricId): HotMetricView | null {
  if (!hot || typeof hot !== 'object') return null
  const m = hot[id]
  if (!m || typeof m !== 'object') return null
  const top = (Array.isArray(m.top) ? m.top : [])
    .filter(
      (item): item is WorkstationHotProcess =>
        !!item &&
        typeof item === 'object' &&
        typeof item.exe === 'string' &&
        item.exe.trim() !== '' &&
        (finiteNum(item.value) ?? 0) > 0,
    )
    .slice(0, 3)
  return { totalPct: finiteNum(m.totalPct), windowTotalPct: finiteNum(m.windowTotalPct), diffuse: m.diffuse === true, top }
}

/** cpu/gpu: % ; ram: MB (>= 1024 doi sang GB). */
function hotValueText(id: WorkstationHotMetricId, value: number): string {
  if (id !== 'ram') return `${Math.round(value)}%`
  return value >= 1024 ? `${(value / 1024).toFixed(1)} GB` : `${Math.round(value)} MB`
}

/** "Luc quet: <exe> <v>" cho tooltip o tai (du lieu hot co the cu toi ~7 phut so voi loadPct dang hien -> KHONG viet
    "dang ngon"); null = khong co thu pham ro rang. */
function hotCulpritTip(hot: WorkstationHotProcesses | null | undefined, id: WorkstationHotMetricId): string | null {
  const first = hotMetricView(hot, id)?.top[0]
  if (!first) return null
  return `Lúc quét: ${first.exe} ${hotValueText(id, first.value)}${first.hasWindow === false ? ' (chạy nền)' : ''}`
}

/** `gpuStatus` -> ghi chu hien thay cho danh sach (khong phai loi neu may dang co nguoi dung). */
function hotGpuNote(status: string): { warn: boolean; message: string; code?: string } | null {
  if (status === 'skip:active') return { warn: false, message: 'Máy đang có người dùng — không quét GPU' }
  if (status === 'timeout' || status.startsWith('err')) return { warn: true, message: 'Không lấy được dữ liệu GPU', code: status }
  return null
}

/** Khoi "Dang ngon tai nguyen" o dong phu: moi metric 1 dong (nhan + tai tong | toi da 3 thu pham, hoac ly do khong co). */
function HotProcessesBlock({
  hot,
  sampledAtSec,
}: {
  hot: WorkstationHotProcesses | null | undefined
  sampledAtSec: number | null
}) {
  if (!hot || typeof hot !== 'object') return null
  const trig = Array.isArray(hot.trig) ? hot.trig : []
  const diagError = text(hot.diagError).trim()
  type HotRow = { meta: (typeof HOT_METRICS)[number]; view: HotMetricView | null; note: ReturnType<typeof hotGpuNote> }
  const rows = HOT_METRICS.flatMap((meta): HotRow[] => {
    const view = hotMetricView(hot, meta.id)
    if (view) return [{ meta, view, note: null }]
    // GPU khong co khoa ma co trong trig: giai thich ly do (dang co nguoi dung / timeout), khong hien nhu loi chung.
    const note = meta.id === 'gpu' && trig.includes('gpu') ? hotGpuNote(text(hot.gpuStatus)) : null
    return note ? [{ meta, view: null, note }] : []
  })
  if (rows.length === 0 && diagError === '') return null
  const sampledAt = sampledAtSec ? new Date(sampledAtSec * 1000) : null
  // Chi co diagError (khong co dong metric nao): tieu de TRUNG TINH, khong icon lua -- tranh hieu nham la co thu pham.
  const hasRows = rows.length > 0
  const headTitle = hasRows ? 'Đang ngốn tài nguyên' : 'Quét tiến trình'
  return (
    <section className="hm-hot" aria-label={headTitle}>
      <div className="hm-hot__head">
        {hasRows ? <Fire size={14} weight="bold" aria-hidden="true" /> : null}
        <strong>{headTitle}</strong>
        {sampledAt ? (
          <span className="hm-hot__time" title={sampledAt.toLocaleString('vi-VN')}>
            · lúc {sampledAt.toLocaleTimeString('vi-VN')}
          </span>
        ) : null}
      </div>
      {rows.length > 0 ? (
        <ul className="hm-hot__list">
          {rows.map(({ meta, view, note }) => {
            const Icon = meta.icon
            const tone = view ? loadTone(view.totalPct) : 'neutral'
            return (
              <li key={meta.id} className="hm-hot__metric">
                <span className="hm-hot__label">
                  <Icon size={14} weight="light" aria-hidden="true" />
                  {meta.label}
                  {view && view.totalPct !== null ? (
                    <strong className={`hm-hot__tot hm-hot__tot--${tone}`} title={`Tải lúc phát hiện: ${view.totalPct}%`}>
                      {view.totalPct}%
                    </strong>
                  ) : null}
                </span>
                {view && view.top.length > 0 ? (
                  <ul className="hm-hot__items">
                    {view.top.map((item, index) => {
                      const n = finiteNum(item.processCount)
                      const count = n !== null && n > 1 ? Math.floor(n) : 0
                      return (
                        <li key={`${index}-${item.exe}`} className="hm-hot__item">
                          <span className="hm-hot__exe" title={count ? `${exeTooltip(item.exe)}\n${count} tiến trình` : exeTooltip(item.exe)}>
                            {item.exe}
                          </span>
                          {count ? <span className="hm-apps-item__count">({count})</span> : null}
                          <strong className="hm-hot__val">{hotValueText(meta.id, item.value)}</strong>
                          {item.hasWindow === false ? (
                            <span className="hm-apps-item__tag" title="Không có cửa sổ — tiến trình chạy nền">
                              chạy nền
                            </span>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : view ? (
                  <span
                    className="hm-hot__none"
                    title="Tải được chia đều cho nhiều tiến trình, không có ứng dụng nào vượt trội để quy lỗi."
                  >
                    Không có ứng dụng nào nổi trội
                    {view.windowTotalPct !== null ? ` · Lúc quét: ${Math.round(view.windowTotalPct)}%` : ''}
                  </span>
                ) : note ? (
                  <span className={`hm-hot__none${note.warn ? ' hm-hot__none--warn' : ''}`} title={note.code}>
                    {note.warn ? <Warning size={13} weight="fill" aria-hidden="true" /> : null}
                    {note.message}
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {diagError !== '' ? (
        <span className="hm-apps-detail__warn">
          <Warning size={14} weight="fill" aria-hidden="true" />
          Máy trạm quét tiến trình chưa đầy đủ: {diagError}
        </span>
      ) : null}
    </section>
  )
}

function hasForeground(apps: WorkstationAppActivity): apps is WorkstationAppActivity & {
  foreground: NonNullable<WorkstationAppActivity['foreground']>
} {
  // foreground null (man hinh cho / cua so FNetClient) hoac object rong-ish (exe = '') -> khong co cua so dang dung.
  return !!apps.foreground && typeof apps.foreground.exe === 'string' && apps.foreground.exe.trim() !== ''
}

// Quy uoc hien thi (user chot 2026-12-14): TIEU DE CUA SO la du kien chinh xac nhat -> dong chinh (dam). Tieu de
// rong/thieu -> dong chinh la TEN EXE THO. Ten exe tho (du kien that) la dong phu nho/mo. "Exe nay la game gi" chi
// la SUY DOAN -> chi hien qua tooltip tren phan ten exe, kem nhan "Goi y theo ten tep", khong bao gio la dong chinh.
//
// Ngoai le (user chot 2026-12-16): exe trung ten voi ung dung he sinh thai san pham (Chinh sach ung dung -> Cho phep,
// addedBy = 1) la whitelist he thong -> KHONG hien ten exe (ca dong phu lan tooltip). Co tieu de -> chi hien tieu de;
// khong co tieu de -> khong con gi de hien (primary = '') -> noi goi phai bo dong / coi nhu khong co cua so.
function appLabels(
  exe: string,
  title: unknown,
  systemExes?: ReadonlySet<string>,
): { primary: string; secondary: string | null; primaryIsExe: boolean } {
  const t = text(title).trim()
  if (isSystemExe(exe, systemExes)) return { primary: t, secondary: null, primaryIsExe: false }
  return t ? { primary: t, secondary: exe, primaryIsExe: false } : { primary: exe, secondary: null, primaryIsExe: true }
}

/** Ten trong whitelist he thong (danh sach Cho phep, addedBy = 1), chu thuong. Ten co the luu co / khong co ".exe" ->
    them ca 2 dang. Loi tai / khong du quyen -> tap rong (hien nhu cu, khong chan trang). Cung queryKey voi trang
    Chinh sach ung dung nen react-query dung chung 1 lan tai. */
function useSystemExes(): ReadonlySet<string> {
  const query = useQuery({
    queryKey: ['apps', 'allow'],
    queryFn: () => appsApi.getList('allow'),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const entries = query.data
  return useMemo(() => {
    const set = new Set<string>()
    if (!Array.isArray(entries)) return set
    for (const entry of entries) {
      if (!entry || entry.addedBy !== 1 || typeof entry.name !== 'string') continue
      const name = entry.name.trim().toLowerCase()
      if (!name) continue
      set.add(name)
      set.add(name.endsWith('.exe') ? name.slice(0, -4) : `${name}.exe`)
    }
    return set
  }, [entries])
}

function isSystemExe(exe: unknown, systemExes?: ReadonlySet<string>): boolean {
  if (!systemExes || systemExes.size === 0 || typeof exe !== 'string') return false
  const key = exe.trim().toLowerCase()
  return key !== '' && systemExes.has(key)
}

/** Tooltip cho phan ten exe: exe tho (+ goi y theo ten tep neu exe co trong bang). */
function exeTooltip(exe: string): string {
  const hint = appNameHint(exe)
  return hint ? `${exe}\nGợi ý theo tên tệp (chỉ là suy đoán): ${hint}` : exe
}

/** 3 o cua 1 dong trong dong phu (luoi 3 cot: tieu de | cot trang thai/so lieu | exe): tieu de cua so (rong -> exe tho),
    cot 2 = `stats` (xu huong + gio foreground + gio toan man hinh), ten exe tho (nho, mo; trong khi tieu de rong de
    khong lap lai). Goi y ten app chi o tooltip. */
function AppRowIdentity({
  exe,
  title,
  processCount = 0,
  tags,
  stats,
}: {
  exe: string
  title: unknown
  processCount?: number
  /** Nhan trang thai (Thu nho, N cua so...) -- dat lien sau ten cua so (va "(3)"), khong bi cat. */
  tags?: ReactNode
  /** Cot thu 2 (giua ten cua so va ten exe). */
  stats?: ReactNode
}) {
  const systemExes = useSystemExes()
  const { primary, secondary, primaryIsExe } = appLabels(exe, title, systemExes)
  const hinted = appNameHint(secondary ?? (primaryIsExe ? primary : '')) !== null
  // So tien trinh di chung ten cua so, vd "GameMenu (3)" -- luon hien khi co du lieu (>= 1), ke ca "(1)"; ten bi cat
  // "..." thi so van con. Cac nhan trang thai (tags) dat SAU so nay.
  const count = Number.isFinite(processCount) && processCount >= 1 ? Math.floor(processCount) : 0
  const label = primaryIsExe ? exeTooltip(primary) : primary
  return (
    <>
      <span
        className={`hm-apps-item__title${primaryIsExe && hinted ? ' hm-hint' : ''}`}
        title={count ? `${label}\n${count} tiến trình` : label}
      >
        <span className="hm-apps-item__name">{primary}</span>
        {count ? <span className="hm-apps-item__count">({count})</span> : null}
        {tags}
      </span>
      <span className="hm-hist__meta">{stats}</span>
      <span
        className={`hm-apps-item__exe${secondary !== null && hinted ? ' hm-hint' : ''}`}
        title={secondary !== null ? exeTooltip(secondary) : undefined}
      >
        {secondary}
      </span>
    </>
  )
}

/** O "Dang su dung": dong 1 (dam) = tieu de cua so active (cat "..."; rong -> ten exe tho) + nhan "Toan man hinh";
    dong 2 (nho, mo) = ten exe tho + chu "Khong thao tac N phut". Nut mo rong o ben phai.
    Khong co du lieu / qua han / may tat -> "—" (khong nut). */
function ActiveAppCell({
  hostName,
  activity,
  expanded,
  onToggle,
}: {
  hostName: string
  activity: ActiveApps
  expanded: boolean
  onToggle: () => void
}) {
  const systemExes = useSystemExes()
  if (activity.state === 'none') return <span className="hm-app__none">{NO_DATA}</span>
  if (activity.state === 'stale') {
    const when = activity.updatedAtSec ? new Date(activity.updatedAtSec * 1000).toLocaleString('vi-VN') : null
    return (
      <span className="hm-app__none" title={when ? `Dữ liệu cũ, cập nhật lúc ${when}` : 'Dữ liệu cũ'}>
        {NO_DATA}
      </span>
    )
  }
  const { apps } = activity
  const idle = Number.isFinite(apps.idleSec) && apps.idleSec >= APP_IDLE_SHOW_SEC ? apps.idleSec : null
  const fgLabels = hasForeground(apps) ? appLabels(apps.foreground.exe, apps.foreground.title, systemExes) : null
  // Whitelist he thong khong tieu de -> khong con gi de hien -> coi nhu khong co cua so dang dung.
  const labels = fgLabels && fgLabels.primary !== '' ? fgLabels : null
  const fullscreen = hasForeground(apps) && !!apps.foreground.fullscreen
  return (
    <span className="hm-app">
      <span className="hm-app__text">
        {labels ? (
          <>
            <span className="hm-app__line">
              <strong
                className={`hm-app__name${labels.primaryIsExe && appNameHint(labels.primary) ? ' hm-hint' : ''}`}
                title={labels.primaryIsExe ? exeTooltip(labels.primary) : labels.primary}
              >
                {labels.primary}
              </strong>
              {fullscreen ? (
                <span className="hm-app__fs" title="Toàn màn hình" aria-label="Toàn màn hình">
                  <FrameCorners size={13} weight="bold" aria-hidden="true" />
                </span>
              ) : null}
            </span>
            {labels.secondary !== null || idle !== null ? (
              <span className="hm-app__sub">
                {labels.secondary !== null ? (
                  <span
                    className={`hm-app__exe${appNameHint(labels.secondary) ? ' hm-hint' : ''}`}
                    title={exeTooltip(labels.secondary)}
                  >
                    {labels.secondary}
                  </span>
                ) : null}
                {idle !== null ? <IdleLabel idleSec={idle} /> : null}
              </span>
            ) : null}
          </>
        ) : (
          <span className="hm-app__line">
            <span className="hm-app__none" title="Đang ở màn hình chờ hoặc cửa sổ của phần mềm quản lý">
              {NO_DATA}
            </span>
            {idle !== null ? <IdleLabel idleSec={idle} /> : null}
          </span>
        )}
      </span>
      <button
        type="button"
        className="hm-apps-toggle"
        aria-expanded={expanded}
        aria-label={`Xem các ứng dụng đang chạy của ${hostName}`}
        title="Xem các ứng dụng đang chạy"
        onClick={onToggle}
      >
        <CaretDown size={14} weight="bold" className={`hm-apps-toggle__icon${expanded ? ' hm-apps-toggle__icon--open' : ''}`} aria-hidden="true" />
      </button>
    </span>
  )
}

// ---------- Thong ke app/game dang o foreground tren thanh tren cung ----------
// Moi may dem 1 lan theo `foreground.exe` (gop theo exe, khong theo tieu de vi tieu de doi theo cua so). Chi tinh may
// co du lieu CON HAN (cung luat resolveActiveApps) va co cua so that. Muc toi thieu: app phai co > 3 may moi hien
// (loc nhieu: vai may choi le khong phai "xu huong"). User doi tu > 5 sang > 3 (2026-12-23).
const TOP_APP_MIN_MACHINES = 4
const TOP_APP_BAR_COUNT = 3
// Danh sach exe KHONG dua vao thong ke (trinh duyet...). Mac dinh: Chrome, Coc Coc, Edge (user chot 2026-12-18); nguoi dung
// them/bot bang nut loc o thanh thong ke -> luu localStorage (rieng tung may xem web). Chu thuong, luon co duoi ".exe".
const TOP_APP_EXCLUDED_DEFAULT = ['chrome.exe', 'coccoc.exe', 'msedge.exe']
const TOP_APP_EXCLUDED_STORAGE_KEY = 'fnet.health-monitor.top-apps-excluded.v1'

/** Ten exe nhap tay / tu may tram -> dang chuan ("Chrome" -> "chrome.exe"); rong / ky tu la / qua dai -> null. */
function normalizeExeName(raw: string): string | null {
  const name = raw.trim().toLowerCase()
  if (!name || name.length > 100 || !/^[\p{L}\p{N}._ ()-]+$/u.test(name)) return null
  return name.endsWith('.exe') ? name : `${name}.exe`
}

function getInitialTopAppExcluded(): string[] {
  try {
    const stored = window.localStorage.getItem(TOP_APP_EXCLUDED_STORAGE_KEY)
    if (stored !== null) {
      const parsed: unknown = JSON.parse(stored)
      // Mang rong la HOP LE (nguoi dung da go het) -> khong ep ve mac dinh.
      if (Array.isArray(parsed)) {
        const names = parsed.flatMap((item) => (typeof item === 'string' ? [normalizeExeName(item)] : []))
        return [...new Set(names.filter((name): name is string => name !== null))]
      }
    }
  } catch {
    // JSON hong / localStorage bi chan -> mac dinh
  }
  return [...TOP_APP_EXCLUDED_DEFAULT]
}
interface TopApp {
  key: string
  exe: string
  /** Tieu de cua so chung cua da so may (>= 1/2); null = moi may mot tieu de (vd trinh duyet) -> hien ten exe tho. */
  title: string | null
  machines: number
}

function computeTopApps(
  rows: { machine: { status: number }; hw: WorkstationHardware | null }[],
  nowMs: number,
  systemExes: ReadonlySet<string>,
  excluded: ReadonlySet<string>,
): TopApp[] {
  const agg = new Map<string, { exe: string; machines: number; titles: Map<string, number> }>()
  for (const { machine, hw } of rows) {
    const activity = resolveActiveApps(hw, machine.status === WORKSTATION_STATUS.DISCONNECT, nowMs)
    if (activity.state !== 'ok' || !hasForeground(activity.apps)) continue
    const { exe, title } = activity.apps.foreground
    const key = exe.trim().toLowerCase()
    if (isSystemExe(exe, systemExes) || excluded.has(key.endsWith('.exe') ? key : `${key}.exe`)) continue
    let cur = agg.get(key)
    if (!cur) {
      cur = { exe: exe.trim(), machines: 0, titles: new Map() }
      agg.set(key, cur)
    }
    cur.machines += 1
    const t = text(title).trim()
    if (t) cur.titles.set(t, (cur.titles.get(t) ?? 0) + 1)
  }
  const result: TopApp[] = []
  for (const [key, cur] of agg) {
    if (cur.machines < TOP_APP_MIN_MACHINES) continue
    let bestTitle: string | null = null
    let bestCount = 0
    for (const [t, n] of cur.titles) {
      if (n > bestCount) {
        bestTitle = t
        bestCount = n
      }
    }
    result.push({
      key,
      exe: cur.exe,
      title: bestTitle !== null && bestCount * 2 >= cur.machines ? bestTitle : null,
      machines: cur.machines,
    })
  }
  return result.sort((a, b) => b.machines - a.machines || a.key.localeCompare(b.key))
}

/** Nhom "Top app" tren thanh thong ke: [trend-up] tag ten + so may (top 3) + nut ▾ (danh sach day du) + nut loc (exe bi loai). */
function TopAppsGroup({
  apps,
  excluded,
  onAddExcluded,
  onRemoveExcluded,
}: {
  apps: TopApp[]
  excluded: string[]
  /** Tra ve thong bao loi (hien duoi o nhap) hoac null neu them duoc. */
  onAddExcluded: (raw: string) => string | null
  onRemoveExcluded: (name: string) => void
}) {
  const listRef = useRef<HTMLDetailsElement>(null)
  const filterRef = useRef<HTMLDetailsElement>(null)
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState<string | null>(null)
  useEffect(() => {
    // Bam ra ngoai / Esc dong menu dang mo (mo menu nay thi bam vao nut menu kia cung la "ben ngoai" -> tu dong).
    const menus = [listRef, filterRef]
    const onPointerDown = (event: PointerEvent) => {
      for (const ref of menus) {
        const menu = ref.current
        if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      for (const ref of menus) if (ref.current?.open) ref.current.open = false
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])
  const nameOf = (app: TopApp) => app.title ?? app.exe
  const tipOf = (app: TopApp) => `${nameOf(app)}\n${exeTooltip(app.exe)}\n${app.machines} máy đang dùng`
  const submitDraft = () => {
    const error = onAddExcluded(draft)
    setDraftError(error)
    if (error === null) setDraft('')
  }
  return (
    <div className="hm-alerts__group hm-topapps">
      <span className="hm-topapps__label" title="Ứng dụng / game đang dùng nhiều nhất (foreground)" role="img" aria-label="Ứng dụng đang dùng nhiều nhất">
        <TrendUp size={20} weight="bold" aria-hidden="true" />
      </span>
      <ol className="hm-topapps__list">
        {apps.slice(0, TOP_APP_BAR_COUNT).map((app, index) => (
          <li key={app.key} className="hm-topapps__item" title={`Hạng ${index + 1}\n${tipOf(app)}`}>
            <span className="hm-topapps__name">{nameOf(app)}</span>
            <strong className="hm-topapps__count">{app.machines}</strong>
          </li>
        ))}
      </ol>
      {apps.length > 0 ? (
        <details className="hm-topapps__more" ref={listRef}>
          <summary aria-label="Xem danh sách đầy đủ" title="Xem danh sách đầy đủ">
            <CaretDown size={14} weight="bold" aria-hidden="true" />
          </summary>
          <div className="hm-topapps__menu hm-topapps__menu--rank">
            <ol>
              {apps.map((app, index) => (
                <li key={app.key} title={tipOf(app)}>
                  <span className="hm-topapps__rank">#{index + 1}</span>
                  <span className="hm-topapps__name">
                    {nameOf(app)}
                    {app.title !== null ? <small>{app.exe}</small> : null}
                  </span>
                  <strong className="hm-topapps__count">{app.machines}</strong>
                </li>
              ))}
            </ol>
          </div>
        </details>
      ) : null}
      <details className="hm-topapps__more" ref={filterRef}>
        <summary aria-label="Loại trừ ứng dụng khỏi thống kê" title="Loại trừ ứng dụng khỏi thống kê">
          <Funnel size={14} weight="bold" aria-hidden="true" />
        </summary>
        <div className="hm-topapps__menu hm-topapps__menu--filter">
          <form
            className="hm-topapps__add"
            onSubmit={(event) => {
              event.preventDefault()
              submitDraft()
            }}
          >
            <input
              className="ds-input"
              type="text"
              value={draft}
              maxLength={100}
              placeholder="Tên exe cần loại, vd: firefox.exe"
              aria-label="Tên exe cần loại khỏi thống kê"
              onChange={(event) => {
                setDraft(event.target.value)
                setDraftError(null)
              }}
            />
            <button type="submit" className="hm-topapps__icon-btn" title="Thêm vào danh sách loại trừ" aria-label="Thêm vào danh sách loại trừ">
              <PlusCircle size={20} weight="bold" aria-hidden="true" />
            </button>
          </form>
          {draftError ? <span className="hm-topapps__error" role="alert">{draftError}</span> : null}
          {excluded.length === 0 ? (
            <span className="hm-topapps__empty">Chưa loại trừ ứng dụng nào.</span>
          ) : (
            <ul className="hm-topapps__excluded">
              {excluded.map((name) => (
                <li key={name}>
                  <span className="hm-topapps__name" title={name}>{name}</span>
                  <button
                    type="button"
                    className="hm-topapps__icon-btn hm-topapps__icon-btn--remove"
                    title="Bỏ khỏi danh sách loại trừ (app này sẽ được thống kê lại)"
                    aria-label={`Bỏ ${name} khỏi danh sách loại trừ`}
                    onClick={() => onRemoveExcluded(name)}
                  >
                    <MinusCircle size={20} weight="bold" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </div>
  )
}
type ListItem = NonNullable<WorkstationAppActivity['list']>[number]
type HistoryItem = NonNullable<NonNullable<WorkstationAppActivity['history']>['top']>[number]

interface AppRow {
  key: string
  exe: string
  title: unknown
  processCount: number
  windowCount: number
  /** null = khong co so lieu "dung nhieu nhat" cho app nay. */
  seconds: number | null
  fullscreenSeconds: number
}

/** Gop danh sach app dang chay (theo exe) voi "dung nhieu nhat" (theo (exe, tieu de)) THANH 1 DONG / app: cung exe thi
    cong giay; app co o lich su ma khong con trong danh sach (da dong / la app dang dung) -> dong rieng, tieu de = cua so
    dung nhieu nhat cua no. exe rong (PID da tai dung) -> gop theo tieu de. */
function mergeAppRows(list: ListItem[], history: HistoryItem[]): AppRow[] {
  const keyOf = (exe: string, title: unknown) => (exe.trim() ? exe.trim().toLowerCase() : `\0${text(title)}`)
  const agg = new Map<string, { exe: string; title: unknown; best: number; seconds: number; fullscreenSeconds: number }>()
  for (const h of history) {
    const k = keyOf(h.exe, h.title)
    const sec = Number.isFinite(h.seconds) ? Math.max(0, h.seconds) : 0
    const fs = Number.isFinite(h.fullscreenSeconds) ? Math.max(0, h.fullscreenSeconds) : 0
    const cur = agg.get(k)
    if (!cur) agg.set(k, { exe: h.exe, title: h.title, best: sec, seconds: sec, fullscreenSeconds: fs })
    else {
      cur.seconds += sec
      cur.fullscreenSeconds += fs
      if (sec > cur.best) {
        cur.best = sec
        cur.title = h.title
      }
    }
  }
  const rows: AppRow[] = list.map((item, index) => {
    const k = keyOf(item.exe, item.title)
    const h = agg.get(k)
    agg.delete(k) // da gop -> khong tao lai dong rieng
    return {
      key: `l-${index}-${item.exe}`,
      exe: item.exe,
      title: item.title,
      processCount: item.processCount,
      windowCount: item.windowCount,
      seconds: h ? h.seconds : null,
      fullscreenSeconds: h ? h.fullscreenSeconds : 0,
    }
  })
  let n = 0
  for (const h of agg.values()) {
    rows.push({
      key: `h-${n++}-${h.exe}`,
      exe: h.exe,
      title: h.title,
      processCount: 0,
      windowCount: 0,
      seconds: h.seconds,
      fullscreenSeconds: h.fullscreenSeconds,
    })
  }
  return rows
}

/** Dong phu duoi dong may: app con lai + "Dung nhieu nhat N phut qua". Tai LUOI ban day du cua DUNG may nay
    (/workstations/hardware?hostName=) -- chi khi dong duoc mo (component chi mount luc mo). `updatedAtSec` nam
    trong queryKey: /hardware/all co du lieu moi -> tu tai lai, khong poll rieng. Giu du lieu cu luc doi key
    (keepPreviousData) de dong phu khong nhay "Dang tai". */
function AppsDetailRow({ hostName, updatedAtSec }: { hostName: string; updatedAtSec: number | null }) {
  const systemExes = useSystemExes()
  const query = useQuery({
    queryKey: ['workstation-hardware', hostName, updatedAtSec],
    queryFn: () => getWorkstationHardware(hostName),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
  const apps = query.data?.hardware?.apps ?? null

  let body: ReactNode
  if (!query.data) {
    body = query.isError ? (
      <span className="hm-apps-detail__warn">
        <Warning size={14} weight="fill" aria-hidden="true" />
        Chưa tải được danh sách ứng dụng của máy này.
      </span>
    ) : (
      <span className="hm-detail__empty">Đang tải…</span>
    )
  } else if (!apps) {
    body = <span className="hm-detail__empty">Chưa có dữ liệu ứng dụng.</span>
  } else {
    const fgExe = hasForeground(apps) ? apps.foreground.exe.trim().toLowerCase() : null
    const others = validAppItems<NonNullable<WorkstationAppActivity['list']>[number]>(apps.list).filter(
      (item) => fgExe === null || item.exe.trim().toLowerCase() !== fgExe,
    )
    const historyTop = validAppItems<HistoryItem>(apps.history?.top)
    // windowSec = 0 / top rong (hwm gui lich su rong) = khong co du lieu -> khong dong nao co so giay.
    const history = apps.history && apps.history.windowSec > 0 && historyTop.length > 0 ? apps.history : null
    const historyLabel = history ? `Dùng nhiều nhất ${Math.max(1, Math.round(history.windowSec / 60))} phút qua` : ''
    // Whitelist he thong khong co tieu de -> khong con gi de hien (khong lo ten exe) -> bo dong.
    const rows = mergeAppRows(others, history ? historyTop : []).filter(
      (row) => !isSystemExe(row.exe, systemExes) || text(row.title).trim() !== '',
    )
    body = (
      <>
        <HotProcessesBlock hot={apps.hot} sampledAtSec={query.data?.hardware?.updatedAtSec ?? updatedAtSec} />
        <section className="hm-apps-section">
          {rows.length === 0 ? (
            <span className="hm-detail__empty">Không có ứng dụng nào khác</span>
          ) : (
            <ul className="hm-apps-list">
              {rows.map((row) => (
                <li key={row.key} className="hm-apps-item">
                  <AppRowIdentity
                    exe={row.exe}
                    title={row.title}
                    processCount={row.processCount}
                    tags={
                      <>
                        {row.windowCount > 1 ? <span className="hm-apps-item__tag">{row.windowCount} cửa sổ</span> : null}
                      </>
                    }
                    // Cot 2 (truoc ten exe): xu huong (dung nhieu nhat N phut qua) + gio o foreground + gio toan man hinh.
                    stats={
                      row.seconds !== null ? (
                        <>
                          <span className="hm-hist__mark" title={historyLabel} aria-label={historyLabel}>
                            <TrendUp size={13} weight="bold" aria-hidden="true" />
                          </span>
                          <span
                            className="hm-hist__stat"
                            title={`Ở phía trước (foreground): ${formatSeconds(row.seconds)}`}
                            aria-label={`Ở phía trước: ${formatSeconds(row.seconds)}`}
                          >
                            <SelectionForeground size={13} weight="bold" aria-hidden="true" />
                            {formatShort(row.seconds)}
                          </span>
                          {row.fullscreenSeconds > 0 ? (
                            <span
                              className="hm-hist__stat"
                              title={`Toàn màn hình: ${formatSeconds(row.fullscreenSeconds)}`}
                              aria-label={`Toàn màn hình: ${formatSeconds(row.fullscreenSeconds)}`}
                            >
                              <FrameCorners size={13} weight="bold" aria-hidden="true" />
                              {formatShort(row.fullscreenSeconds)}
                            </span>
                          ) : null}
                        </>
                      ) : null
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
        {text(apps.diagError) ? (
          <span className="hm-apps-detail__warn">
            <Warning size={14} weight="fill" aria-hidden="true" />
            Máy trạm quét ứng dụng chưa đầy đủ: {text(apps.diagError)}
          </span>
        ) : null}
        {/* Loi tai lai nhung con du lieu cu (keepPreviousData) -> van hien, kem 1 dong bao nho. */}
        {query.isError ? (
          <span className="hm-apps-detail__warn">
            <Warning size={14} weight="fill" aria-hidden="true" />
            Chưa làm mới được, đang hiện dữ liệu lần trước.
          </span>
        ) : null}
      </>
    )
  }

  return (
    <div className="hm-detail hm-apps-detail" role="region" aria-label={`Ứng dụng của ${hostName}`}>
      {body}
    </div>
  )
}

/** O than bang cua 1 cot so lieu theo id (DATA_COLS). */
function renderDataCell(id: string, hw: WorkstationHardware | null, hot?: WorkstationHotProcesses | null): ReactNode {
  switch (id) {
    case 'cpu.temp':
      return <TempCell value={hw?.cpu.tempC} />
    case 'cpu.load':
      return <LoadCell value={hw?.cpu.loadPct} culprit={hotCulpritTip(hot, 'cpu')} />
    case 'cpu.power':
      return <Cell text={num(hw?.cpu.powerW, ' W')} value={hw?.cpu.powerW ?? null} />
    case 'gpu.temp':
      return <TempCell value={hw?.gpu.tempC} />
    case 'gpu.load':
      return <LoadCell value={hw?.gpu.loadPct} culprit={hotCulpritTip(hot, 'gpu')} />
    case 'gpu.fan':
      return <FanCell pct={hw?.gpu.fanPct} rpm={hw?.gpu.fanRpm} />
    case 'gpu.power':
      return <Cell text={num(hw?.gpu.powerW, ' W')} value={hw?.gpu.powerW ?? null} />
    case 'ram.load':
      return <LoadCell value={hw?.ram.loadPct} culprit={hotCulpritTip(hot, 'ram')} />
    case 'ram.usage':
      return <Cell text={ramUsage(hw?.ram)} value={hw?.ram.usedGB ?? null} />
    case 'disk.temp':
      return <TempCell value={hw?.storage.tempC} />
    case 'disk.load':
      return <LoadCell value={hw?.storage.loadPct} />
    case 'net.up':
      return <Cell text={dataVolume(hw?.network.uploadGB)} value={hw?.network.uploadGB ?? null} />
    case 'net.down':
      return <Cell text={dataVolume(hw?.network.downloadGB)} value={hw?.network.downloadGB ?? null} />
    default:
      return null
  }
}
// Cac ten/model phan cung CHUA co cot rieng trong luoi (chi hien tri so nhu nhiet/tai/cong suat o cot) --
// bam nut mo rong o cot "Ten may" moi thay. (fanRpm da hien o dong nho duoi o Quat, nhung van giu o dong GPU nay.)
// Them dong Windows (ban quyen) o cuoi -- nguon rieng (machine.winLicense, khong phu thuoc hwm gui phan cung).
function hardwareDetailItems(hw: WorkstationHardware | null, machine: WorkstationRuntime) {
  const lic = getWinLicenseView(machine)
  const winItem = lic
    ? [
        {
          id: 'windows',
          icon: WindowsLogo,
          label: 'Windows',
          value: joinParts([lic.label, lic.channel, lic.pkey ? `Key ...${lic.pkey}` : null, lic.graceText]),
          tone: lic.tone,
        },
      ]
    : []
  if (!hw) return winItem.length > 0 ? winItem : null
  return [
    {
      id: 'cpu',
      icon: Cpu,
      label: 'CPU',
      value: joinParts([
        hw.cpu.name,
        hw.cpu.cores !== null && hw.cpu.threads !== null ? `${hw.cpu.cores} nhân / ${hw.cpu.threads} luồng` : null,
      ]),
    },
    {
      id: 'gpu',
      icon: GraphicsCard,
      label: 'GPU',
      value: joinParts([hw.gpu.name, num(hw.gpu.memoryMB, ' MB VRAM'), num(hw.gpu.fanRpm, ' RPM quạt')]),
    },
    { id: 'ram', icon: Memory, label: 'RAM', value: hw.ram.name ?? NO_DATA },
    { id: 'storage', icon: HardDrive, label: 'Ổ cứng', value: hw.storage.name ?? NO_DATA },
    { id: 'network', icon: Network, label: 'Mạng', value: hw.network.name ?? NO_DATA },
    { id: 'motherboard', icon: Circuitry, label: 'Bo mạch', value: hw.motherboard ?? NO_DATA },
    ...winItem,
  ]
}

export function HealthMonitorPage() {
  const [search, setSearch] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [expandedHosts, setExpandedHosts] = useState<Set<string>>(new Set())
  const toggleExpand = (hostName: string) =>
    setExpandedHosts((current) => {
      const next = new Set(current)
      if (next.has(hostName)) next.delete(hostName)
      else next.add(hostName)
      return next
    })
  // Dong phu "ung dung dang chay" (nut ▾ o cot "Dang su dung"): state RIENG, doc lap voi expandedHosts (chi tiet
  // phan cung o cot Ten may) -- mo cai nay khong mo cai kia.
  const [expandedAppHosts, setExpandedAppHosts] = useState<Set<string>>(new Set())
  const toggleAppExpand = (hostName: string) =>
    setExpandedAppHosts((current) => {
      const next = new Set(current)
      if (next.has(hostName)) next.delete(hostName)
      else next.add(hostName)
      return next
    })

  // An/hien cot tuy chon (nut "Cot hien thi"). Luu localStorage; cot bat buoc luon hien.
  const [visibleOptional, setVisibleOptional] = useState(getInitialVisibleOptional)
  const visibleCols = useMemo(
    () => DATA_COLS.filter((col) => !col.optional || visibleOptional.has(col.id)),
    [visibleOptional],
  )
  useEffect(() => {
    try {
      window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify([...visibleOptional]))
      // Ghi kem danh sach cot da biet (= moi cot tuy chon hien co) -> lan sau cot nao moi them thi nhan ra.
      window.localStorage.setItem(COLUMN_KNOWN_STORAGE_KEY, JSON.stringify([...OPTIONAL_COL_IDS]))
      window.localStorage.setItem(DEFAULT_HIDDEN_APPLIED_KEY, '1')
    } catch {
      // localStorage bi chan -> bo qua, chi mat ghi nho
    }
  }, [visibleOptional])
  const toggleColumn = (id: string) =>
    setVisibleOptional((current) => {
      if (!OPTIONAL_COL_IDS.has(id)) return current
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  // Exe bi loai khoi thong ke "Top app" (nut loc o thanh thong ke). Luu localStorage.
  const [topAppExcluded, setTopAppExcluded] = useState<string[]>(getInitialTopAppExcluded)
  useEffect(() => {
    try {
      window.localStorage.setItem(TOP_APP_EXCLUDED_STORAGE_KEY, JSON.stringify(topAppExcluded))
    } catch {
      // localStorage bi chan -> bo qua, chi mat ghi nho
    }
  }, [topAppExcluded])
  const addTopAppExcluded = (raw: string): string | null => {
    const name = normalizeExeName(raw)
    if (name === null) return raw.trim() ? 'Tên exe không hợp lệ.' : 'Nhập tên exe cần loại.'
    if (topAppExcluded.includes(name)) return `${name} đã có trong danh sách.`
    setTopAppExcluded((current) => [...current, name])
    return null
  }
  const removeTopAppExcluded = (name: string) => setTopAppExcluded((current) => current.filter((item) => item !== name))
  const columnsMenuRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const menu = columnsMenuRef.current
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && columnsMenuRef.current?.open) columnsMenuRef.current.open = false
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  // Cung queryKey/queryFn voi trang May tram -> dung chung cache danh sach may. KHONG tu
  // refetchInterval o day: cum PollSteps la dong ho duy nhat, tu goi lai ca 2 query moi POLL_MS
  // (xem PollSteps) de vach tien trinh khop dung voi lan goi that, khong lech pha giua 2 query.
  const runtimeQuery = useQuery({
    queryKey: ['workstations'],
    queryFn: getWorkstationsRuntime,
  })
  // Loi goi API phan cung (vd mang/gateway) khong bao ra man hinh: o phan cung don gian hien "—".
  const hardwareQuery = useQuery({
    queryKey: ['workstations-hardware-all'],
    queryFn: getWorkstationsHardwareAll,
  })

  // Nhan "x phut truoc" o cot Cap nhat phai tu tru thoi gian ke ca khi data khong doi (hardwareQuery
  // tra ve cung tham chieu do structural sharing) -> tu dem gio moi 15s de ep render lai nhan.
  const [, forceTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => forceTick((tick) => tick + 1), 15_000)
    return () => clearInterval(id)
  }, [])

  const [activeAlert, setActiveAlert] = useState<string | null>(null)

  // Gio SERVER uoc tinh = gio trinh duyet + do lech do duoc o lan tai runtime gan nhat (serverTimeMs la
  // gio Server luc tra ve, dataUpdatedAt la gio trinh duyet luc nhan). updatedAtSec cua phan cung la gio
  // Server -> so voi gio Server, khong bi lech khi may xem web chay sai gio. Render lai moi 15s (forceTick).
  const runtimeSnapshot = Array.isArray(runtimeQuery.data) ? null : runtimeQuery.data
  const serverOffsetMs = runtimeSnapshot?.serverTimeMs ? runtimeSnapshot.serverTimeMs - runtimeQuery.dataUpdatedAt : 0
  const nowServerMs = Date.now() + serverOffsetMs

  // Ghep danh sach may (runtime) voi phan cung theo hostName.
  const allRows = useMemo(() => {
    const snapshot = Array.isArray(runtimeQuery.data) ? null : runtimeQuery.data
    const machines = snapshot?.items ?? []
    const hardwareByHost = new Map<string, WorkstationHardware>()
    for (const item of hardwareQuery.data?.items ?? []) {
      hardwareByHost.set(item.hostName.toLowerCase(), item.hardware)
    }
    return machines
      .map((machine) => ({
        machine,
        hw: hardwareByHost.get(machine.hostName.toLowerCase()) ?? null,
      }))
      .sort((a, b) =>
        a.machine.hostName.localeCompare(b.machine.hostName, 'vi', { numeric: true, sensitivity: 'base' }),
      )
  }, [runtimeQuery.data, hardwareQuery.data])

  // So may o tung muc canh bao -- dem tren TOAN BO may (khong theo o tim kiem) de so khong nhay khi go chu.
  const alertCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { hw } of allRows) {
      if (!hw) continue
      for (const device of ALERT_DEVICES) {
        for (const metric of device.metrics) {
          const tone = metric.toneOf(hw)
          if (tone === 'danger' || tone === 'warning') {
            const key = alertKey(device, metric, tone)
            counts.set(key, (counts.get(key) ?? 0) + 1)
          }
        }
      }
    }
    return counts
  }, [allRows])

  // Bo loc dang bat ma khong con may nao (du lieu vua doi) -> coi nhu tat, tranh bang rong khong co nut de bo.
  const effectiveAlert = activeAlert && (alertCounts.get(activeAlert) ?? 0) > 0 ? activeAlert : null
  const hasAlerts = alertCounts.size > 0

  // Bo loc dang bat -> tag co nut x hien tren header cot tuong ung (CPU / GPU) de biet dang loc + go loc.
  let activeFilter: { device: AlertDevice; metric: AlertMetric; tone: AlertTone } | null = null
  if (effectiveAlert) {
    for (const device of ALERT_DEVICES) {
      for (const metric of device.metrics) {
        for (const tone of ALERT_TONES) {
          if (alertKey(device, metric, tone) === effectiveAlert) activeFilter = { device, metric, tone }
        }
      }
    }
  }
  const filterTag = (deviceId: string) =>
    activeFilter && activeFilter.device.id === deviceId ? (
      <span
        className={`hm-filter-tag hm-filter-tag--${activeFilter.tone}`}
        title={`Đang lọc: ${activeFilter.device.label} ${activeFilter.metric.label} ${activeFilter.metric.levels[activeFilter.tone]}`}
      >
        <span className={`hm-dot hm-dot--${activeFilter.tone}`} aria-hidden="true" />
        <span className="hm-filter-tag__label">{activeFilter.metric.tagLabel[activeFilter.tone]}</span>
        <button
          type="button"
          className="hm-filter-tag__clear"
          aria-label={`Bỏ lọc ${activeFilter.device.label} ${activeFilter.metric.label}`}
          onClick={() => setActiveAlert(null)}
        >
          <X size={12} weight="bold" aria-hidden="true" />
        </button>
      </span>
    ) : null

  const rows = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return allRows.filter(({ machine, hw }) => {
      if (
        keyword &&
        !machine.hostName.toLowerCase().includes(keyword) &&
        !(machine.ip ?? '').toLowerCase().includes(keyword)
      ) {
        return false
      }
      if (!effectiveAlert) return true
      if (!hw) return false
      return ALERT_DEVICES.some((device) =>
        device.metrics.some((metric) =>
          ALERT_TONES.some((tone) => alertKey(device, metric, tone) === effectiveAlert && metric.toneOf(hw) === tone),
        ),
      )
    })
  }, [allRows, search, effectiveAlert])
  // Cot ten may rong theo dong dai nhat (xem measureNameColumn). Do lai khi danh sach dong doi (them/bot
  // may, loc, ten/canh bao doi). Do rong do duoc KHONG phu thuoc do rong cot hien tai (scrollWidth = noi
  // dung tu nhien, o thoi gian co min-width co dinh) nen khong lap vo han.
  const tableRef = useRef<HTMLDivElement>(null)
  const [nameColPx, setNameColPx] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!tableRef.current) return
    const width = measureNameColumn(tableRef.current)
    if (width > 0) setNameColPx(width)
  }, [rows])

  const showActiveCol = visibleCols.some((col) => col.id === 'use.active')

  const totalMachines = allRows.length

  // Dem tren TOAN BO may (khong theo o tim kiem), nhu alertCounts.
  const systemExes = useSystemExes()
  const excludedSet = useMemo(() => new Set(topAppExcluded), [topAppExcluded])
  const topApps = computeTopApps(allRows, nowServerMs, systemExes, excludedSet)
  // Co app du nguong nhung bi bo loc loai het -> van hien nhom (chi con nut loc) de nguoi dung go bo loc duoc.
  const hiddenByFilter =
    topApps.length === 0 && excludedSet.size > 0 && computeTopApps(allRows, nowServerMs, systemExes, new Set()).length > 0

  const withDataCount = rows.filter((row) => row.hw !== null).length

  return (
    <section className="ws-workspace ws-workspace--fill">
      <PageHeader
        eyebrow="Vận hành"
        title="Theo dõi hoạt động"
        actions={
          <div className="ws-page-actions">
            <PollSteps
              className="ws-page-actions__push-right"
              isError={runtimeQuery.isError || hardwareQuery.isError}
              isFetching={runtimeQuery.isFetching || hardwareQuery.isFetching}
              intervalMs={POLL_MS}
              onRefresh={() => {
                void runtimeQuery.refetch()
                void hardwareQuery.refetch()
              }}
            />
          </div>
        }
      />

      {/* Chi hien khi co it nhat 1 may warning/danger; nut nao 0 may thi khong hien. */}
      {hasAlerts || topApps.length > 0 || hiddenByFilter ? (
        <div className="hm-alerts" aria-label="Thống kê cảnh báo phần cứng và ứng dụng đang dùng">
          {ALERT_DEVICES.map((device) => {
            const DeviceIcon = device.icon
            const buttons = device.metrics.flatMap((metric) =>
              ALERT_TONES.map((tone) => ({ metric, tone, key: alertKey(device, metric, tone) })).filter(
                (item) => (alertCounts.get(item.key) ?? 0) > 0,
              ),
            )
            if (buttons.length === 0) return null
            return (
              <div key={device.id} className="hm-alerts__group">
                <span className="hm-alerts__device">
                  <DeviceIcon size={22} weight="fill" aria-hidden="true" />
                  <span className="hm-alerts__device-label">{device.label}</span>
                </span>
                {buttons.map(({ metric, tone, key }) => {
                  const MetricIcon = metric.icon
                  const count = alertCounts.get(key) ?? 0
                  const active = effectiveAlert === key
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`hm-alerts__btn hm-alerts__btn--${tone}${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      title={`${device.label} ${metric.label} ${metric.levels[tone]}: ${count} máy`}
                      onClick={() => setActiveAlert(active ? null : key)}
                    >
                      <MetricIcon size={18} weight="bold" aria-hidden="true" />
                      <strong>{count}</strong>
                    </button>
                  )
                })}
              </div>
            )
          })}
          {topApps.length > 0 || hiddenByFilter ? (
            <TopAppsGroup
              apps={topApps}
              excluded={topAppExcluded}
              onAddExcluded={addTopAppExcluded}
              onRemoveExcluded={removeTopAppExcluded}
            />
          ) : null}
        </div>
      ) : null}

      <div className="ws-toolbar">
        <div className="ds-field ws-search">
          <span className="ds-field__label ds-visually-hidden">Tìm nhanh</span>
          <div className="ds-input-group ds-input-group--search">
            <div className="ds-search-input">
              <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
              <input
                ref={searchInputRef}
                className="ds-input"
                type="search"
                list={HM_PC_LIST_ID}
                value={search}
                placeholder="Tên máy hoặc IP"
                onChange={(event) => setSearch(event.target.value)}
              />
              <SearchListButton inputRef={searchInputRef} label="Chọn tên máy" />
              {search ? (
                <button
                  type="button"
                  className="ds-search-input__clear"
                  aria-label="Xóa từ khóa tìm kiếm"
                  title="Xóa bộ lọc"
                  onClick={() => setSearch('')}
                >
                  <XCircle size={17} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
          <datalist id={HM_PC_LIST_ID}>
            {allRows.map(({ machine }) => (
              <option key={machine.hostName} value={machine.hostName} />
            ))}
          </datalist>
        </div>
        <div className="ws-toolbar__end">
          <div className="ws-toolbar__count" aria-live="polite">
            <span className="hm-count-stat" title={`${withDataCount} máy có dữ liệu phần cứng`}>
              <Circuitry size={16} weight="bold" aria-hidden="true" />
              {withDataCount}
              <span className="ds-visually-hidden"> máy có dữ liệu phần cứng</span>
            </span>
            <span className="hm-count-sep" aria-hidden="true">·</span>
            <span className="hm-count-stat" title={`Tổng ${totalMachines} máy`}>
              <Desktop size={16} weight="bold" aria-hidden="true" />
              {totalMachines}
              <span className="ds-visually-hidden"> máy tổng</span>
            </span>
          </div>
          <details className="ws-columns hm-columns-menu" ref={columnsMenuRef}>
            <summary aria-label="Chọn cột hiển thị" title="Chọn cột hiển thị">
              <TextColumns size={16} weight="bold" aria-hidden="true" />
              Tùy chọn
              <CaretDown size={12} weight="bold" aria-hidden="true" />
            </summary>
            <div className="ws-columns__menu">
              <strong>Hiển thị cột</strong>
              {MENU_GROUPS.map((groupId) => {
                const GroupIcon = GROUPS[groupId].icon
                return (
                  <Fragment key={groupId}>
                    <span className="hm-columns-menu__group">
                      <GroupIcon size={14} weight="bold" aria-hidden="true" />
                      {GROUPS[groupId].label}
                    </span>
                    {DATA_COLS.filter((col) => col.group === groupId).map((col) => (
                      <label key={col.id} className={col.optional ? undefined : 'is-required'}>
                        <input
                          type="checkbox"
                          checked={!col.optional || visibleOptional.has(col.id)}
                          disabled={!col.optional}
                          onChange={() => toggleColumn(col.id)}
                        />
                        <span>{col.label}</span>
                        {col.optional ? null : <small>Bắt buộc</small>}
                      </label>
                    ))}
                  </Fragment>
                )
              })}
            </div>
          </details>
        </div>
      </div>

      <div className="ws-content hm-content">
        <div
          ref={tableRef}
          className="hm-table"
          role="table"
          aria-rowcount={rows.length + 2}
          style={gridStyleFor(nameColPx, visibleCols)}
        >
          {/* Header LUON hien du cot, bat ke trang thai tai du lieu. */}
          <div className="hm-head ws-table__header" role="rowgroup">
            <Head col={1} row="both" stack>
              <span>Tên máy</span>
              {filterTag('hwm')}
            </Head>
            {/* Hang 1: tieu de nhom (CPU/GPU/...) tran qua cac cot dang hien cua nhom. Hang 2: tung cot. */}
            {visibleCols.map((col, i) =>
              i === 0 || visibleCols[i - 1].group !== col.group ? (
                <Head
                  key={`g-${col.group}`}
                  col={i + 2}
                  span={visibleCols.filter((c) => c.group === col.group).length}
                  row={1}
                  icon={GROUPS[col.group].icon}
                  group
                  divider
                >
                  {GROUPS[col.group].label}
                  {filterTag(col.group)}
                </Head>
              ) : null,
            )}

            {visibleCols.map((col, i) => (
              <Head
                key={col.id}
                col={i + 2}
                row={2}
                icon={col.icon}
                divider={i === 0 || visibleCols[i - 1].group !== col.group}
              >
                {col.label}
              </Head>
            ))}          </div>

          {runtimeQuery.isLoading ? (
            <div className="ws-table__empty">
              <StateView title="Đang tải danh sách máy" />
            </div>
          ) : runtimeQuery.isError ? (
            <div className="ws-table__empty">
              <StateView
                title="Chưa tải được danh sách máy"
                description="Vui lòng thử lại."
                action={<Button onClick={() => void runtimeQuery.refetch()}>Thử lại</Button>}
              />
            </div>
          ) : rows.length === 0 ? (
            <div className="ws-table__empty">
              {search || effectiveAlert ? (
                <StateView
                  title="Không có máy phù hợp"
                  description="Hãy đổi bộ lọc hoặc từ khóa tìm kiếm."
                  action={<Button onClick={() => { setSearch(''); setActiveAlert(null) }}>Xóa bộ lọc</Button>}
                />
              ) : (
                <StateView title="Chưa có máy trạm nào" />
              )}
            </div>
          ) : (
            <div className="hm-body">
              {rows.map(({ machine, hw }) => {
                const offline = machine.status === WORKSTATION_STATUS.DISCONNECT
                const errTone = hwErrorTone(hw)
                const errTitle = hardwareErrorsTitle(hw?.errors)
                const isExpanded = expandedHosts.has(machine.hostName)
                const detailItems = isExpanded ? hardwareDetailItems(hw, machine) : null
                const activeApps = showActiveCol ? resolveActiveApps(hw, offline, nowServerMs) : null
                const isAppsExpanded = activeApps?.state === 'ok' && expandedAppHosts.has(machine.hostName)
                // Thu pham ngon tai nguyen (tooltip o tai): cung luat "du lieu cu > ~7 phut thi an" voi cot app, doc lap voi viec cot app co dang hien khong.
                const hotProcs = resolveActiveApps(hw, offline, nowServerMs).state === 'ok' ? (hw?.apps?.hot ?? null) : null
                return (
                <Fragment key={machine.hostName}>
                <div className="hm-row" role="row">
                  <Body start>
                    <button
                      type="button"
                      className="hm-expand-btn"
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? `Thu gọn thông tin phần cứng ${machine.hostName}` : `Xem tên/model phần cứng ${machine.hostName}`}
                      onClick={() => toggleExpand(machine.hostName)}
                    >
                      <CaretRight size={12} weight="bold" className={`hm-expand-icon${isExpanded ? ' hm-expand-icon--open' : ''}`} aria-hidden="true" />
                    </button>
                    <DataFreshDot hw={hw} offline={offline} nowMs={nowServerMs} />
                    {/* Ten may (+ canh bao loi doc du lieu) o dong tren, phien ban FNet chu nho mo o duoi. */}
                    <span className="hm-name-block">
                      <span className="hm-name-line">
                        <strong
                          className={`hm-name${offline ? ' hm-name--offline' : ''}`}
                          title={offline ? 'Máy đã tắt / mất kết nối' : undefined}
                        >
                          {machine.hostName}
                        </strong>
                        {errTitle ? (
                          <span
                            className={`hm-hwerr hm-hwerr--${errTone}`}
                            title={`Máy trạm gửi thiếu dữ liệu:\n${errTitle}`}
                            aria-label={`Máy trạm gửi thiếu dữ liệu: ${errTitle}`}
                          >
                            <Warning size={14} weight="fill" aria-hidden="true" />
                          </span>
                        ) : null}
                        {/* Thoi diem nhan du lieu phan cung gan nhat -- ngay sau ten may (gop cot "Cap nhat" cu). */}
                        {offline ? (
                          <span className="hm-updated hm-updated--offline">Đã tắt</span>
                        ) : (
                          <span
                            className="hm-updated"
                            title={hw?.updatedAtSec ? new Date(hw.updatedAtSec * 1000).toLocaleString('vi-VN') : undefined}
                          >
                            {formatUpdated(hw?.updatedAtSec, nowServerMs) ?? NO_DATA}
                          </span>
                        )}
                      </span>
                      {/* Dong duoi: phien ban FNet (trai) + ban quyen Windows (phai, thang hang voi thoi gian o tren). */}
                      {machine.version || machine.winLicense ? (
                        <span className="hm-sub-line">
                          {machine.version ? (
                            <span className="hm-version" title="Phiên bản FNet trên máy trạm">
                              {machine.version}
                            </span>
                          ) : null}
                          <WinLicenseMark machine={machine} />
                        </span>
                      ) : null}
                    </span>
                  </Body>
                  {visibleCols.map((col, i) => (
                    <Body key={col.id} start={col.id === 'use.active'} divider={i === 0 || visibleCols[i - 1].group !== col.group}>
                      {col.id === 'use.active' && activeApps ? (
                        <ActiveAppCell
                          hostName={machine.hostName}
                          activity={activeApps}
                          expanded={isAppsExpanded}
                          onToggle={() => toggleAppExpand(machine.hostName)}
                        />
                      ) : (
                        renderDataCell(col.id, hw, hotProcs)
                      )}
                    </Body>
                  ))}                </div>
                {isExpanded ? (
                  <div className="hm-detail">
                    {detailItems === null ? (
                      <span className="hm-detail__empty">Chưa có dữ liệu phần cứng.</span>
                    ) : (
                      detailItems.map((item) => {
                        const Icon = item.icon
                        return (
                          <span key={item.id} className="hm-detail__item">
                            <span className="hm-detail__label"><Icon size={16} weight="light" aria-hidden="true" /> {item.label}</span>
                            <span className={`hm-detail__value${'tone' in item && item.tone ? ` hm-detail__value--${item.tone}` : ''}`}>{item.value}</span>
                          </span>
                        )
                      })
                    )}
                  </div>
                ) : null}
                {/* Dong phu ung dung: SAU dong chi tiet phan cung neu ca hai cung mo. */}
                {isAppsExpanded ? <AppsDetailRow hostName={machine.hostName} updatedAtSec={hw?.updatedAtSec ?? null} /> : null}
                </Fragment>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
