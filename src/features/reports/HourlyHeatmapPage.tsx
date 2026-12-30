import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { CaretLeft, CaretRight, FilePdf, FileXls, GearSix } from '@phosphor-icons/react'
import { fetchHourlyHeatmap, getReportShifts, REPORT_SHIFTS_QUERY_KEY } from '../../api/hourlyHeatmap'
import { getFnetShell } from '../../shell/fnetShell'
import { useAuthStore } from '../../store/auth'
import { pushToast } from '../../store/toast'
import { Button, DatePicker, IconButton, InlineAlert, MonthPicker, PageHeader, RefreshButton } from '../../design-system/components'
import { localTodayValue, reportQueryStaleTime } from './reportTimeRange'
import { reportViewCodes, type ReportPageDef } from './reportCatalog'
import { ExportSavedPopup, type SavedExportEntry } from './ExportSavedPopup'
import { ShiftSettingsDialog } from './ShiftSettingsDialog'
import { buildHeatmapExportDoc } from './hourlyHeatmapExport'
import { formatExportDateTime, splitExportPathParts } from './reportExportModel'
import { downloadReportXlsx } from './xlsxBuilder'
import { exportReportPdf } from './reportPrintPdf'
import {
  DEFAULT_SHIFTS,
  METRICS,
  METRIC_LABEL,
  aggregate,
  aggregateByHour,
  buildScale,
  cellState,
  colorLevel,
  dayOfMonth,
  formatDayMonth,
  formatHours,
  formatMoneyCompact,
  formatMoneyFull,
  formatPercent,
  heatColors,
  heatGradient,
  hasAnyData,
  hourOrder,
  hourRangeLabel,
  isWeekend,
  formatWeekLabel,
  maxWeekStart,
  moneyDetail,
  monthRange,
  occupancyDetail,
  scaleValues,
  shiftIndexOfHour,
  shiftMonth,
  shiftRangeLabel,
  shiftWeek,
  weekRange,
  weekRowLabel,
  weekdayLong,
  weekdayShort,
  type Aggregate,
  type HeatmapRaw,
  type Metric,
  type ShiftConfig,
} from './hourlyHeatmapModel'
import './hourlyHeatmap.css'
import './reportPrint.css'

const MONTH_DEBOUNCE_MS = 300
const MIN_MONTH = '2015-01'
const MIN_DAY = '2015-01-01'

type ViewMode = 'month' | 'week'
const MODE_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: 'month', label: 'Tháng' },
  { value: 'week', label: 'Tuần' },
]
const SHORT_SHIFT_HOURS = 3 // ca <= 3 giờ: nhãn ngang thay vì nhãn dọc

type Rect = { left: number; top: number; right: number; bottom: number }
type Tip = { d: number; h: number; rect: Rect; pinned: boolean; src: 'hover' | 'focus' | 'click' }
type TipEvent =
  | { kind: 'hover' | 'focus' | 'click'; d: number; h: number; rect: Rect }
  | { kind: 'leave' | 'dismiss' | 'unpin' }
  /** Cuộn/đổi cỡ làm ô dịch chỗ: cập nhật toạ độ của tooltip hiện tại (giữ ghim/nguồn). */
  | { kind: 'reposition'; d: number; h: number; rect: Rect }

function reduceTip(prev: Tip | null, e: TipEvent): Tip | null {
  switch (e.kind) {
    case 'unpin':
      return prev?.pinned ? null : prev
    case 'reposition':
      return prev && prev.d === e.d && prev.h === e.h ? { ...prev, rect: e.rect } : prev
    case 'hover':
    case 'focus':
      if (prev?.pinned) return prev
      if (prev && prev.d === e.d && prev.h === e.h) return prev
      return { d: e.d, h: e.h, rect: e.rect, pinned: false, src: e.kind }
    case 'leave':
      return prev?.pinned ? prev : null
    case 'click':
      return prev?.pinned && prev.d === e.d && prev.h === e.h ? null : { d: e.d, h: e.h, rect: e.rect, pinned: true, src: 'click' }
    case 'dismiss':
      return null
  }
}

const toRect = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

// ===================== Trang =====================

/**
 * Trang "Bản đồ nhiệt theo giờ" — chế độ THÁNG. Trang tự điều khiển (không đi qua ReportPage generic).
 * Đổi tháng ⇒ gọi lại server (debounce); đổi loại số liệu/khung ca ⇒ chỉ tính lại ở client.
 * FE-B sẽ thêm: nút bánh răng "Thiết lập ca" (admin), xuất/in, công tắc Tháng | Tuần cạnh thanh điều khiển (state `mode` ở trang này).
 */
export function HourlyHeatmapPage({ def }: { def: ReportPageDef }) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  const canView = isAdmin || reportViewCodes(def).some((code) => rights.some((right) => right.code === code))

  const staffName = useAuthStore((state) => state.staffName)

  const todayYmd = localTodayValue()
  const todayYm = todayYmd.slice(0, 7)
  const todayWeekStart = maxWeekStart(todayYmd) // Thứ 2 của tuần chứa hôm nay: tuần muộn nhất xem được
  const minWeekStart = weekRange(MIN_DAY).from
  const [mode, setMode] = useState<ViewMode>('month')
  const [monthInput, setMonthInput] = useState(todayYm)
  const [month, setMonth] = useState(todayYm)
  // Tuần luôn lưu bằng Thứ 2 đầu tuần (YYYY-MM-DD).
  const [weekInput, setWeekInput] = useState(todayWeekStart)
  const [weekStart, setWeekStart] = useState(todayWeekStart)
  const [metric, setMetric] = useState<Metric>('all')
  const [tip, setTip] = useState<Tip | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState<'pdf' | 'xlsx' | null>(null)
  const [printedAt, setPrintedAt] = useState<Date | null>(null)
  const [savedExports, setSavedExports] = useState<SavedExportEntry[]>([])
  const nextSavedIdRef = useRef(1)
  const onTip = useCallback((e: TipEvent) => setTip((prev) => reduceTip(prev, e)), [])

  // Debounce ◀ ▶ bấm liên tục: ô hiển thị đổi ngay, request chỉ bắn sau khi dừng bấm.
  useEffect(() => {
    if (monthInput === month) return
    const id = window.setTimeout(() => setMonth(monthInput), MONTH_DEBOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [monthInput, month])
  useEffect(() => {
    if (weekInput === weekStart) return
    const id = window.setTimeout(() => setWeekStart(weekInput), MONTH_DEBOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [weekInput, weekStart])

  // Tháng: ngày 1 → cuối tháng. Tuần: Thứ 2 → Chủ nhật (7 ngày, có thể vắt qua 2 tháng/2 năm). Cùng type 44, cache theo khoảng ngày.
  const range = useMemo(() => (mode === 'month' ? monthRange(month) : weekRange(weekStart)), [mode, month, weekStart])
  const query = useQuery({
    queryKey: ['hourly-heatmap', range.from, range.to],
    queryFn: () => fetchHourlyHeatmap(range.from, range.to),
    enabled: canView,
    // Chuyển kỳ (tháng↔tháng, tuần↔tuần): giữ bảng cũ (làm mờ) tới khi dữ liệu mới về — không gỡ bảng, không mất vị trí cuộn.
    // Đổi chế độ tháng↔tuần: bố cục khác hẳn ⇒ KHÔNG giữ bảng của chế độ kia (hiện "Đang tải").
    placeholderData: (prev) => (prev && (prev.dates.length === 7) === (mode === 'week') ? prev : undefined),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    staleTime: reportQueryStaleTime(range.to, 44),
  })
  const shiftsQuery = useQuery({
    queryKey: REPORT_SHIFTS_QUERY_KEY,
    queryFn: getReportShifts,
    enabled: canView,
    // Kết quả `failed` (lỗi mạng/route chưa có) KHÔNG được cache như thành công: stale ngay ⇒ lần mở/Làm mới sau gọi lại.
    staleTime: (q) => (q.state.data?.failed ? 0 : 30 * 60 * 1000),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const cfg = useMemo<ShiftConfig>(
    () => (shiftsQuery.data ? { s: shiftsQuery.data.s, n: shiftsQuery.data.n } : DEFAULT_SHIFTS),
    [shiftsQuery.data],
  )

  const raw = query.data
  const now = useMemo(() => new Date(query.dataUpdatedAt || Date.now()), [query.dataUpdatedAt])
  const p95 = useMemo(() => (raw ? buildScale(scaleValues(raw, metric, now)) : 0), [raw, metric, now])

  // Đổi tháng/metric/dữ liệu: bỏ tooltip đang mở (toạ độ ô đã cũ).
  useEffect(() => {
    setTip(null)
  }, [month, weekStart, mode, metric, raw])

  const dataIsWeek = raw ? raw.dates.length === 7 : false
  const stale = monthInput !== month || weekInput !== weekStart || query.isPlaceholderData
  const shiftsPending = shiftsQuery.isPending // chưa có khung ca: không vẽ bằng ca mặc định rồi nhảy sang ca thật

  // Tài liệu xuất = ĐÚNG bảng đang vẽ (cùng raw/khung ca/loại số liệu). `printedAt` đặt lúc bấm PDF để nhãn "Xuất lúc" đúng.
  const exportDoc = useMemo(() => {
    if (!raw || shiftsPending) return null
    const at = printedAt ?? (query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : new Date())
    return buildHeatmapExportDoc({ raw, cfg, metric, mode: dataIsWeek ? 'week' : 'month', exportedBy: staffName ?? '', exportedAt: at })
  }, [raw, cfg, metric, dataIsWeek, shiftsPending, staffName, printedAt, query.dataUpdatedAt])
  const exportDisabledReason =
    stale || query.isFetching || shiftsPending
      ? 'Đang tải…'
      : query.isError
        ? 'Báo cáo đang lỗi'
        : !raw || !exportDoc || !hasAnyData(raw)
        ? 'Chưa có dữ liệu'
        : ''
  const exportDisabled = exportDisabledReason !== '' || exportBusy !== null
  const pdfLabel = exportDisabledReason ? `Xuất PDF (${exportDisabledReason})` : 'Xuất PDF'
  const excelLabel = exportDisabledReason ? `Xuất Excel (${exportDisabledReason})` : 'Xuất Excel'

  // Đường xuất qua shell desktop (getFnetShell → trả `path` ⇒ popup tệp vừa lưu) bám đúng ReportPage.
  const notifyExportSaved = (kind: 'pdf' | 'xlsx', path?: string) => {
    const shell = getFnetShell()
    if (path && shell?.openFile && shell?.showInFolder) {
      const entry: SavedExportEntry = { id: nextSavedIdRef.current++, kind, path, fileName: splitExportPathParts(path).fileName }
      setSavedExports((prev) => [entry, ...prev.filter((item) => item.path !== path)].slice(0, 3))
      return
    }
    pushToast(kind === 'pdf' ? 'Đã xuất file PDF thành công.' : 'Đã xuất file Excel (.xlsx).', 'success')
  }
  const handleOpenSavedFile = async (path: string) => {
    const shell = getFnetShell()
    if (!shell?.openFile) return
    const res = await shell.openFile(path)
    if (!res.ok) pushToast(res.error || 'Không mở được tệp đã lưu.', 'error')
  }
  const handleShowSavedInFolder = async (path: string) => {
    const shell = getFnetShell()
    if (!shell?.showInFolder) return
    const res = await shell.showInFolder(path)
    if (!res.ok) pushToast(res.error || 'Không mở được thư mục chứa tệp.', 'error')
  }
  const handleDismissSaved = useCallback((id: number) => setSavedExports((prev) => prev.filter((item) => item.id !== id)), [])
  const handleDismissAllSaved = useCallback(() => setSavedExports([]), [])

  const handleExportPdf = async () => {
    if (!exportDoc || exportDisabled) return
    const at = new Date()
    // flushSync: commit xong nhãn "Xuất lúc" + khối tiêu đề in TRƯỚC khi chụp PDF (bảng đã nằm sẵn trong DOM — in trực tiếp bảng heatmap).
    flushSync(() => {
      setPrintedAt(at)
      setExportBusy('pdf')
    })
    try {
      const outcome = await exportReportPdf({ ...exportDoc, exportedAtLabel: formatExportDateTime(at) })
      if (outcome.cancelled) return
      if (!outcome.ok) pushToast(outcome.error || 'Xuất PDF thất bại.', 'error')
      else if (outcome.via === 'shell') notifyExportSaved('pdf', outcome.path)
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Xuất PDF thất bại.', 'error')
    } finally {
      setPrintedAt(null)
      setExportBusy(null)
    }
  }

  const handleExportExcel = async () => {
    if (!exportDoc || exportDisabled) return
    setExportBusy('xlsx')
    try {
      const outcome = await downloadReportXlsx({ ...exportDoc, exportedAtLabel: formatExportDateTime(new Date()) })
      if (outcome.cancelled) return
      if (!outcome.ok) pushToast(outcome.error || 'Xuất Excel thất bại.', 'error')
      else if (outcome.via === 'shell') notifyExportSaved('xlsx', outcome.path)
      else pushToast('Đã xuất file Excel (.xlsx).', 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Xuất Excel thất bại.', 'error')
    } finally {
      setExportBusy(null)
    }
  }

  const header = (
    <div className="report-print-hide">
      <PageHeader eyebrow="Phân tích" title={def.title} description={def.description} />
    </div>
  )

  if (!canView) {
    return (
      <>
        {header}
        <section className="page-card">
          <InlineAlert tone="danger">
            Bạn không có quyền xem báo cáo này. Vui lòng liên hệ quản trị viên. (Nếu vừa được cấp quyền, hãy đăng
            nhập lại.)
          </InlineAlert>
        </section>
      </>
    )
  }

  const goMonth = (delta: number) => {
    const next = shiftMonth(monthInput, delta)
    if (next > todayYm || next < MIN_MONTH) return
    setMonthInput(next)
  }
  const onMonthPicked = (value: string) => {
    if (!/^\d{4}-\d{2}$/.test(value) || value > todayYm || value < MIN_MONTH) return
    setMonthInput(value)
  }

  const goWeek = (delta: number) => {
    const next = shiftWeek(weekInput, delta)
    if (next > todayWeekStart || next < minWeekStart) return
    setWeekInput(next)
  }
  // Chọn ngày bất kỳ ⇒ nhảy tới tuần chứa ngày đó (không quá hôm nay, không trước MIN_DAY).
  const onWeekDayPicked = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > todayYmd || value < MIN_DAY) return
    setWeekInput(weekRange(value).from)
  }

  // Tiêu đề lấy từ dữ liệu ĐANG VẼ (có thể là kỳ trước khi đang tải kỳ mới), không từ `month`/`weekStart`.
  const [yy, mm] = (raw?.from ?? month).split('-')
  const periodTitle = raw && dataIsWeek ? formatWeekLabel(raw.from, raw.to) : `Tháng ${mm}/${yy}`
  const shiftsFailed = shiftsQuery.data?.failed === true
  const refreshAll = () => {
    void query.refetch()
    void shiftsQuery.refetch()
  }
  const weekLabelNow = formatWeekLabel(weekInput, weekRange(weekInput).to)

  return (
    <>
      {header}
      <section className={`page-card hmap-card report-print-scope${mode === 'week' ? ' is-week' : ''}`}>
        {exportDoc && raw && hasAnyData(raw) ? (
          <div className="report-print-header" aria-hidden="true">
            <h1 className="report-print-header__title">{exportDoc.title}</h1>
            <p className="report-print-header__meta">
              <span>Khoảng thời gian: {exportDoc.dateRangeLabel}</span>
              {exportDoc.filterSummary.map((item) => (
                <span key={item.label}>
                  {item.label}: {item.value}
                </span>
              ))}
              <span>Xuất lúc: {exportDoc.exportedAtLabel}</span>
              {exportDoc.exportedBy ? <span>Người xuất: {exportDoc.exportedBy}</span> : null}
            </p>
          </div>
        ) : null}
        <div className="hmap-toolbar report-print-hide">
          <RadioSegment label="Chế độ xem" options={MODE_OPTIONS} value={mode} onChange={setMode} focusOnly />
          {mode === 'month' ? (
            <div className="hmap-month-nav" role="group" aria-label="Chọn tháng">
              <IconButton
                label="Tháng trước"
                icon={<CaretLeft size={18} weight="bold" />}
                variant="outline"
                disabled={monthInput <= MIN_MONTH}
                onClick={() => goMonth(-1)}
              />
              <MonthPicker
                className="hmap-month-input"
                aria-label="Tháng xem"
                value={monthInput}
                min={MIN_MONTH}
                max={todayYm}
                onChange={onMonthPicked}
              />
              <IconButton
                label="Tháng sau"
                icon={<CaretRight size={18} weight="bold" />}
                variant="outline"
                disabled={monthInput >= todayYm}
                onClick={() => goMonth(1)}
              />
            </div>
          ) : (
            <div className="hmap-month-nav" role="group" aria-label="Chọn tuần">
              <IconButton
                label="Tuần trước"
                icon={<CaretLeft size={18} weight="bold" />}
                variant="outline"
                disabled={weekInput <= minWeekStart}
                onClick={() => goWeek(-1)}
              />
              <span className="hmap-week-label" aria-live="polite">
                {weekLabelNow}
              </span>
              <IconButton
                label="Tuần sau"
                icon={<CaretRight size={18} weight="bold" />}
                variant="outline"
                disabled={weekInput >= todayWeekStart}
                onClick={() => goWeek(1)}
              />
              <DatePicker
                className="hmap-day-input"
                aria-label="Chọn ngày để nhảy tới tuần chứa ngày đó"
                value={weekInput}
                min={MIN_DAY}
                max={todayYmd}
                allowClear={false}
                presets={[]}
                onChange={onWeekDayPicked}
              />
            </div>
          )}
          {isAdmin ? (
            <IconButton
              label={shiftsFailed ? 'Thiết lập ca (chưa đọc được khung ca hiện tại — bấm Làm mới)' : 'Thiết lập ca'}
              icon={<GearSix size={20} weight="bold" />}
              variant="outline"
              // Khung ca GET lỗi ⇒ cfg chỉ là mặc định giả: không cho Lưu đè lên khung ca thật chưa đọc được.
              disabled={shiftsPending || shiftsFailed}
              onClick={() => setSettingsOpen(true)}
            />
          ) : null}
          <MetricTabs value={metric} onChange={setMetric} />
          <div className="hmap-toolbar__actions">
            <IconButton
              variant="secondary"
              className="report-export-btn--pdf"
              label={pdfLabel}
              disabled={exportDisabled}
              loading={exportBusy === 'pdf'}
              icon={<FilePdf size={20} weight="duotone" />}
              onClick={() => void handleExportPdf()}
            />
            <IconButton
              variant="secondary"
              className="report-export-btn--excel"
              label={excelLabel}
              disabled={exportDisabled}
              loading={exportBusy === 'xlsx'}
              icon={<FileXls size={20} weight="duotone" />}
              onClick={() => void handleExportExcel()}
            />
            <RefreshButton onClick={refreshAll} loading={query.isFetching || shiftsQuery.isFetching} />
          </div>
        </div>

        {shiftsQuery.data?.failed ? (
          <p className="status-text hmap-note report-print-hide">Đang dùng khung ca mặc định (không đọc được cấu hình khung ca từ máy chủ).</p>
        ) : null}

        {query.isError ? (
          <div className="hmap-state">
            <InlineAlert tone="danger">
              {(query.error as Error).message || 'Không tải được bản đồ nhiệt.'}
            </InlineAlert>
            <Button variant="secondary" onClick={refreshAll}>
              Thử lại
            </Button>
          </div>
        ) : !raw ? (
          query.fetchStatus === 'paused' ? (
            <p className="status-text">Đang chờ kết nối mạng để tải bản đồ nhiệt...</p>
          ) : query.isFetching || query.isPending ? (
            <p className="status-text">Đang tải bản đồ nhiệt...</p>
          ) : (
            <InlineAlert tone="info">Chưa có dữ liệu để hiển thị. Bấm "Làm mới" để tải lại.</InlineAlert>
          )
        ) : shiftsPending ? (
          <p className="status-text">Đang tải khung ca...</p>
        ) : !hasAnyData(raw) && !stale ? (
          <InlineAlert tone="info">
            {periodTitle} chưa có dữ liệu doanh thu hoặc máy online nào.
          </InlineAlert>
        ) : (
          <>
            <div className="hmap-summary" aria-busy={stale}>
              <strong>{periodTitle}</strong>
              <span>
                {METRIC_LABEL[metric]} · N = {raw.machineCount} máy
              </span>
            </div>
            {dataIsWeek ? (
              <HourlyHeatmapWeekTable raw={raw} cfg={cfg} metric={metric} now={now} p95={p95} selected={tip?.pinned ? tip : null} stale={stale} onTip={onTip} />
            ) : (
              <HourlyHeatmapMonthTable raw={raw} cfg={cfg} metric={metric} now={now} p95={p95} selected={tip?.pinned ? tip : null} stale={stale} onTip={onTip} />
            )}
            <HeatmapLegend metric={metric} p95={p95} />
            <HeatmapTooltip tip={tip} raw={raw} metric={metric} now={now} onTip={onTip} />
            <ul className="hmap-footnotes">
              <li>N = số máy hiện tại ({raw.machineCount}), dùng làm mẫu số cho % lấp đầy.</li>
              <li>Ca nối qua nửa đêm trong một {dataIsWeek ? 'hàng' : 'cột'} = (tối nay + sáng nay), không phải một đêm liền.</li>
              <li>Dịch vụ/Combo gồm cả chuyển dịch vụ; Tổng gồm cả khách vãng lai và trả nợ.</li>
              <li>Giờ tính theo giờ lập phiếu.</li>
              {dataIsWeek ? (
                <>
                  <li>Hàng "Tổng theo giờ" tô màu theo thang riêng của hàng đó; ô viền đậm là giờ cao nhất trong tuần ("giờ vàng").</li>
                  <li>Số liệu là dữ liệu thật của đúng tuần đang xem (không trung bình, không gộp nhiều tuần); giờ chưa tới được tính 0 trong các tổng.</li>
                </>
              ) : null}
            </ul>
          </>
        )}
      </section>
      <ShiftSettingsDialog open={settingsOpen && !shiftsFailed} current={cfg} onClose={() => setSettingsOpen(false)} />
      <ExportSavedPopup
        items={savedExports}
        onDismiss={handleDismissSaved}
        onDismissAll={handleDismissAllSaved}
        onOpenFile={(path) => void handleOpenSavedFile(path)}
        onShowInFolder={(path) => void handleShowSavedInFolder(path)}
      />
    </>
  )
}

// ===================== Chọn loại số liệu (radiogroup, phím mũi tên) =====================

const METRIC_OPTIONS: { value: Metric; label: string }[] = METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m] }))

function MetricTabs({ value, onChange }: { value: Metric; onChange: (m: Metric) => void }) {
  return <RadioSegment label="Loại số liệu" options={METRIC_OPTIONS} value={value} onChange={onChange} />
}

/** Nhóm nút chọn một (radiogroup, một tab-stop, phím mũi tên/Home/End) — dùng cho "Loại số liệu" và "Tháng | Tuần". */
function RadioSegment<T extends string>({
  label,
  options,
  value,
  onChange,
  focusOnly = false,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  /** Mũi tên chỉ dời focus; kích hoạt bằng Enter/Space (tránh bắn request mỗi lần bấm mũi tên). */
  focusOnly?: boolean
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const count = options.length
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + count - 1) % count
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    if (next < 0) return
    event.preventDefault()
    if (!focusOnly) onChange(options[next].value)
    refs.current[next]?.focus()
  }
  return (
    <div className="ds-segmented hmap-metric" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={`ds-segmented__item${o.value === value ? ' is-active' : ''}`}
          onClick={() => onChange(o.value)}
          onKeyDown={(event) => onKeyDown(event, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ===================== Bảng tháng =====================

type TableProps = {
  raw: HeatmapRaw
  cfg: ShiftConfig
  metric: Metric
  now: Date
  /** Phân vị 95 của các ô đang xem (thang màu). */
  p95: number
  /** Ô đang được ghim (bấm/chạm) — viền đậm. */
  selected: Tip | null
  /** Đang chờ dữ liệu tháng khác: bảng cũ làm mờ, khoá thao tác. */
  stale: boolean
  onTip: (e: TipEvent) => void
}

/**
 * "Đường ngắm" khi rê/focus một ô: làm sáng nhẹ tiêu đề hàng + cột tương ứng (ngày, thứ, giờ và ca của giờ đó).
 * Làm bằng DOM (class `is-hl`) chứ không qua state để rê chuột không phải render lại hàng trăm ô. Trả về danh sách phần tử đang sáng
 * (lần sau truyền lại để gỡ). `cell` = null ⇒ chỉ gỡ.
 */
function setCrosshair(table: HTMLElement, prev: HTMLElement[], cell: HTMLElement | null): HTMLElement[] {
  for (const el of prev) el.classList.remove('is-hl')
  if (!cell) return []
  const { d, h } = cell.dataset
  if (d === undefined || h === undefined) return []
  const out = Array.from(table.querySelectorAll<HTMLElement>(`th[data-hl-d="${d}"], th[data-hl-h="${h}"]`))
  const si = table.querySelector<HTMLElement>(`th[data-hl-h="${h}"]`)?.dataset.hlSi
  if (si !== undefined) out.push(...table.querySelectorAll<HTMLElement>(`th.hmap-shift[data-hl-si="${si}"], th.hmap-band[data-hl-si="${si}"]`))
  for (const el of out) el.classList.add('is-hl')
  return out
}

function cellFromEvent(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('td[data-d]') : null
}

/** Bảng "ngày × 24 giờ" của chế độ tháng. Nhận (raw, cfg, metric); mọi tính toán nặng nằm ở model (useMemo theo 3 đầu vào). */
export const HourlyHeatmapMonthTable = memo(function HourlyHeatmapMonthTable({ raw, cfg, metric, now, p95, selected, stale, onTip }: TableProps) {
  const order = useMemo(() => hourOrder(cfg), [cfg])
  const agg = useMemo(() => aggregate(raw, cfg, metric), [raw, cfg, metric])
  const shiftOf = useMemo(() => Array.from({ length: 24 }, (_, h) => shiftIndexOfHour(cfg, h)), [cfg])
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  // Làm sáng tiêu đề hàng/cột của ô đang rê/focus (xem setCrosshair).
  const hlRef = useRef<HTMLElement[]>([])
  const crosshair = (cell: HTMLElement | null) => {
    const table = bodyRef.current?.closest('table')
    if (table) hlRef.current = setCrosshair(table, hlRef.current, cell)
  }
  const money = metric !== 'occupancy'
  const dayCount = raw.dates.length

  const focusCell = (d: number, r: number) => {
    const dd = Math.min(dayCount - 1, Math.max(0, d))
    const rr = Math.min(23, Math.max(0, r))
    const el = bodyRef.current?.querySelector<HTMLElement>(`td[data-d="${dd}"][data-r="${rr}"]`)
    el?.focus()
  }

  // Roving tabindex làm bằng DOM (đúng 1 ô tabIndex=0): bấm mũi tên không phải render lại 744 ô.
  const tabStopRef = useRef<HTMLElement | null>(null)
  const moveTabStop = (cell: HTMLElement | null) => {
    if (!cell || tabStopRef.current === cell) return
    if (tabStopRef.current?.isConnected) tabStopRef.current.tabIndex = -1
    cell.tabIndex = 0
    tabStopRef.current = cell
  }
  // Dữ liệu/khung ca đổi: ô cũ có thể đã bị gỡ ⇒ đặt lại tab-stop về ô đầu tiên.
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    body.querySelectorAll<HTMLElement>('td[tabindex="0"]').forEach((el) => {
      el.tabIndex = -1
    })
    tabStopRef.current = null
    moveTabStop(body.querySelector<HTMLElement>('td[data-d="0"][data-r="0"]'))
  }, [raw, cfg])

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const cell = cellFromEvent(event.target)
    if (!cell) return
    const d = Number(cell.dataset.d)
    const r = Number(cell.dataset.r)
    // Đang ghim tooltip bằng Enter mà bấm mũi tên sang ô khác: bỏ ghim, tooltip đi theo ô mới (qua sự kiện focus).
    if (event.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) onTip({ kind: 'unpin' })
    switch (event.key) {
      case 'ArrowRight': focusCell(d + 1, r); break
      case 'ArrowLeft': focusCell(d - 1, r); break
      case 'ArrowDown': focusCell(d, r + 1); break
      case 'ArrowUp': focusCell(d, r - 1); break
      case 'Home': focusCell(0, r); break
      case 'End': focusCell(dayCount - 1, r); break
      case 'PageUp': focusCell(d, 0); break
      case 'PageDown': focusCell(d, 23); break
      case 'Enter':
      case ' ':
        onTip(cell.classList.contains('is-zero') ? { kind: 'dismiss' } : { kind: 'click', d, h: order[r], rect: toRect(cell) })
        break
      case 'Escape':
        onTip({ kind: 'dismiss' })
        return
      default:
        return
    }
    event.preventDefault()
  }

  const onPointer = (kind: 'hover' | 'focus' | 'click', target: EventTarget | null) => {
    const cell = cellFromEvent(target)
    if (!cell) return
    // Ô bằng 0 (để trống): không hiện tooltip; rê/focus từ ô khác sang thì đóng tooltip cũ.
    if (cell.classList.contains('is-zero')) {
      onTip({ kind: kind === 'click' ? 'dismiss' : 'leave' })
      return
    }
    onTip({ kind, d: Number(cell.dataset.d), h: order[Number(cell.dataset.r)], rect: toRect(cell) })
  }

  const valueText = (v: number) => (money ? formatMoneyCompact(v) : String(v))
  const valueFull = (v: number) => (money ? `${formatMoneyFull(v)} đồng` : `${v} máy`)
  const totalText = (v: number) => (money ? formatMoneyCompact(v) : String(v))

  const rows = order.map((h, r) => {
    const si = shiftOf[h]
    const first = r === 0 || shiftOf[order[r - 1]] !== si
    const len = agg.shiftLens[si]
    const short = len <= SHORT_SHIFT_HOURS
    return (
      <tr key={h} className={first ? 'hmap-shift-start' : undefined}>
        {first ? (
          <th scope="rowgroup" rowSpan={len} data-hl-si={si} className={`hmap-shift hmap-shift-${si % 5}${short ? ' is-short' : ''}`} title={`${cfg.n[si]} (${shiftRangeLabel(cfg, si)})`}>
            <span className="hmap-shift__text">
              {cfg.n[si]}
              <small>{shiftRangeLabel(cfg, si)}</small>
            </span>
          </th>
        ) : null}
        <th scope="row" className="hmap-hour" data-hl-h={h} data-hl-si={si}>
          {h}h
        </th>
        {raw.dates.map((date, d) => {
          const st = cellState(raw, metric, d, h, now)
          const isSel = selected !== null && selected.d === d && selected.h === h
          let className = 'hmap-cell'
          let style: { background: string } | undefined
          let text: string
          let label: string
          if (st.noData) {
            className += ' is-nodata'
            text = '—'
            label = 'chưa có dữ liệu'
          } else if (st.negative) {
            className += ' is-negative'
            text = valueText(st.value)
            label = `${valueFull(st.value)} (hoàn tiền, số âm)`
          } else {
            if (st.value > 0) {
              style = { background: heatColors(colorLevel(p95, st.value), metric).bg }
              className += ' is-filled'
            } else {
              className += ' is-zero' // bằng 0: nền trong suốt, theo theme sáng/tối
            }
            text = st.value > 0 ? valueText(st.value) : '' // bằng 0: để trống (aria-label vẫn đọc giá trị)
            label = valueFull(st.value)
          }
          if (isSel) className += ' is-selected'
          return (
            <td
              key={date}
              data-d={d}
              data-r={r}
              data-h={h}
              tabIndex={d === 0 && r === 0 ? 0 : -1}
              className={className}
              style={style}
              aria-label={`${weekdayLong(date)} ${formatDayMonth(date)}, ${hourRangeLabel(h)}: ${label}`}
            >
              {text}
            </td>
          )
        })}
      </tr>
    )
  })

  const sumCells = (pick: (day: Aggregate['days'][number]) => string, className = '') =>
    agg.days.map((day) => (
      <td key={day.date} className={`hmap-foot-cell ${className}`.trim()}>
        {pick(day)}
      </td>
    ))

  const footRows: ReactNode[] = []
  if (money) {
    footRows.push(
      <tr key="day-total" className="hmap-foot-start">
        <th scope="row" colSpan={2} className="hmap-foot-label">{`Tổng ${METRIC_LABEL[metric].toLowerCase()}`}</th>
        {agg.days.map((day) => (
          <td key={day.date} className="hmap-foot-cell is-strong" title={formatMoneyFull(day.total)}>
            {formatMoneyCompact(day.total)}
          </td>
        ))}
      </tr>,
    )
  } else {
    footRows.push(
      <tr key="day-total" className="hmap-foot-start">
        <th scope="row" colSpan={2} className="hmap-foot-label">Tổng số máy online</th>
        {sumCells((day) => String(day.total), 'is-strong')}
      </tr>,
      <tr key="day-pct">
        <th scope="row" colSpan={2} className="hmap-foot-label">% tỷ trọng lấp đầy/ngày</th>
        {sumCells((day) => formatPercent(day.dayPct), 'is-strong')}
      </tr>,
    )
  }
  for (let i = 0; i < cfg.s.length; i += 1) {
    const sub = money
      ? [
          { key: 'sum', label: 'Tổng', cell: (day: Aggregate['days'][number]) => totalText(day.shiftTotals[i]), title: (day: Aggregate['days'][number]) => formatMoneyFull(day.shiftTotals[i]), muted: false },
          { key: 'pct', label: '% ngày', cell: (day: Aggregate['days'][number]) => formatPercent(day.shiftPct[i]), title: undefined, muted: false },
        ]
      : [
          { key: 'sum', label: 'Tổng', cell: (day: Aggregate['days'][number]) => String(day.shiftTotals[i]), title: undefined, muted: false },
          { key: 'pct', label: '% tỷ trọng', cell: (day: Aggregate['days'][number]) => formatPercent(day.shiftPct[i]), title: undefined, muted: false },
          { key: 'in', label: '% trong ca', cell: (day: Aggregate['days'][number]) => formatPercent(day.shiftPctInShift[i]), title: undefined, muted: true },
        ]
    sub.forEach((row, j) => {
      footRows.push(
        <tr key={`s${i}-${row.key}`} className={j === 0 ? 'hmap-shift-start' : undefined}>
          {j === 0 ? (
            <th scope="rowgroup" rowSpan={sub.length} className={`hmap-shift hmap-shift-${i % 5} is-foot`} title={`${cfg.n[i]} (${shiftRangeLabel(cfg, i)})`}>
              <span className="hmap-shift__text">
                {cfg.n[i]}
                <small>{shiftRangeLabel(cfg, i)}</small>
              </span>
            </th>
          ) : null}
          <th scope="row" className={`hmap-hour hmap-sub${row.muted ? ' is-muted' : ''}`}>{row.label}</th>
          {agg.days.map((day) => (
            <td key={day.date} className={`hmap-foot-cell${row.muted ? ' is-muted' : ''}`} title={row.title?.(day)}>
              {row.cell(day)}
            </td>
          ))}
        </tr>,
      )
    })
  }
  footRows.push(
    <tr key="new-accounts" className="hmap-foot-start">
      <th scope="row" colSpan={2} className="hmap-foot-label">Tài khoản tạo mới</th>
      {sumCells((day) => String(day.newAccounts), 'is-strong')}
    </tr>,
  )

  return (
    <div className={`hmap-scroll${stale ? ' is-stale' : ''}`} aria-busy={stale}>
      <table
        className="hmap-table"
        aria-label={`Bản đồ nhiệt theo giờ: ${METRIC_LABEL[metric]}. Dùng phím mũi tên để di chuyển giữa các ô, Enter để xem chi tiết, Esc để đóng.`}
      >
        <thead>
          <tr>
            <th colSpan={2} rowSpan={2} scope="col" className="hmap-corner">Ca / Giờ</th>
            {raw.dates.map((date, d) => (
              <th key={date} scope="col" data-hl-d={d} className={`hmap-day${isWeekend(date) ? ' is-weekend' : ''}`}>
                {dayOfMonth(date)}
              </th>
            ))}
          </tr>
          <tr>
            {raw.dates.map((date, d) => (
              <th key={date} scope="col" data-hl-d={d} className={`hmap-wd${isWeekend(date) ? ' is-weekend' : ''}`}>
                {weekdayShort(date)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          ref={bodyRef}
          onMouseOver={(e) => {
            crosshair(cellFromEvent(e.target))
            onPointer('hover', e.target)
          }}
          onMouseLeave={() => {
            crosshair(null)
            onTip({ kind: 'leave' })
          }}
          onFocus={(e) => {
            moveTabStop(cellFromEvent(e.target))
            crosshair(cellFromEvent(e.target))
            onPointer('focus', e.target)
          }}
          onBlur={() => {
            crosshair(null)
            onTip({ kind: 'leave' })
          }}
          onClick={(e) => onPointer('click', e.target)}
          onKeyDown={onKeyDown}
        >
          {rows}
        </tbody>
        <tfoot>{footRows}</tfoot>
      </table>
    </div>
  )
})

// ===================== Bảng tuần (FE-B) =====================

/**
 * Bảng "7 ngày × 24 giờ" của chế độ tuần (bố cục POS "Doanh số theo giờ"): hàng = Thứ 2 → CN, cột = 24 giờ xếp như chế độ
 * tháng (bắt đầu từ giờ bắt đầu ca đầu), dải ca phía trên cột giờ; cột phải = tổng ngày (+ % lấp đầy) + tài khoản tạo mới;
 * hàng dưới = tổng theo từng giờ trong tuần ("giờ vàng"). Dùng chung tooltip/thang màu/model với bảng tháng.
 */
export const HourlyHeatmapWeekTable = memo(function HourlyHeatmapWeekTable({ raw, cfg, metric, now, p95, selected, stale, onTip }: TableProps) {
  const order = useMemo(() => hourOrder(cfg), [cfg])
  const agg = useMemo(() => aggregate(raw, cfg, metric), [raw, cfg, metric])
  const byHour = useMemo(() => aggregateByHour(raw, metric), [raw, metric])
  const shiftOf = useMemo(() => Array.from({ length: 24 }, (_, h) => shiftIndexOfHour(cfg, h)), [cfg])
  const hourScale = useMemo(() => buildScale(byHour.hours), [byHour])
  // Trong thứ tự hiển thị mỗi ca là một đoạn liền ⇒ dải ca = các đoạn liên tiếp cùng chỉ số ca.
  const bands = useMemo(() => {
    const out: { si: number; len: number }[] = []
    for (const h of order) {
      const si = shiftOf[h]
      const last = out[out.length - 1]
      if (last && last.si === si) last.len += 1
      else out.push({ si, len: 1 })
    }
    return out
  }, [order, shiftOf])
  const peakHour = useMemo(() => {
    // Hòa ⇒ lấy giờ đứng trước theo thứ tự hiển thị (hourOrder), không theo chỉ số giờ nhỏ nhất.
    let best = -1
    let bestV = 0
    for (const h of order) {
      if (byHour.hours[h] > bestV) {
        bestV = byHour.hours[h]
        best = h
      }
    }
    return best
  }, [byHour, order])
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  // Làm sáng tiêu đề hàng/cột của ô đang rê/focus (xem setCrosshair).
  const hlRef = useRef<HTMLElement[]>([])
  const crosshair = (cell: HTMLElement | null) => {
    const table = bodyRef.current?.closest('table')
    if (table) hlRef.current = setCrosshair(table, hlRef.current, cell)
  }
  const occupancy = metric === 'occupancy'
  const money = !occupancy
  const dayCount = raw.dates.length

  const focusCell = (d: number, r: number) => {
    const dd = Math.min(dayCount - 1, Math.max(0, d))
    const rr = Math.min(23, Math.max(0, r))
    bodyRef.current?.querySelector<HTMLElement>(`td[data-d="${dd}"][data-r="${rr}"]`)?.focus()
  }

  // Roving tabindex bằng DOM (một tab-stop), như bảng tháng.
  const tabStopRef = useRef<HTMLElement | null>(null)
  const moveTabStop = (cell: HTMLElement | null) => {
    if (!cell || tabStopRef.current === cell) return
    if (tabStopRef.current?.isConnected) tabStopRef.current.tabIndex = -1
    cell.tabIndex = 0
    tabStopRef.current = cell
  }
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    body.querySelectorAll<HTMLElement>('td[tabindex="0"]').forEach((el) => {
      el.tabIndex = -1
    })
    tabStopRef.current = null
    moveTabStop(body.querySelector<HTMLElement>('td[data-d="0"][data-r="0"]'))
  }, [raw, cfg])

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const cell = cellFromEvent(event.target)
    if (!cell) return
    const d = Number(cell.dataset.d)
    const r = Number(cell.dataset.r)
    if (event.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) onTip({ kind: 'unpin' })
    switch (event.key) {
      // Chế độ tuần: ngang = giờ, dọc = ngày (ngược với bảng tháng).
      case 'ArrowRight': focusCell(d, r + 1); break
      case 'ArrowLeft': focusCell(d, r - 1); break
      case 'ArrowDown': focusCell(d + 1, r); break
      case 'ArrowUp': focusCell(d - 1, r); break
      case 'Home': focusCell(d, 0); break
      case 'End': focusCell(d, 23); break
      case 'PageUp': focusCell(0, r); break
      case 'PageDown': focusCell(dayCount - 1, r); break
      case 'Enter':
      case ' ':
        onTip(cell.classList.contains('is-zero') ? { kind: 'dismiss' } : { kind: 'click', d, h: order[r], rect: toRect(cell) })
        break
      case 'Escape':
        onTip({ kind: 'dismiss' })
        return
      default:
        return
    }
    event.preventDefault()
  }

  const onPointer = (kind: 'hover' | 'focus' | 'click', target: EventTarget | null) => {
    const cell = cellFromEvent(target)
    if (!cell) return
    // Ô bằng 0 (để trống): không hiện tooltip; rê/focus từ ô khác sang thì đóng tooltip cũ.
    if (cell.classList.contains('is-zero')) {
      onTip({ kind: kind === 'click' ? 'dismiss' : 'leave' })
      return
    }
    onTip({ kind, d: Number(cell.dataset.d), h: order[Number(cell.dataset.r)], rect: toRect(cell) })
  }

  const valueText = (v: number) => (money ? formatMoneyCompact(v) : String(v))
  const valueFull = (v: number) => (money ? `${formatMoneyFull(v)} đồng` : `${v} máy`)
  const totalLabel = occupancy ? 'Tổng máy-giờ' : 'Tổng ngày'

  return (
    <div className={`hmap-scroll is-week${stale ? ' is-stale' : ''}`} aria-busy={stale}>
      <table
        className="hmap-table hmap-week"
        aria-label={`Bản đồ nhiệt theo giờ theo tuần: ${METRIC_LABEL[metric]}. Dùng phím mũi tên để di chuyển giữa các ô, Enter để xem chi tiết, Esc để đóng.`}
      >
        <thead>
          <tr>
            <th rowSpan={2} scope="col" className="hmap-corner hmap-wk-corner">Ngày</th>
            {bands.map((b, i) => (
              <th
                key={i}
                colSpan={b.len}
                scope="colgroup"
                data-hl-si={b.si}
                className={`hmap-band hmap-band-${b.si % 5}`}
                title={`${cfg.n[b.si]} (${shiftRangeLabel(cfg, b.si)})`}
              >
                <span className="hmap-band__name">{cfg.n[b.si]}</span>
                <small>{shiftRangeLabel(cfg, b.si)}</small>
              </th>
            ))}
            <th rowSpan={2} scope="col" className="hmap-wk-head">{totalLabel}</th>
            {occupancy ? <th rowSpan={2} scope="col" className="hmap-wk-head">% lấp đầy ngày</th> : null}
            <th rowSpan={2} scope="col" className="hmap-wk-head">Tài khoản tạo mới</th>
          </tr>
          <tr>
            {order.map((h) => (
              <th key={h} scope="col" className="hmap-wk-hour" data-hl-h={h} data-hl-si={shiftOf[h]}>{h}h</th>
            ))}
          </tr>
        </thead>
        <tbody
          ref={bodyRef}
          onMouseOver={(e) => {
            crosshair(cellFromEvent(e.target))
            onPointer('hover', e.target)
          }}
          onMouseLeave={() => {
            crosshair(null)
            onTip({ kind: 'leave' })
          }}
          onFocus={(e) => {
            moveTabStop(cellFromEvent(e.target))
            crosshair(cellFromEvent(e.target))
            onPointer('focus', e.target)
          }}
          onBlur={() => {
            crosshair(null)
            onTip({ kind: 'leave' })
          }}
          onClick={(e) => onPointer('click', e.target)}
          onKeyDown={onKeyDown}
        >
          {raw.dates.map((date, d) => {
            const day = agg.days[d]
            return (
              <tr key={date}>
                <th scope="row" data-hl-d={d} className={`hmap-wk-day${isWeekend(date) ? ' is-weekend' : ''}`}>{weekRowLabel(date)}</th>
                {order.map((h, r) => {
                  const st = cellState(raw, metric, d, h, now)
                  const isSel = selected !== null && selected.d === d && selected.h === h
                  let className = 'hmap-cell'
                  let style: { background: string } | undefined
                  let label: string
                  if (st.noData) {
                    className += ' is-nodata'
                    label = 'chưa có dữ liệu'
                  } else if (st.negative) {
                    className += ' is-negative'
                    label = `${valueFull(st.value)} (hoàn tiền, số âm)`
                  } else {
                    if (st.value > 0) {
                      style = { background: heatColors(colorLevel(p95, st.value), metric).bg }
                      className += ' is-filled'
                    } else {
                      className += ' is-zero'
                    }
                    label = valueFull(st.value)
                  }
                  if (isSel) className += ' is-selected'
                  return (
                    <td
                      key={h}
                      data-d={d}
                      data-r={r}
                      data-h={h}
                      tabIndex={d === 0 && r === 0 ? 0 : -1}
                      className={className}
                      style={style}
                      aria-label={`${weekdayLong(date)} ${formatDayMonth(date)}, ${hourRangeLabel(h)}: ${label}`}
                    >
                      {st.noData ? '—' : st.negative || st.value > 0 ? valueText(st.value) : ''}
                    </td>
                  )
                })}
                <td className="hmap-wk-sum is-strong" title={money ? formatMoneyFull(day.total) : undefined}>
                  {valueText(day.total)}
                </td>
                {occupancy ? <td className="hmap-wk-sum">{formatPercent(day.dayPct)}</td> : null}
                <td className="hmap-wk-sum">{day.newAccounts}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="hmap-foot-start">
            <th scope="row" className="hmap-foot-label hmap-wk-foot-label">Tổng theo giờ</th>
            {order.map((h) => {
              const v = byHour.hours[h]
              const c = heatColors(colorLevel(hourScale, v), metric)
              const peak = h === peakHour
              return (
                <td
                  key={h}
                  className={`hmap-wk-hourtotal${peak ? ' is-peak' : ''}${v < 0 ? ' is-negative' : ''}`}
                  style={v < 0 ? undefined : { background: c.bg }}
                  title={`${hourRangeLabel(h)}: ${valueFull(v)}${peak ? ' (giờ cao nhất tuần)' : ''}`}
                  aria-label={`Tổng cả tuần ${hourRangeLabel(h)}: ${valueFull(v)}${peak ? ', giờ cao nhất tuần' : ''}`}
                >
                  {valueText(v)}
                </td>
              )
            })}
            <td className="hmap-wk-sum is-strong" title={money ? formatMoneyFull(byHour.total) : undefined}>
              {valueText(byHour.total)}
            </td>
            {occupancy ? (
              <td className="hmap-wk-sum">{formatPercent(raw.machineCount > 0 ? byHour.total / (dayCount * 24 * raw.machineCount) : null)}</td>
            ) : null}
            <td className="hmap-wk-sum is-strong">{agg.days.reduce((a, day) => a + day.newAccounts, 0)}</td>
          </tr>
          {occupancy && byHour.pct ? (
            <tr>
              <th scope="row" className="hmap-foot-label hmap-wk-foot-label">% lấp đầy theo giờ</th>
              {order.map((h) => (
                <td key={h} className="hmap-foot-cell">{formatPercent(byHour.pct?.[h] ?? null)}</td>
              ))}
              <td className="hmap-foot-cell" colSpan={3} />
            </tr>
          ) : null}
        </tfoot>
      </table>
    </div>
  )
})

// ===================== Legend =====================

function HeatmapLegend({ metric, p95 }: { metric: Metric; p95: number }) {
  const top = p95 > 0 ? (metric === 'occupancy' ? `${p95} máy` : formatMoneyCompact(p95)) : '—'
  return (
    <div className="hmap-legend" aria-label="Chú giải màu">
      <span className="hmap-legend__item">
        Thấp
        <span className="hmap-legend__bar" style={{ background: heatGradient(metric) }} aria-hidden="true" />
        Cao (≈ {top})
      </span>
      <span className="hmap-legend__item">
        <span className="hmap-legend__swatch is-nodata" aria-hidden="true" />
        Không có dữ liệu
      </span>
      <span className="hmap-legend__item">
        <span className="hmap-legend__swatch is-negative" aria-hidden="true" />
        Âm (hoàn tiền)
      </span>
    </div>
  )
}

// ===================== Tooltip dùng chung =====================

const TOOLTIP_ID = 'hmap-tooltip'

function findCell(d: number, h: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.hmap-table td[data-d="${d}"][data-h="${h}"]`)
}

function HeatmapTooltip({ tip, raw, metric, now, onTip }: { tip: Tip | null; raw: HeatmapRaw; metric: Metric; now: Date; onTip: (e: TipEvent) => void }) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !tip) return
    const gap = 8
    const w = el.offsetWidth
    const h = el.offsetHeight
    let left = tip.rect.right + gap
    if (left + w > window.innerWidth - 4) left = tip.rect.left - gap - w
    left = Math.max(4, Math.min(left, window.innerWidth - w - 4))
    let top = tip.rect.top
    if (top + h > window.innerHeight - 4) top = window.innerHeight - h - 4
    el.style.left = `${left}px`
    el.style.top = `${Math.max(4, top)}px`
  }, [tip])

  // Ghim bằng bấm/chạm: đóng khi bấm ra ngoài hoặc cuộn trang.
  const pinned = tip?.pinned ?? false
  useEffect(() => {
    if (!tip) return
    const onDown = (event: PointerEvent) => {
      if (!pinned) return
      const t = event.target
      if (t instanceof Element && (t.closest('td[data-d]') || t.closest('.hmap-tooltip'))) return
      onTip({ kind: 'dismiss' })
    }
    // Cuộn: tooltip do chuột (hover) bỏ đi; tooltip do phím/ghim bám theo ô — đo lại toạ độ ô (hoặc bỏ nếu ô đã biến mất).
    const onScroll = () => {
      if (tip.src === 'hover') {
        onTip({ kind: 'dismiss' })
        return
      }
      const cell = findCell(tip.d, tip.h)
      if (cell) onTip({ kind: 'reposition', d: tip.d, h: tip.h, rect: toRect(cell) })
      else onTip({ kind: 'dismiss' })
    }
    // Đổi cỡ cửa sổ: bố cục dịch chuyển ⇒ đóng tooltip (mở lại khi rê/focus).
    const onResize = () => onTip({ kind: 'dismiss' })
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [tip, pinned, onTip])

  // Ô đang có tooltip trỏ tới tooltip qua aria-describedby để trình đọc màn hình đọc cả chi tiết.
  const tipD = tip?.d
  const tipH = tip?.h
  useEffect(() => {
    if (tipD === undefined || tipH === undefined) return
    const cell = findCell(tipD, tipH)
    cell?.setAttribute('aria-describedby', TOOLTIP_ID)
    return () => cell?.removeAttribute('aria-describedby')
  }, [tipD, tipH])

  // Tháng ít ngày hơn (hoặc dữ liệu đổi) khi tooltip còn ghim ⇒ chỉ số ô ngoài phạm vi: không vẽ, và bỏ tooltip.
  const outOfRange = tip !== null && (tip.d < 0 || tip.d >= raw.dates.length || tip.h < 0 || tip.h > 23)
  useEffect(() => {
    if (outOfRange) onTip({ kind: 'dismiss' })
  }, [outOfRange, onTip])

  if (!tip || outOfRange) return null
  const date = raw.dates[tip.d]
  const st = cellState(raw, metric, tip.d, tip.h, now)
  const rows: [string, string][] = []
  if (metric === 'occupancy') {
    const o = occupancyDetail(raw, tip.d, tip.h)
    rows.push(
      ['Máy online', `${o.machines}/${o.machineCount}`],
      ['% lấp đầy', formatPercent(o.pct, 1)],
      ['Số phiên', String(o.sessions)],
      ['Giờ chơi', formatHours(o.minutes)],
      ['TB giờ/phiên', o.avgMinutesPerSession === null ? '—' : formatHours(o.avgMinutesPerSession)],
    )
  } else {
    const m = moneyDetail(raw, metric, tip.d, tip.h)
    rows.push(
      ['Tổng cộng', formatMoneyFull(m.amt)],
      ['Số giao dịch', String(m.cnt)],
      ['Số tài khoản', String(m.usr)],
      ['Trung bình/tài khoản', m.avgPerUser === null ? '—' : formatMoneyFull(m.avgPerUser)],
    )
  }
  return (
    <div ref={ref} id={TOOLTIP_ID} className={`hmap-tooltip${tip.pinned ? ' is-pinned' : ''}`} role="tooltip" style={{ left: 0, top: 0 }}>
      <div className="hmap-tooltip__title">
        {hourRangeLabel(tip.h)} · {weekdayLong(date)} {formatDayMonth(date)}
      </div>
      <div className="hmap-tooltip__sub">{METRIC_LABEL[metric]}</div>
      {st.negative ? <div className="hmap-tooltip__badge">Hoàn tiền (âm)</div> : null}
      {st.noData ? (
        <div className="hmap-tooltip__empty">Chưa có dữ liệu (giờ này chưa tới).</div>
      ) : (
        <dl className="hmap-tooltip__rows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {tip.pinned ? <div className="hmap-tooltip__hint">Bấm ra ngoài hoặc nhấn Esc để đóng</div> : null}
    </div>
  )
}
