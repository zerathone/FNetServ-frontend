import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { FilePdf, FileXls } from '@phosphor-icons/react'
import { fetchMemberActivity, fetchMemberDormant } from '../../api/memberActivity'
import { getFnetShell } from '../../shell/fnetShell'
import { useAuthStore } from '../../store/auth'
import { pushToast } from '../../store/toast'
import { Button, DateRangePicker, IconButton, InlineAlert, PageHeader, RefreshButton } from '../../design-system/components'
import { SortHeaderCell } from '../../design-system/components/SortHeaderCell'
import type { SortState } from '../../lib/tableSort'
import { REPORT_CACHE_STALE_MS, localTodayValue, reportQueryStaleTime } from './reportTimeRange'
import { reportViewCodes, type ReportPageDef } from './reportCatalog'
import { ExportSavedPopup, type SavedExportEntry } from './ExportSavedPopup'
import { addDays } from './hourlyHeatmapModel'
import {
  DEFAULT_DORMANT_SORT,
  DEFAULT_MIN_GAP_DAYS,
  DEFAULT_RETURNED_SORT,
  LINE_KEYS,
  LINE_LABEL,
  MEMBER_ACTIVITY_MAX_DAYS,
  STACK_KEYS,
  STACK_LABEL,
  TREND_TABLE_HEADERS,
  buildKpis,
  buildReturnSummary,
  buildTrendChart,
  checkRange,
  dayDetail,
  defaultRange,
  filterReturnedByGap,
  formatAvgDays,
  formatCount,
  formatDate,
  formatDays,
  historyNote,
  isPermissionError,
  lastLoginText,
  parseMinGapDays,
  sortDormant,
  sortReturned,
  trendSummaryText,
  trendTableRows,
  MEMBER_ACTIVITY_TYPE,
  type ActivityRaw,
  type DormantRow,
  type DormantSortKey,
  type ReturnedRow,
  type ReturnedSortKey,
  type TrendChart,
} from './memberActivityModel'
import { buildDormantExportDoc, buildReturnedExportDoc } from './memberActivityExport'
import { formatExportDateTime, formatIsoDateDisplay, splitExportPathParts } from './reportExportModel'
import { downloadReportXlsx } from './xlsxBuilder'
import { exportReportPdf } from './reportPrintPdf'
import './memberActivity.css'
import './reportPrint.css'

const RANGE_DEBOUNCE_MS = 300
const DORMANT_PAGE = 200
const NO_PERMISSION_TEXT =
  'Bạn không có quyền xem báo cáo này. Vui lòng liên hệ quản trị viên. (Nếu vừa được cấp quyền, hãy đăng nhập lại.)'

type TabKey = 'returned' | 'old'

const dash = (s: string) => (s === '' ? '—' : s)

/**
 * Trang "Phân tích hội viên" (task member-activity-FE): thẻ KPI tại ngày cuối kỳ, biểu đồ xu hướng SVG vẽ tay,
 * tab "Khách quay lại" (từ type 45) và "Cũ chưa quay lại" (type 46, chỉ gọi khi mở tab). Server đã tính trạng thái;
 * trang chỉ định dạng/sắp xếp/lọc. Đổi khoảng ngày ⇒ gọi lại type 45; đổi tab/sắp xếp/lọc ⇒ chỉ tính lại ở client.
 */
export function MemberActivityPage({ def }: { def: ReportPageDef }) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  const staffName = useAuthStore((state) => state.staffName)
  // Lớp chặn thực tế khi server ở chế độ shadow RBAC (DESIGN D9).
  const canView = isAdmin || reportViewCodes(def).some((code) => rights.some((right) => right.code === code))

  const todayYmd = localTodayValue()
  const [initialRange] = useState(() => defaultRange(localTodayValue()))
  const [fromDraft, setFromDraft] = useState(initialRange.from)
  const [toDraft, setToDraft] = useState(initialRange.to)
  const [applied, setApplied] = useState(initialRange)
  const draftError = checkRange(fromDraft, toDraft, todayYmd)

  // Debounce: bộ chọn ngày đổi từng đầu một ⇒ chỉ bắn request khi khoảng ngày hợp lệ và đã dừng đổi.
  useEffect(() => {
    if (draftError !== null) return
    if (fromDraft === applied.from && toDraft === applied.to) return
    const id = window.setTimeout(() => setApplied({ from: fromDraft, to: toDraft }), RANGE_DEBOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [fromDraft, toDraft, draftError, applied.from, applied.to])

  const [tab, setTab] = useState<TabKey>('returned')
  const [returnedSort, setReturnedSort] = useState<SortState<ReturnedSortKey>>(DEFAULT_RETURNED_SORT)
  const [minGapText, setMinGapText] = useState(String(DEFAULT_MIN_GAP_DAYS))
  const [dormantSort, setDormantSort] = useState<SortState<DormantSortKey>>(DEFAULT_DORMANT_SORT)
  const [showBalance, setShowBalance] = useState(true)
  const [dormantLimit, setDormantLimit] = useState(DORMANT_PAGE)

  const [exportBusy, setExportBusy] = useState<'pdf' | 'xlsx' | null>(null)
  const [printedAt, setPrintedAt] = useState<Date | null>(null)
  const [savedExports, setSavedExports] = useState<SavedExportEntry[]>([])
  const nextSavedIdRef = useRef(1)

  const query = useQuery({
    queryKey: ['member-activity', applied.from, applied.to],
    queryFn: () => fetchMemberActivity(applied.from, applied.to),
    enabled: canView,
    // Đổi khoảng ngày: giữ dữ liệu cũ (làm mờ) tới khi dữ liệu mới về — không nháy trống.
    placeholderData: (prev) => prev,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    staleTime: reportQueryStaleTime(applied.to, MEMBER_ACTIVITY_TYPE),
  })
  const raw = query.data

  // type 46: chỉ gọi khi mở tab "Cũ chưa quay lại"; key gồm type + from + to ⇒ một lần cho mỗi khoảng.
  const dormantQuery = useQuery({
    queryKey: ['member-dormant', applied.from, applied.to],
    queryFn: () => fetchMemberDormant(applied.from, applied.to),
    enabled: canView && tab === 'old' && raw !== undefined,
    placeholderData: (prev) => prev,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    // Danh sách có thể hàng nghìn dòng (kèm họ tên, điện thoại) nên KHÔNG dùng staleTime = 0 của khoảng đến hôm nay:
    // chuyển tab qua lại trong 5 phút dùng lại dữ liệu đã tải. Nút "Làm mới" gọi refetch() nên vẫn tải lại được.
    staleTime: REPORT_CACHE_STALE_MS,
  })
  const dormant = dormantQuery.data

  const rangePending = draftError === null && (fromDraft !== applied.from || toDraft !== applied.to)
  const stale = rangePending || query.isPlaceholderData
  const dormantStale = stale || dormantQuery.isPlaceholderData

  const minGap = parseMinGapDays(minGapText)
  const returnedRows = useMemo(
    () => (raw ? sortReturned(filterReturnedByGap(raw.returned, minGap), returnedSort) : []),
    [raw, minGap, returnedSort],
  )
  const dormantRows = useMemo(() => (dormant ? sortDormant(dormant.old, dormantSort) : []), [dormant, dormantSort])

  // Tài liệu xuất = ĐÚNG bảng của tab đang xem (cùng lọc/sắp xếp/cột đang hiện).
  const exportDoc = useMemo(() => {
    if (!raw) return null
    const at = printedAt ?? (query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : new Date())
    if (tab === 'returned') {
      return buildReturnedExportDoc({ raw, rows: returnedRows, minGapDays: minGap, exportedBy: staffName ?? '', exportedAt: at })
    }
    if (!dormant) return null
    return buildDormantExportDoc({ raw, dormant, rows: dormantRows, showBalance, exportedBy: staffName ?? '', exportedAt: at })
  }, [raw, tab, returnedRows, minGap, dormant, dormantRows, showBalance, staffName, printedAt, query.dataUpdatedAt])

  const activeFetching = query.isFetching || (tab === 'old' && dormantQuery.isFetching)
  const activeError = query.isError || (tab === 'old' && dormantQuery.isError)
  const activeRowCount = tab === 'returned' ? returnedRows.length : dormantRows.length
  const exportDisabledReason =
    (tab === 'old' ? dormantStale : stale) || activeFetching
      ? 'Đang tải…'
      : activeError
        ? 'Báo cáo đang lỗi'
        : !exportDoc || activeRowCount === 0
          ? 'Chưa có dữ liệu'
          : ''
  const exportDisabled = exportDisabledReason !== '' || exportBusy !== null
  const pdfLabel = exportDisabledReason ? `Xuất PDF (${exportDisabledReason})` : 'Xuất PDF'
  const excelLabel = exportDisabledReason ? `Xuất Excel (${exportDisabledReason})` : 'Xuất Excel'

  // Đường xuất qua shell desktop (getFnetShell → trả `path` ⇒ popup tệp vừa lưu) bám đúng HourlyHeatmapPage/ReportPage.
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
    // flushSync: commit nhãn "Xuất lúc" + khối tiêu đề in + TOÀN BỘ dòng bảng (không cắt "hiện thêm") TRƯỚC khi chụp PDF.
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
          <InlineAlert tone="danger">{NO_PERMISSION_TEXT}</InlineAlert>
        </section>
      </>
    )
  }

  const refreshAll = () => {
    void query.refetch()
    if (tab === 'old') void dormantQuery.refetch()
  }

  const rangePresets = [
    { label: '7 ngày qua', value: (): [string, string] => [addDays(todayYmd, -6), todayYmd] },
    { label: '14 ngày qua', value: (): [string, string] => [addDays(todayYmd, -13), todayYmd] },
    { label: '30 ngày qua', value: (): [string, string] => [addDays(todayYmd, -29), todayYmd] },
  ]

  const permissionDenied = query.isError && isPermissionError((query.error as Error).message)
  const note = raw ? historyNote(raw.history) : null

  return (
    <>
      {header}
      <section className="page-card mact-card report-print-scope" aria-busy={stale}>
        {exportDoc && raw ? (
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

        <div className="mact-toolbar report-print-hide">
          <div className="mact-range">
            <span className="mact-range__label" id="mact-range-label">
              Khoảng ngày (tối đa {MEMBER_ACTIVITY_MAX_DAYS} ngày)
            </span>
            <div role="group" aria-labelledby="mact-range-label">
              <DateRangePicker
                fromDate={fromDraft}
                toDate={toDraft}
                onFromDateChange={setFromDraft}
                onToDateChange={setToDraft}
                presets={rangePresets}
              />
            </div>
          </div>
          <div className="mact-toolbar__actions">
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
            <RefreshButton onClick={refreshAll} loading={activeFetching} />
          </div>
        </div>

        {draftError ? (
          <div className="report-print-hide">
            <InlineAlert tone="warning">{draftError}</InlineAlert>
          </div>
        ) : null}

        {query.isError ? (
          permissionDenied ? (
            <InlineAlert tone="danger">{NO_PERMISSION_TEXT}</InlineAlert>
          ) : (
            <div className="mact-state">
              <InlineAlert tone="danger">{(query.error as Error).message || 'Không tải được phân tích hội viên.'}</InlineAlert>
              <Button variant="secondary" onClick={refreshAll}>
                Thử lại
              </Button>
            </div>
          )
        ) : !raw ? (
          query.fetchStatus === 'paused' ? (
            <p className="status-text">Đang chờ kết nối mạng để tải phân tích hội viên...</p>
          ) : (
            <p className="status-text">Đang tải phân tích hội viên...</p>
          )
        ) : (
          <div className={`mact-body${stale ? ' is-stale' : ''}`}>
            <p className="mact-asof report-print-hide">
              Số liệu tại ngày <strong>{formatIsoDateDisplay(raw.to)}</strong> (từ {formatIsoDateDisplay(raw.from)} đến {formatIsoDateDisplay(raw.to)})
            </p>
            {note ? <p className="status-text mact-note report-print-hide">{note}</p> : null}

            <div className="report-print-hide">
              <KpiRow raw={raw} />
              <TrendChartView raw={raw} />
            </div>

            <MemberTabs tab={tab} onChange={setTab} returnedCount={raw.returned.length} oldCount={raw.snapshot.old} />

            {tab === 'returned' ? (
              <ReturnedPanel
                raw={raw}
                rows={returnedRows}
                sort={returnedSort}
                onSort={setReturnedSort}
                minGapText={minGapText}
                onMinGapText={setMinGapText}
                minGap={minGap}
              />
            ) : (
              <DormantPanel
                total={raw.snapshot.old}
                rows={dormantRows}
                loading={dormantQuery.isPending && dormantQuery.fetchStatus !== 'idle'}
                idle={dormant === undefined && dormantQuery.fetchStatus === 'idle' && !dormantQuery.isError}
                error={dormantQuery.isError ? (dormantQuery.error as Error).message : null}
                onRetry={() => void dormantQuery.refetch()}
                stale={dormantStale}
                sort={dormantSort}
                onSort={setDormantSort}
                showBalance={showBalance}
                onShowBalance={setShowBalance}
                limit={exportBusy === 'pdf' ? Number.POSITIVE_INFINITY : dormantLimit}
                onMore={() => setDormantLimit((n) => n + DORMANT_PAGE)}
              />
            )}

            <ul className="mact-footnotes report-print-hide">
              <li>
                <strong>Mới</strong>: tài khoản tạo từ 0 đến 15 ngày. <strong>Hiện tại</strong>: tạo từ 16 ngày trở lên và vắng không quá 30
                ngày. <strong>Cũ</strong>: tạo từ 16 ngày trở lên và vắng quá 30 ngày (từ 31 ngày). Ba nhóm loại trừ nhau, cộng lại bằng
                tổng hội viên.
              </li>
              <li>Vắng là số ngày kể từ lần đăng nhập chơi máy gần nhất (nạp tiền không tính). Hội viên đã xoá không được tính.</li>
              <li>Hiện tại (vắng ≤ 30 ngày) khác Active 30 (có đăng nhập trong 30 ngày gần nhất, vắng ≤ 29 ngày) đúng nhóm vắng 30 ngày.</li>
              <li>Khách không có trong nhật ký đăng nhập được tính vắng từ ngày tạo tài khoản (có thể nhật ký đã bị xoá).</li>
              <li>
                Tỷ lệ kéo về = số khách đã Cũ từ đầu kỳ có đăng nhập lại trong kỳ / số khách đã Cũ từ đầu kỳ. Danh sách khách quay lại còn gồm
                cả khách mới thành Cũ trong kỳ rồi quay lại, nên hai số đếm trên hai tập khác nhau.
              </li>
            </ul>
          </div>
        )}
      </section>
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

// ===================== Thẻ KPI =====================

function KpiRow({ raw }: { raw: ActivityRaw }) {
  const items = useMemo(() => buildKpis(raw.snapshot), [raw.snapshot])
  return (
    <ul className="mact-kpis" aria-label="Chỉ số hội viên tại ngày cuối kỳ">
      {items.map((k) => (
        <li key={k.key} className={`mact-kpi mact-kpi--${k.key}`} title={k.hint}>
          <span className="mact-kpi__label">{k.label}</span>
          <span className="mact-kpi__value">{formatCount(k.value)}</span>
          {k.pctText ? <span className="mact-kpi__pct">{k.pctText} tổng hội viên</span> : null}
          {k.note ? <span className="mact-kpi__note">{k.note}</span> : null}
        </li>
      ))}
    </ul>
  )
}

// ===================== Biểu đồ xu hướng (SVG vẽ tay) =====================

function TrendChartView({ raw }: { raw: ActivityRaw }) {
  const chart = useMemo(() => buildTrendChart(raw), [raw])
  const summary = useMemo(() => trendSummaryText(raw), [raw])
  const tableRows = useMemo(() => trendTableRows(raw), [raw])
  const [active, setActive] = useState<number | null>(null)
  const n = chart.days.length

  // Đổi dữ liệu: chỉ số cũ có thể vượt phạm vi — bỏ tooltip.
  useEffect(() => {
    setActive(null)
  }, [raw])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return
    let next: number | null = null
    const cur = active ?? n - 1
    if (event.key === 'ArrowLeft') next = Math.max(0, cur - 1)
    else if (event.key === 'ArrowRight') next = Math.min(n - 1, cur + 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = n - 1
    else if (event.key === 'Escape') {
      setActive(null)
      return
    } else return
    event.preventDefault()
    setActive(next)
  }

  const detail = active !== null ? dayDetail(raw, active) : null
  const activeDay = active !== null ? chart.days[active] : null

  return (
    <section className="mact-chart" aria-label="Xu hướng hội viên theo ngày">
      <div className="mact-chart__head">
        <h2 className="mact-chart__title">Xu hướng theo ngày</h2>
        <ul className="mact-legend" aria-label="Chú giải">
          {STACK_KEYS.slice()
            .reverse()
            .map((k) => (
              <li key={k} className="mact-legend__item">
                <span className={`mact-legend__swatch mact-seg--${k}`} aria-hidden="true" />
                {STACK_LABEL[k]}
              </li>
            ))}
          {LINE_KEYS.map((k) => (
            <li key={k} className="mact-legend__item">
              <svg className="mact-legend__line" width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
                <line x1="1" y1="5" x2="27" y2="5" className={`mact-line mact-line--${k}`} />
                <circle cx="14" cy="5" r="3" className={`mact-dot mact-dot--${k}`} />
              </svg>
              {LINE_LABEL[k]}
            </li>
          ))}
        </ul>
      </div>

      <div
        className="mact-chart__scroll"
        tabIndex={0}
        role="group"
        aria-label={`Biểu đồ xu hướng. ${summary} Dùng phím mũi tên trái phải để xem số liệu từng ngày, Esc để đóng.`}
        onKeyDown={onKeyDown}
        onFocus={() => setActive((a) => a ?? (n > 0 ? n - 1 : null))}
        onBlur={() => setActive(null)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setActive(null)
        }}
      >
        <div className="mact-chart__stage" style={{ aspectRatio: `${chart.size.width} / ${chart.size.height}` }}>
          <ChartSvg chart={chart} summary={summary} active={active} onActive={setActive} />
          {detail && activeDay ? (
            <div
              className="mact-tooltip"
              role="status"
              style={
                activeDay.x / chart.size.width < 0.5
                  ? { left: `calc(${(activeDay.x / chart.size.width) * 100}% + 14px)` }
                  : { right: `calc(${(1 - activeDay.x / chart.size.width) * 100}% + 14px)` }
              }
            >
              <div className="mact-tooltip__title">{detail.title}</div>
              <dl className="mact-tooltip__rows">
                {detail.rows.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>

      <details className="mact-chart__table">
        <summary>Xem bảng số liệu theo ngày</summary>
        <div className="table-card mact-table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {TREND_TABLE_HEADERS.map((h, i) => (
                  <th key={h} scope="col" className={i === 0 ? undefined : 'cell-number'}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row) => (
                <tr key={String(row[0])}>
                  {row.map((cell, i) => (
                    <td key={i} className={i === 0 ? undefined : 'cell-number'}>
                      {typeof cell === 'number' ? formatCount(cell) : cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function ChartSvg({
  chart,
  summary,
  active,
  onActive,
}: {
  chart: TrendChart
  summary: string
  active: number | null
  onActive: (i: number | null) => void
}) {
  const { size } = chart
  const n = chart.days.length
  const bandW = n > 0 ? (chart.plotRight - chart.plotLeft) / n : 0
  return (
    <svg className="mact-chart__svg" viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={summary}>
      {chart.ticks.map((t) => (
        <g key={t.value}>
          <line x1={chart.plotLeft} x2={chart.plotRight} y1={t.y} y2={t.y} className={t.value === 0 ? 'mact-axis' : 'mact-grid'} />
          <text x={chart.plotLeft - 8} y={t.y + 4} textAnchor="end" className="mact-tick">
            {formatCount(t.value)}
          </text>
        </g>
      ))}

      {active !== null && chart.days[active] ? (
        <rect
          x={chart.days[active].x - bandW / 2}
          y={chart.plotTop}
          width={bandW}
          height={chart.plotBottom - chart.plotTop}
          className="mact-band"
        />
      ) : null}

      {chart.days.map((day) => (
        <g key={day.date}>
          {day.segs.map((seg) =>
            seg.h > 0 ? (
              <rect key={seg.key} x={day.barX} y={seg.y} width={day.barW} height={seg.h} className={`mact-seg mact-seg--${seg.key}`} />
            ) : null,
          )}
          {day.showLabel ? (
            <text x={day.x} y={chart.plotBottom + 18} textAnchor="middle" className="mact-tick">
              {day.label}
            </text>
          ) : null}
        </g>
      ))}

      {chart.lines.map((line) => (
        <g key={line.key}>
          {line.points.length > 1 ? <path d={line.path} className={`mact-line mact-line--${line.key}`} /> : null}
          {line.points.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={chart.days.length > 20 ? 2.5 : 3.2} className={`mact-dot mact-dot--${line.key}`} />
          ))}
        </g>
      ))}

      {/* Vùng bắt chuột/chạm theo từng ngày (trong suốt, phủ toàn chiều cao). */}
      {chart.days.map((day) => (
        <rect
          key={`hit-${day.date}`}
          x={day.x - bandW / 2}
          y={chart.plotTop}
          width={bandW}
          height={chart.plotBottom - chart.plotTop}
          className="mact-hit"
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') onActive(day.index)
          }}
          onPointerDown={(e) => {
            if (e.pointerType !== 'mouse') onActive(active === day.index ? null : day.index)
          }}
        />
      ))}
    </svg>
  )
}

// ===================== Tab =====================

function MemberTabs({
  tab,
  onChange,
  returnedCount,
  oldCount,
}: {
  tab: TabKey
  onChange: (t: TabKey) => void
  returnedCount: number
  oldCount: number
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const tabs: { key: TabKey; label: string }[] = [
    { key: 'returned', label: `Khách quay lại (${formatCount(returnedCount)})` },
    { key: 'old', label: `Cũ chưa quay lại (${formatCount(oldCount)})` },
  ]
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    if (next < 0) return
    event.preventDefault()
    onChange(tabs[next].key)
    refs.current[next]?.focus()
  }
  return (
    <div className="mact-tabs report-print-hide" role="tablist" aria-label="Danh sách hội viên">
      {tabs.map((t, i) => (
        <button
          key={t.key}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="tab"
          id={`mact-tab-${t.key}`}
          aria-selected={tab === t.key}
          aria-controls="mact-panel"
          tabIndex={tab === t.key ? 0 : -1}
          className={`mact-tab${tab === t.key ? ' is-active' : ''}`}
          onClick={() => onChange(t.key)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

// ===================== Tab "Khách quay lại" =====================

function ReturnedPanel({
  raw,
  rows,
  sort,
  onSort,
  minGapText,
  onMinGapText,
  minGap,
}: {
  raw: ActivityRaw
  rows: ReturnedRow[]
  sort: SortState<ReturnedSortKey>
  onSort: (s: SortState<ReturnedSortKey>) => void
  minGapText: string
  onMinGapText: (v: string) => void
  minGap: number | null
}) {
  const summary = useMemo(() => buildReturnSummary(raw), [raw])
  return (
    <div id="mact-panel" role="tabpanel" aria-labelledby="mact-tab-returned" className="mact-panel">
      <ul className="mact-cards report-print-hide" aria-label="Tóm tắt khách quay lại">
        <li className="mact-card-item">
          <span className="mact-card-item__label">Khách quay lại</span>
          <span className="mact-card-item__value">{formatCount(summary.count)}</span>
          <span className="mact-card-item__sub">
            số dòng trong danh sách bên dưới (gồm cả khách mới thành Cũ trong kỳ rồi quay lại)
          </span>
        </li>
        <li className="mact-card-item">
          <span className="mact-card-item__label">Tỷ lệ kéo về</span>
          <span className="mact-card-item__value">{summary.rateText}</span>
          <span className="mact-card-item__sub">
            {summary.oldAtStart > 0
              ? `${formatCount(summary.returnedFromOld)} khách quay lại trong số ${formatCount(summary.oldAtStart)} khách đã Cũ từ đầu kỳ`
              : 'không có khách đã Cũ từ đầu kỳ'}
          </span>
        </li>
        <li className="mact-card-item">
          <span className="mact-card-item__label">Số ngày vắng trung bình</span>
          <span className="mact-card-item__value">{formatAvgDays(summary.avgGap)}</span>
          <span className="mact-card-item__sub">trung bình trên danh sách khách quay lại</span>
        </li>
        <li className="mact-card-item">
          <span className="mact-card-item__label">Số ngày vắng lớn nhất</span>
          <span className="mact-card-item__value">{summary.maxGap === null ? '—' : formatDays(summary.maxGap)}</span>
          <span className="mact-card-item__sub">trong danh sách khách quay lại</span>
        </li>
      </ul>

      <div className="mact-filter report-print-hide">
        <label className="mact-filter__field">
          <span>Vắng từ</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={9999}
            className="ds-input mact-filter__input"
            value={minGapText}
            onChange={(e) => onMinGapText(e.target.value)}
            aria-describedby="mact-filter-hint"
          />
          <span>ngày trở lên</span>
        </label>
        <span id="mact-filter-hint" className="mact-filter__hint">
          Hiển thị {formatCount(rows.length)} / {formatCount(raw.returned.length)} khách. Mặc định 31 ngày = không lọc (mọi lần quay lại đều vắng
          trên 30 ngày).
        </span>
      </div>

      {raw.returned.length === 0 ? (
        <InlineAlert tone="info">Không có khách cũ nào quay lại trong kỳ này.</InlineAlert>
      ) : rows.length === 0 ? (
        <InlineAlert tone="info">
          Không có khách nào vắng từ {minGap} ngày trở lên. Hạ ngưỡng hoặc xoá ô lọc để xem lại danh sách.
        </InlineAlert>
      ) : (
        <div className="table-card mact-table-scroll">
          <table className="data-table mact-table">
            <thead>
              <tr>
                <SortHeaderCell label="Tên đăng nhập" sortKey="userName" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Họ tên" sortKey="fullName" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Điện thoại" sortKey="phone" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Ngày tạo" sortKey="recordDate" sort={sort} onSort={onSort} firstDir="desc" />
                <SortHeaderCell label="Đăng nhập trước đó" sortKey="prevLogin" sort={sort} onSort={onSort} firstDir="desc" />
                <SortHeaderCell label="Ngày quay lại" sortKey="returnDate" sort={sort} onSort={onSort} firstDir="desc" />
                <SortHeaderCell label="Số ngày vắng" sortKey="gapDays" sort={sort} onSort={onSort} firstDir="desc" className="cell-number" />
                <SortHeaderCell label="Số lần quay lại" sortKey="returnCount" sort={sort} onSort={onSort} firstDir="desc" className="cell-number" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId}>
                  <td>{dash(r.userName)}</td>
                  <td>{dash(r.fullName)}</td>
                  <td className="mact-nowrap">{dash(r.phone)}</td>
                  <td className="mact-nowrap">{formatDate(r.recordDate)}</td>
                  <td className={`mact-nowrap${r.neverLoggedIn ? ' mact-never' : ''}`}>{lastLoginText(r.neverLoggedIn, r.prevLogin)}</td>
                  <td className="mact-nowrap">{formatDate(r.returnDate)}</td>
                  <td className="cell-number">{formatCount(r.gapDays)}</td>
                  <td className="cell-number">{formatCount(r.returnCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ===================== Tab "Cũ chưa quay lại" =====================

function DormantPanel({
  total,
  rows,
  loading,
  idle,
  error,
  onRetry,
  stale,
  sort,
  onSort,
  showBalance,
  onShowBalance,
  limit,
  onMore,
}: {
  total: number
  rows: DormantRow[]
  loading: boolean
  idle: boolean
  error: string | null
  onRetry: () => void
  stale: boolean
  sort: SortState<DormantSortKey>
  onSort: (s: SortState<DormantSortKey>) => void
  showBalance: boolean
  onShowBalance: (v: boolean) => void
  limit: number
  onMore: () => void
}) {
  const shown = rows.slice(0, limit)
  let body
  if (error) {
    body = isPermissionError(error) ? (
      <InlineAlert tone="danger">{NO_PERMISSION_TEXT}</InlineAlert>
    ) : (
      <div className="mact-state">
        <InlineAlert tone="danger">{error || 'Không tải được danh sách hội viên cũ.'}</InlineAlert>
        <Button variant="secondary" onClick={onRetry}>
          Thử lại
        </Button>
      </div>
    )
  } else if (loading || idle) {
    body = <p className="status-text">Đang tải danh sách hội viên cũ...</p>
  } else if (rows.length === 0) {
    body = <InlineAlert tone="info">Không có hội viên nào ở trạng thái Cũ tại ngày này.</InlineAlert>
  } else {
    body = (
      <>
        <div className={`table-card mact-table-scroll${stale ? ' is-stale' : ''}`} aria-busy={stale}>
          <table className="data-table mact-table">
            <thead>
              <tr>
                <SortHeaderCell label="Tên đăng nhập" sortKey="userName" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Họ tên" sortKey="fullName" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Điện thoại" sortKey="phone" sort={sort} onSort={onSort} />
                <SortHeaderCell label="Ngày tạo" sortKey="recordDate" sort={sort} onSort={onSort} firstDir="desc" />
                <SortHeaderCell label="Đăng nhập gần nhất" sortKey="lastLogin" sort={sort} onSort={onSort} firstDir="desc" />
                <SortHeaderCell label="Số ngày vắng" sortKey="daysAway" sort={sort} onSort={onSort} firstDir="desc" className="cell-number" />
                {showBalance ? (
                  <SortHeaderCell label="Số dư" sortKey="remainMoney" sort={sort} onSort={onSort} firstDir="desc" className="cell-number" />
                ) : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.userId}>
                  <td>{dash(r.userName)}</td>
                  <td>{dash(r.fullName)}</td>
                  <td className="mact-nowrap">{dash(r.phone)}</td>
                  <td className="mact-nowrap">{formatDate(r.recordDate)}</td>
                  <td className={`mact-nowrap${r.neverLoggedIn ? ' mact-never' : ''}`}>{lastLoginText(r.neverLoggedIn, r.lastLogin)}</td>
                  <td className="cell-number">{formatCount(r.daysAway)}</td>
                  {showBalance ? <td className="cell-number">{formatCount(r.remainMoney)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length < rows.length ? (
          <div className="mact-more report-print-hide">
            <span>
              Đang hiện {formatCount(shown.length)} / {formatCount(rows.length)} hội viên. Xuất Excel/PDF luôn gồm đủ tất cả.
            </span>
            <Button variant="secondary" onClick={onMore}>
              Hiện thêm {formatCount(Math.min(DORMANT_PAGE, rows.length - shown.length))} dòng
            </Button>
          </div>
        ) : null}
      </>
    )
  }

  return (
    <div id="mact-panel" role="tabpanel" aria-labelledby="mact-tab-old" className="mact-panel">
      <div className="mact-filter report-print-hide">
        <label className="mact-filter__check">
          <input type="checkbox" checked={showBalance} onChange={(e) => onShowBalance(e.target.checked)} />
          <span>Hiện cột số dư</span>
        </label>
        <span className="mact-filter__hint">
          Hội viên Cũ tại ngày cuối kỳ: {formatCount(total)}. Danh sách dùng số ngày vắng tính đến ngày cuối kỳ.
        </span>
      </div>
      {body}
    </div>
  )
}
