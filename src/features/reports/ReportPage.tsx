import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { fetchDynamicReport } from '../../api/dynamic-reports'
import { getStaffList } from '../../api/staff'
import { getFnetShell } from '../../shell/fnetShell'
import { useAuthStore } from '../../store/auth'
import { pushToast } from '../../store/toast'
import { Button, DateRangePicker, IconButton, InlineAlert, PageHeader, Select } from '../../design-system/components'
import { ExportSavedPopup, type SavedExportEntry } from './ExportSavedPopup'
import { ReportResultView } from './ReportResultView'
import { IncomeSummaryStats } from './IncomeSummaryStats'
import { ShiftReportStats } from './IncomeByStaffStats'
import { IncomeByStaffPanel } from './IncomeByStaffPanel'
import { IncomePivotChart } from './IncomePivotChart'
import { RevenueStatsSummary } from './RevenueStatsSummary'
import {
  buildReportExportDoc,
  formatExportCellDisplay,
  formatExportDateTime,
  splitExportPathParts,
  type ExportFilterItem,
} from './reportExportModel'
import { downloadReportXlsx } from './xlsxBuilder'
import { exportReportPdf } from './reportPrintPdf'
import {
  localTodayValue,
  REPORT_CACHE_STALE_MS,
  REPORT_FROM_TIME_DEFAULT,
  REPORT_TO_TIME_DEFAULT,
  reportQueryStaleTime,
  toApiFromTime,
  toApiToTime,
  validateDateTimeRange,
} from './reportTimeRange'
import './reportPrint.css'
import {
  DashboardIncomeView,
  DashboardMobileView,
  DashboardCustomersView,
  DashboardCustomersDetailView,
  DashboardMachineUsageView,
  DashboardMachineDetailView,
  DashboardAccountStatsView,
} from './DashboardViews'
import '../workstations/workstations.css'
import {
  MEMBER_PAYMENT_TYPE_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  REVENUE_SOURCE_OPTIONS,
  reportViewCodes,
  type ReportPageDef,
  type ReportRequestSpec,
} from './reportCatalog'
import { FilePdf, FileXls, PaperPlaneRight } from '@phosphor-icons/react'

const DIGITS_ONLY = /^\d{1,9}$/
const TEXT_FILTER_DEBOUNCE_MS = 400
/**
 * Burst detector — bảo vệ g_MySQLConn dùng chung.
 * Nếu gửi ≥ BURST_MAX_HITS request khác tham số trong BURST_WINDOW_MS ms liên tiếp
 * thì khoá BURST_PENALTY_MS ms. Dùng bình thường (đổi ngày / nhân viên / bộ lọc) không bị chặn.
 */
const BURST_WINDOW_MS = 8_000   // cửa sổ trượt 8 giây
const BURST_MAX_HITS = 6         // ≥ 6 request khác tham số trong cửa sổ = burst
const BURST_PENALTY_MS = 30_000  // khoá 30 giây khi phát hiện burst

function inclusiveDays(fromDate: string, toDate: string) {
  const [fy, fm, fd] = fromDate.split('-').map(Number)
  const [ty, tm, td] = toDate.split('-').map(Number)
  const from = new Date(fy, fm - 1, fd).getTime()
  const to = new Date(ty, tm - 1, td).getTime()
  return Math.round((to - from) / 86_400_000) + 1
}

type Submitted = {
  spec: ReportRequestSpec
  fromDate: string
  toDate: string
  fromTime: string
  toTime: string
  filterSummary: ExportFilterItem[]
}
type Option = { value: string; label: string }

function isSameSubmission(a: Submitted | null, b: Submitted) {
  return Boolean(
    a &&
      a.fromDate === b.fromDate &&
      a.toDate === b.toDate &&
      a.fromTime === b.fromTime &&
      a.toTime === b.toTime &&
      JSON.stringify(a.spec) === JSON.stringify(b.spec),
  )
}

/**
 * Trang báo cáo dùng chung cho mọi `ReportPageDef`.
 * Tự động tải lại ngay khi người dùng thay đổi tham số (riêng ô nhập số giờ/tiền tối thiểu debounce nhẹ 400ms),
 * không refetch khi quay lại tab để tránh nghẽn g_MySQLConn dùng chung.
 */
export function ReportPage({ def }: { def: ReportPageDef }) {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const rights = useAuthStore((state) => state.rights)
  const staffId = useAuthStore((state) => state.staffId)
  const staffName = useAuthStore((state) => state.staffName)

  const has = (code: number) => isAdmin || rights.some((right) => right.code === code)
  const canView = def.dashboard ? isAdmin : isAdmin || reportViewCodes(def).some(has)
  const canAll = isAdmin || (def.allRight !== undefined && has(def.allRight))
  const selfId = staffId ?? 0
  const hasStaffControl = def.controls.includes('staff')

  const [fromDate, setFromDate] = useState(localTodayValue)
  const [toDate, setToDate] = useState(localTodayValue)
  const [fromTime, setFromTime] = useState(REPORT_FROM_TIME_DEFAULT)
  const [toTime, setToTime] = useState(REPORT_TO_TIME_DEFAULT)
  const [display, setDisplay] = useState(def.defaultDisplay ?? '')
  const [staffSel, setStaffSel] = useState<string | null>(null)
  const [paymentType, setPaymentType] = useState('0')
  const [revenueSource, setRevenueSource] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState('0')
  const [timeUsed, setTimeUsed] = useState('0')
  const [moneyUsed, setMoneyUsed] = useState('0')
  const [debouncedTimeUsed, setDebouncedTimeUsed] = useState('0')
  const [debouncedMoneyUsed, setDebouncedMoneyUsed] = useState('0')
  const [formError, setFormError] = useState('')
  const [submitted, setSubmitted] = useState<Submitted | null>(null)
  const submittedRef = useRef<Submitted | null>(null)
  const autoSubmittedRef = useRef(false)
  const [exportBusy, setExportBusy] = useState<'pdf' | 'xlsx' | null>(null)
  const [pdfPrintedAt, setPdfPrintedAt] = useState<Date | null>(null)
  const [savedExports, setSavedExports] = useState<SavedExportEntry[]>([])
  const nextSavedIdRef = useRef(1)
  /** Timestamps (unix-ms) của các request thực — dùng để sliding-window burst detect. */
  const hitTimesRef = useRef<number[]>([])
  /** Unix-ms thời điểm hết penalty (0 = không bị khoá). */
  const [penaltyEnd, setPenaltyEnd] = useState(0)
  /** Tăng mỗi 500ms để trigger re-render countdown. */
  const [, forceRender] = useState(0)

  // Chế độ hiển thị: bỏ các mục cần quyền "xem tất cả" khi thiếu quyền.
  const allDisplays = def.displays ?? []

  // Countdown ticker — chỉ chạy khi đang bị penalty, tự dọn khi hết.
  useEffect(() => {
    if (penaltyEnd === 0) return
    const id = setInterval(() => {
      if (Date.now() >= penaltyEnd) {
        clearInterval(id)
        setPenaltyEnd(0)
      } else {
        forceRender((n) => n + 1)
      }
    }, 500)
    return () => clearInterval(id)
  }, [penaltyEnd])

  const penaltySec = penaltyEnd === 0 ? 0 : Math.max(0, Math.ceil((penaltyEnd - Date.now()) / 1000))
  const isPenalized = penaltySec > 0
  const displayOptions = allDisplays.filter((option) => !option.needsAll || canAll)
  const hiddenDisplays = allDisplays.length - displayOptions.length
  const effectiveDisplay = displayOptions.some((option) => option.value === display)
    ? display
    : (displayOptions[0]?.value ?? '')
  // Chế độ server bỏ qua nhân viên/nguồn thu/phương thức => khoá các combo đó ở "Tất cả".
  const lockedAll = Boolean(allDisplays.find((option) => option.value === effectiveDisplay)?.needsAll)

  const staffQuery = useQuery({
    queryKey: ['report-staff-list'],
    queryFn: () => getStaffList({ includeInactive: true }),
    enabled: canView && canAll && hasStaffControl,
    staleTime: REPORT_CACHE_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  })

  const staffOptions = useMemo<Option[]>(() => {
    if (!canAll) {
      return [{ value: String(selfId), label: staffName ? `Chính tôi (${staffName})` : 'Chính tôi' }]
    }
    const list = Array.isArray(staffQuery.data) ? staffQuery.data : []
    const options: Option[] = []
    if (!def.noAllStaff) options.push({ value: '0', label: 'Tất cả' })
    // Tài khoản quản trị mặc định bị /staff loại khỏi danh sách — vẫn phải chọn được chính mình.
    if (selfId > 0 && !list.some((staff) => staff.id === selfId)) {
      options.push({ value: String(selfId), label: staffName || `NV#${selfId}` })
    }
    for (const staff of list) {
      options.push({
        value: String(staff.id),
        label: staff.active === false ? `${staff.username} (đã khoá)` : staff.username,
      })
    }
    return options
  }, [canAll, def.noAllStaff, selfId, staffName, staffQuery.data])

  // Giá trị nhân viên hiệu lực — LUÔN tính lại từ quyền, không tin state combo cũ:
  // thiếu quyền "tất cả" thì staffid gửi đi là staffId của session.
  const effectiveStaff = useMemo<string | undefined>(() => {
    if (!canAll) return String(selfId)
    if (lockedAll) return '0'
    if (staffSel !== null && staffOptions.some((option) => option.value === staffSel)) return staffSel
    if (def.noAllStaff) return selfId > 0 ? String(selfId) : staffOptions[0]?.value
    return '0'
  }, [canAll, lockedAll, selfId, staffOptions, staffSel, def.noAllStaff])

  // Ngày hiện tại (toDate >= hôm nay) thay đổi realtime ⇒ staleTime=0 để không trả snapshot cũ khi mở lại/đổi lọc quay về;
  // ngày đã qua (toDate < hôm nay) giữ cache 5 phút để bảo vệ g_MySQLConn dùng chung.
  const reportStaleTime = submitted ? reportQueryStaleTime(submitted.toDate, submitted.spec.type) : 0

  const query = useQuery({
    queryKey: ['analysis-report', def.id, submitted],
    queryFn: () => {
      if (!submitted) throw new Error('Chưa chọn báo cáo')
      return fetchDynamicReport({
        type: submitted.spec.type,
        from_date: submitted.fromDate,
        to_date: submitted.toDate,
        from_time: toApiFromTime(submitted.fromTime),
        to_time: toApiToTime(submitted.toTime),
        staffid: submitted.spec.staffid,
        ...submitted.spec.extra,
      })
    },
    enabled: canView && submitted !== null,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: reportStaleTime,
    retry: false,
  })

  // income-by-staff đang xem MỘT nhân viên: lấy thêm số liệu TẤT CẢ nhân viên làm mẫu số cho % của biểu đồ.
  // Thiếu quyền "tất cả" thì server luôn trả về chính họ nên không gọi thêm.
  const needAllStaffData =
    def.id === 'income-by-staff' && canAll && submitted !== null && submitted.spec.staffid !== 0
  const allStaffQuery = useQuery({
    queryKey: ['analysis-report', def.id, 'all-staff', submitted],
    queryFn: () => {
      if (!submitted) throw new Error('Chưa chọn báo cáo')
      return fetchDynamicReport({
        type: submitted.spec.type,
        from_date: submitted.fromDate,
        to_date: submitted.toDate,
        from_time: toApiFromTime(submitted.fromTime),
        to_time: toApiToTime(submitted.toTime),
        staffid: 0,
        ...submitted.spec.extra,
      })
    },
    enabled: canView && needAllStaffData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: reportStaleTime,
    retry: false,
  })

  // Debounce nhẹ 400ms cho 2 ô nhập số (timeUsed / moneyUsed) để gõ nhiều chữ số không bắn request từng phím.
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedTimeUsed(timeUsed)
      setDebouncedMoneyUsed(moneyUsed)
    }, TEXT_FILTER_DEBOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [timeUsed, moneyUsed])

  const buildSubmission = (
    reportError: boolean,
    numericOverrides?: { timeUsed: string; moneyUsed: string },
  ): Submitted | null => {
    const rawTimeUsed = numericOverrides?.timeUsed ?? timeUsed
    const rawMoneyUsed = numericOverrides?.moneyUsed ?? moneyUsed
    const rangeError = validateDateTimeRange(fromDate, toDate, fromTime, toTime)
    if (rangeError) {
      if (reportError) setFormError(rangeError)
      return null
    }
    const limit = def.dateLimit
    if (limit && effectiveDisplay === limit.display && inclusiveDays(fromDate, toDate) > limit.days) {
      if (reportError) setFormError(limit.message)
      return null
    }
    let timeUsedValue = 0
    let moneyUsedValue = 0
    if (def.controls.includes('timeUsed') || def.controls.includes('moneyUsed')) {
      if (!DIGITS_ONLY.test(rawTimeUsed) || !DIGITS_ONLY.test(rawMoneyUsed)) {
        if (reportError) setFormError('Giờ và tiền sử dụng phải là số nguyên không âm (tối đa 9 chữ số).')
        return null
      }
      timeUsedValue = Number(rawTimeUsed)
      moneyUsedValue = Number(rawMoneyUsed)
    }
    if (hasStaffControl && effectiveStaff === undefined) {
      if (reportError) setFormError('Chưa có danh sách nhân viên để chọn.')
      return null
    }

    const spec = def.resolve({
      display: effectiveDisplay,
      staffId: Number(effectiveStaff ?? 0),
      canAll,
      selfId,
      paymentType: Number(paymentType),
      revenueSource: Number(revenueSource),
      paymentMethod: Number(paymentMethod),
      timeUsed: timeUsedValue,
      moneyUsed: moneyUsedValue,
    })
    const filterSummary: ExportFilterItem[] = []
    if (hasStaffControl) {
      const staffLabel = lockedAll
        ? 'Tất cả'
        : (staffOptions.find((o) => o.value === effectiveStaff)?.label ?? effectiveStaff ?? 'Tất cả')
      filterSummary.push({ label: 'Nhân viên', value: staffLabel })
    }
    if (def.controls.includes('display')) {
      const displayLabel = displayOptions.find((o) => o.value === effectiveDisplay)?.label ?? effectiveDisplay
      filterSummary.push({ label: 'Hiển thị', value: displayLabel })
    }
    if (def.controls.includes('revenueSource')) {
      const val = lockedAll ? '0' : revenueSource
      const label = REVENUE_SOURCE_OPTIONS.find((o) => o.value === val)?.label ?? val
      filterSummary.push({ label: 'Nguồn thu', value: label })
    }
    if (def.controls.includes('paymentMethod')) {
      const val = lockedAll ? '0' : paymentMethod
      const label = PAYMENT_METHOD_OPTIONS.find((o) => o.value === val)?.label ?? val
      filterSummary.push({ label: 'Phương thức', value: label })
    }
    if (def.controls.includes('paymentType')) {
      const label = MEMBER_PAYMENT_TYPE_OPTIONS.find((o) => o.value === paymentType)?.label ?? paymentType
      filterSummary.push({ label: 'Hình thức nạp', value: label })
    }
    if (def.controls.includes('timeUsed')) {
      filterSummary.push({ label: 'Thời gian tối thiểu', value: `${timeUsedValue} phút` })
    }
    if (def.controls.includes('moneyUsed')) {
      filterSummary.push({ label: 'Tiền tối thiểu', value: new Intl.NumberFormat('vi-VN').format(moneyUsedValue) })
    }

    return { spec, fromDate, toDate, fromTime, toTime, filterSummary }
  }

  const recordBurstHit = () => {
    const now = Date.now()
    const recentHits = hitTimesRef.current.filter((t) => now - t < BURST_WINDOW_MS)
    if (recentHits.length >= BURST_MAX_HITS) {
      hitTimesRef.current = recentHits
      setPenaltyEnd(now + BURST_PENALTY_MS)
      return false
    }
    hitTimesRef.current = [...recentHits, now]
    return true
  }

  // Tự động submit lần đầu và ngay khi thay đổi tham số lọc (không đợi bấm "Xem báo cáo").
  const canAutoSubmit = canView && (!hasStaffControl || effectiveStaff !== undefined)
  useEffect(() => {
    if (!canAutoSubmit || isPenalized) return
    const next = buildSubmission(autoSubmittedRef.current, {
      timeUsed: debouncedTimeUsed,
      moneyUsed: debouncedMoneyUsed,
    })
    if (!next) return
    setFormError('')

    if (isSameSubmission(submittedRef.current, next)) return

    if (!autoSubmittedRef.current) {
      autoSubmittedRef.current = true
      submittedRef.current = next
      setSubmitted(next)
      return
    }

    if (!recordBurstHit()) return
    submittedRef.current = next
    setSubmitted(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canAutoSubmit,
    isPenalized,
    fromDate,
    toDate,
    fromTime,
    toTime,
    effectiveDisplay,
    effectiveStaff,
    lockedAll,
    revenueSource,
    paymentMethod,
    paymentType,
    debouncedTimeUsed,
    debouncedMoneyUsed,
    canAll,
    selfId,
    def,
  ])

  const submit = () => {
    if (isPenalized) return
    setFormError('')
    const next = buildSubmission(true)
    if (!next) return

    if (isSameSubmission(submittedRef.current, next)) {
      if (query.isFetching || (needAllStaffData && allStaffQuery.isFetching)) return
      if (!recordBurstHit()) return
      void query.refetch()
      if (needAllStaffData) void allStaffQuery.refetch()
      return
    }

    if (!recordBurstHit()) return
    autoSubmittedRef.current = true
    submittedRef.current = next
    setSubmitted(next)
  }

  const isResultLoading = query.isFetching || (needAllStaffData && allStaffQuery.isFetching)
  const exportDoc = useMemo(() => {
    if (!submitted || isResultLoading || query.isError || query.data === undefined) return null
    return buildReportExportDoc({
      def,
      type: submitted.spec.type,
      timeDisplay: submitted.spec.extra.time_display,
      fromDate: submitted.fromDate,
      toDate: submitted.toDate,
      fromTime: submitted.fromTime,
      toTime: submitted.toTime,
      filterSummary: submitted.filterSummary,
      exportedBy: staffName ?? '',
      exportedAt: pdfPrintedAt ?? (query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt) : undefined),
      data: query.data,
    })
  }, [submitted, isResultLoading, query.isError, query.data, query.dataUpdatedAt, def, staffName, pdfPrintedAt])

  const hasExportTables = Boolean(exportDoc && exportDoc.tables.length > 0)
  const isCardOnlyDashboard = Boolean(def.dashboard && exportDoc && exportDoc.tables.length === 0)
  const exportDisabled = !hasExportTables || exportBusy !== null
  const disabledReason =
    submitted === null
      ? 'Hãy bấm Xem báo cáo trước'
      : isCardOnlyDashboard
        ? 'Trang tổng quan dạng thẻ chưa hỗ trợ xuất bảng'
        : isResultLoading
          ? 'Đang tải báo cáo'
          : query.isError
            ? 'Báo cáo đang lỗi'
            : ''
  const pdfLabel = disabledReason ? `Xuất PDF (${disabledReason})` : 'Xuất PDF'
  const excelLabel = disabledReason ? `Xuất Excel (${disabledReason})` : 'Xuất Excel'

  const notifyExportSaved = (kind: 'pdf' | 'xlsx', path?: string) => {
    const shell = getFnetShell()
    if (path && shell?.openFile && shell?.showInFolder) {
      const entry: SavedExportEntry = {
        id: nextSavedIdRef.current++,
        kind,
        path,
        fileName: splitExportPathParts(path).fileName,
      }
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

  const handleDismissSaved = useCallback((id: number) => {
    setSavedExports((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const handleDismissAllSaved = useCallback(() => {
    setSavedExports([])
  }, [])

  const handleExportPdf = async () => {
    if (!exportDoc || !hasExportTables || exportBusy !== null) return
    const now = new Date()
    // flushSync: bắt buộc commit xong render "đủ mọi dòng" (printAll) + nhãn "Xuất lúc" TRƯỚC khi chụp PDF,
    // nếu không capture có thể chạy trước và PDF chỉ chứa 50 dòng của trang hiện tại.
    flushSync(() => {
      setPdfPrintedAt(now)
      setExportBusy('pdf')
    })
    try {
      const freshDoc = { ...exportDoc, exportedAtLabel: formatExportDateTime(now) }
      const outcome = await exportReportPdf(freshDoc)
      if (outcome.cancelled) return
      if (!outcome.ok) {
        pushToast(outcome.error || 'Xuất PDF thất bại.', 'error')
      } else if (outcome.via === 'shell') {
        notifyExportSaved('pdf', outcome.path)
      }
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Xuất PDF thất bại.', 'error')
    } finally {
      // Xóa mốc xuất: lần Ctrl+P / in sau đó không được mang nhãn "Xuất lúc" của lần xuất PDF cũ.
      setPdfPrintedAt(null)
      setExportBusy(null)
    }
  }

  const handleExportExcel = async () => {
    if (!exportDoc || !hasExportTables || exportBusy !== null) return
    setExportBusy('xlsx')
    try {
      const freshDoc = { ...exportDoc, exportedAtLabel: formatExportDateTime(new Date()) }
      const outcome = await downloadReportXlsx(freshDoc)
      if (outcome.cancelled) return
      if (!outcome.ok) {
        pushToast(outcome.error || 'Xuất Excel thất bại.', 'error')
      } else if (outcome.via === 'shell') {
        notifyExportSaved('xlsx', outcome.path)
      } else {
        pushToast('Đã xuất file Excel (.xlsx).', 'success')
      }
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

  const renderResult = () => {
    if (!submitted) return null
    if (query.isFetching || (needAllStaffData && allStaffQuery.isFetching)) return <p className="status-text">Đang tải báo cáo...</p>
    if (query.isError) return <p className="status-text error-text">Lỗi: {(query.error as Error).message}</p>
    const isPrinting = exportBusy === 'pdf'
    // Dashboard 34-40: mỗi type có component riêng — không qua ReportResultView generic
    // vì data là JSON object phức tạp, không phải flat array.
    if (def.dashboard) {
      switch (def.slug) {
        case 'income':            return <DashboardIncomeView data={query.data} />
        case 'income-mobile':     return <DashboardMobileView data={query.data} />
        case 'customers':         return <DashboardCustomersView data={query.data} />
        case 'customers-detail':  return <DashboardCustomersDetailView data={query.data} printAll={isPrinting} />
        case 'machine-usage':     return <DashboardMachineUsageView data={query.data} />
        case 'machine-usage-detail': return <DashboardMachineDetailView data={query.data} printAll={isPrinting} />
        case 'account-stats':     return <DashboardAccountStatsView data={query.data} />
        default: break
      }
    }
    const isIncomeSummaryDaily =
      def.id === 'income-summary' && (submitted.spec.extra.time_display ?? 0) === 0
    const isRevenueStatsDaily =
      def.id === 'revenue-stats' && (submitted.spec.type === 1 || submitted.spec.type === 2)
    const isIncomeByStaff = def.id === 'income-by-staff'
    const isShiftReport = def.id === 'shift-report'
    const td = submitted.spec.extra.time_display ?? 0
    const isIncomePivot = def.id === 'income-summary' && (td === 1 || td === 2)
    const shiftStaffName = isShiftReport
      ? (staffOptions.find((o) => o.value === effectiveStaff)?.label ?? '')
      : ''
    return (
      <>
        <div className="report-no-print">
          {isIncomeSummaryDaily ? <IncomeSummaryStats data={query.data} /> : null}
          {isIncomePivot ? <IncomePivotChart data={query.data} timeDisplay={td} /> : null}
          {isIncomeByStaff ? <IncomeByStaffPanel data={query.data} allData={allStaffQuery.data} allStaff={submitted.spec.staffid === 0} /> : null}
          {isShiftReport ? <ShiftReportStats data={query.data} staffName={shiftStaffName} /> : null}
          {isRevenueStatsDaily ? <RevenueStatsSummary data={query.data} /> : null}
        </div>
        <ReportResultView
          type={submitted.spec.type}
          timeDisplay={submitted.spec.extra.time_display}
          data={query.data}
          printAll={isPrinting}
        />
      </>
    )
  }

  return (
    <>
      {header}
      <section className="page-card report-print-scope">
        <div className="report-filter-bar">
          <DateRangePicker
            fromDate={fromDate}
            toDate={toDate}
            onFromDateChange={setFromDate}
            onToDateChange={setToDate}
            fromTime={fromTime}
            toTime={toTime}
            onFromTimeChange={setFromTime}
            onToTimeChange={setToTime}
          />

          {hasStaffControl ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Nhân viên</span>
              <Select
                value={effectiveStaff ?? ''}
                disabled={!canAll || lockedAll}
                onChange={(event) => setStaffSel(String(event.target.value))}
              >
                {staffOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {def.controls.includes('display') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Hiển thị</span>
              <Select value={effectiveDisplay} onChange={(event) => setDisplay(String(event.target.value))}>
                {displayOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {def.controls.includes('revenueSource') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Nguồn thu</span>
              <Select
                value={lockedAll ? '0' : revenueSource}
                disabled={lockedAll}
                onChange={(event) => setRevenueSource(String(event.target.value))}
              >
                {REVENUE_SOURCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {def.controls.includes('paymentMethod') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Phương thức</span>
              <Select
                value={lockedAll ? '0' : paymentMethod}
                disabled={lockedAll}
                onChange={(event) => setPaymentMethod(String(event.target.value))}
              >
                {PAYMENT_METHOD_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {def.controls.includes('paymentType') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Hình thức nạp</span>
              <Select value={paymentType} onChange={(event) => setPaymentType(String(event.target.value))}>
                {MEMBER_PAYMENT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {def.controls.includes('timeUsed') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Thời gian tối thiểu (phút)</span>
              <input
                className="ds-input"
                inputMode="numeric"
                maxLength={9}
                value={timeUsed}
                onChange={(event) => setTimeUsed(event.target.value.replace(/\D/g, ''))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submit()
                }}
              />
            </div>
          ) : null}

          {def.controls.includes('moneyUsed') ? (
            <div className="ds-input-group">
              <span className="ds-input-group-separator">Tiền tối thiểu</span>
              <input
                className="ds-input"
                inputMode="numeric"
                maxLength={9}
                value={moneyUsed}
                onChange={(event) => setMoneyUsed(event.target.value.replace(/\D/g, ''))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submit()
                }}
              />
            </div>
          ) : null}

          <div className="report-filter-actions">
            <Button
              variant="primary"
              loading={query.isFetching}
              disabled={isPenalized}
              icon={<PaperPlaneRight size={18} weight="bold" aria-hidden="true" />}
              onClick={submit}
            >
              {isPenalized ? `Xem báo cáo (${penaltySec}s)` : 'Xem báo cáo'}
            </Button>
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
          </div>
          {isPenalized ? (
            <InlineAlert tone="warning">
              Phát hiện nhiều yêu cầu liên tiếp. Chờ {penaltySec}s để bảo vệ hệ thống.
            </InlineAlert>
          ) : null}
        </div>

        {hasStaffControl && !canAll ? (
          <p className="status-text report-print-hide">Bạn chỉ xem được báo cáo của chính mình (chưa có quyền xem tất cả).</p>
        ) : null}
        {hiddenDisplays > 0 ? (
          <p className="status-text report-print-hide">
            Hiển thị hằng tuần/hằng tháng cần quyền xem tất cả của báo cáo này nên không hiện trong danh sách.
          </p>
        ) : null}
        {hasStaffControl && canAll && staffQuery.isError ? (
          <p className="status-text error-text report-print-hide">Không tải được danh sách nhân viên: {(staffQuery.error as Error).message}</p>
        ) : null}
        {formError ? <InlineAlert tone="warning">{formError}</InlineAlert> : null}

        {exportDoc && hasExportTables ? (
          <>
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
            {exportDoc.summaryItems && exportDoc.summaryItems.length > 0 ? (
              <div className="report-print-summary-wrap" aria-hidden="true">
                <div className="report-print-summary">
                  {exportDoc.summaryItems.map((item) => (
                    <Fragment key={item.label}>
                      {item.dividerBefore ? <div className="report-print-summary__divider" /> : null}
                      <span
                        className={`report-print-summary__label${item.bold ? ' report-print-summary__label--bold' : ''}`}
                      >
                        {item.label}:
                      </span>
                      <span
                        className={`report-print-summary__value report-print-summary__value--${item.tone}${
                          item.bold ? ' report-print-summary__value--bold' : ''
                        }`}
                      >
                        {formatExportCellDisplay(item.value, true)}
                      </span>
                    </Fragment>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        <div style={{ marginTop: 'var(--page-gap)' }}>{renderResult()}</div>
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
