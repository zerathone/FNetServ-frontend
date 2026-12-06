import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchDynamicReport } from '../api/dynamic-reports'
import { Button, DateRangePicker, InlineAlert, Select } from '../design-system/components'
import { ReportResultView } from '../features/reports/ReportResultView'
import {
  localTodayValue,
  REPORT_FROM_TIME_DEFAULT,
  REPORT_TO_TIME_DEFAULT,
  reportQueryStaleTime,
  toApiFromTime,
  toApiToTime,
  validateDateTimeRange,
} from '../features/reports/reportTimeRange'

// Chi liet ke report co trong map_file_report (ServerSide_ai/ReportUtils.cpp:653) --
// day la nguon su that cho biet report nao THAT SU sinh du lieu qua /rptv2. Cac id bi
// loai (14,16-24,29,30) khong co trong map do: 14/29/30 khong co trong map_report cua
// MakeData() (ReportUtils.cpp:836) nen luon that bai; 16-24 co trong map_report nhung
// chi `return TRUE;` khong goi ham sinh du lieu nao (ReportUtils.cpp:878-882) nen luon
// tra ve rong -- ca hai truong hop deu vo nghia tren combobox WebUI.
// Nhan dashboard 34-40: user chot 2026-09-30 (task web-report-params, handoff 4.6).
const REPORT_TYPES = [
  { id: 1, label: 'Báo cáo 1: DAILY CASH' },
  { id: 2, label: 'Báo cáo 2: DAILY CASH ALL' },
  { id: 3, label: 'Báo cáo 3: WEEKLY CASH' },
  { id: 4, label: 'Báo cáo 4: WEEKLY CASH ALL' },
  { id: 5, label: 'Báo cáo 5: MONTHLY CASH' },
  { id: 6, label: 'Báo cáo 6: MONTHLY CASH ALL' },
  { id: 7, label: 'Báo cáo 7: SERVICE IN DAY' },
  { id: 8, label: 'Báo cáo 8: SERVICE IN DAY ALL' },
  { id: 9, label: 'Báo cáo 9: SERVICE IN MONTH' },
  { id: 10, label: 'Báo cáo 10: SERVICE IN MONTH ALL' },
  { id: 11, label: 'Báo cáo 11: CASH MACHINE' },
  { id: 12, label: 'Báo cáo 12: FREE TIME' },
  { id: 13, label: 'Báo cáo 13: FREE MONEY' },
  { id: 15, label: 'Báo cáo 15: ACCOUNT DEBIT' },
  { id: 25, label: 'Báo cáo 25: CARD RECHARGE IN DAY' },
  { id: 26, label: 'Báo cáo 26: CARD RECHARGE IN DAY ALL' },
  { id: 27, label: 'Báo cáo 27: CARD RECHARGE IN MONTH' },
  { id: 28, label: 'Báo cáo 28: CARD RECHARGE IN MONTH ALL' },
  { id: 31, label: 'Báo cáo 31: TIME AND MONEY USED MEMBER' },
  { id: 32, label: 'Báo cáo 32: MEMBER RECHARGE IN DAY' },
  { id: 33, label: 'Báo cáo 33: MEMBER RECHARGE IN MONTH' },
  { id: 34, label: 'Báo cáo 34: DASHBOARD Doanh thu' },
  { id: 35, label: 'Báo cáo 35: DASHBOARD Doanh thu (mobile)' },
  { id: 36, label: 'Báo cáo 36: DASHBOARD Khách hàng' },
  { id: 37, label: 'Báo cáo 37: DASHBOARD Khách hàng chi tiết' },
  { id: 38, label: 'Báo cáo 38: DASHBOARD Sử dụng máy' },
  { id: 39, label: 'Báo cáo 39: DASHBOARD Sử dụng máy chi tiết' },
  { id: 40, label: 'Báo cáo 40: DASHBOARD Thống kê Tài khoản' },
  { id: 41, label: 'Báo cáo 41: TYPE20 INCOME' },
  { id: 42, label: 'Báo cáo 42: TYPE20 INCOME STAFF' },
  { id: 43, label: 'Báo cáo 43: TYPE20 CASH SHIFT (Giao ca)' },
]

type Submitted = { reportType: number; fromDate: string; toDate: string; fromTime: string; toTime: string }

export function DynamicReportPage() {
  const [initialToday] = useState(localTodayValue)
  const [reportType, setReportType] = useState<number>(43)
  const [fromDate, setFromDate] = useState(initialToday)
  const [toDate, setToDate] = useState(initialToday)
  const [fromTime, setFromTime] = useState(REPORT_FROM_TIME_DEFAULT)
  const [toTime, setToTime] = useState(REPORT_TO_TIME_DEFAULT)
  const [formError, setFormError] = useState('')
  // Tự tải 1 lần lúc mở trang với tham số mặc định; sau đó chỉ fetch khi bấm "Xem báo cáo".
  const [submitted, setSubmitted] = useState<Submitted | null>(() => ({
    reportType: 43,
    fromDate: initialToday,
    toDate: initialToday,
    fromTime: REPORT_FROM_TIME_DEFAULT,
    toTime: REPORT_TO_TIME_DEFAULT,
  }))

  const reportQuery = useQuery({
    queryKey: ['dynamic-report', submitted],
    queryFn: async () => {
      if (!submitted) throw new Error('Chưa chọn báo cáo')
      // fetchDynamicReport returns result.data directly, which is already an array or object
      return fetchDynamicReport({
        type: submitted.reportType,
        from_date: submitted.fromDate,
        to_date: submitted.toDate,
        from_time: toApiFromTime(submitted.fromTime),
        to_time: toApiToTime(submitted.toTime),
        staffid: 0, // 0 means all staff.
      })
    },
    enabled: submitted !== null,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: submitted ? reportQueryStaleTime(submitted.toDate, submitted.reportType) : 0,
    retry: false,
  })

  // Tự động submit ngay khi thay đổi loại báo cáo hoặc khoảng ngày/giờ.
  useEffect(() => {
    const rangeError = validateDateTimeRange(fromDate, toDate, fromTime, toTime)
    if (rangeError) {
      setFormError(rangeError)
      return
    }
    setFormError('')
    const next: Submitted = { reportType, fromDate, toDate, fromTime, toTime }
    setSubmitted((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }, [reportType, fromDate, toDate, fromTime, toTime])

  const submit = () => {
    setFormError('')
    const rangeError = validateDateTimeRange(fromDate, toDate, fromTime, toTime)
    if (rangeError) {
      setFormError(rangeError)
      return
    }
    const next: Submitted = { reportType, fromDate, toDate, fromTime, toTime }
    if (submitted && JSON.stringify(submitted) === JSON.stringify(next)) {
      if (reportQuery.isFetching) return
      void reportQuery.refetch()
    } else {
      setSubmitted(next)
    }
  }

  const renderContent = () => {
    if (!submitted) return <p className="status-text">Chọn báo cáo rồi bấm “Xem báo cáo”.</p>
    if (reportQuery.isFetching) return <p className="status-text">Đang tải báo cáo...</p>
    if (reportQuery.isError) return <p className="status-text error-text">Lỗi: {(reportQuery.error as Error).message}</p>
    return <ReportResultView type={submitted.reportType} data={reportQuery.data} />
  }

  return (
    <section className="page-card">
      <div className="page-header">
        <div>
          <p className="eyebrow">Báo cáo đa năng</p>
          <h2 className="section-title">Dynamic Reports (/rptv2)</h2>
        </div>
      </div>

      <div className="report-filter-bar" style={{ marginTop: '20px' }}>
        <div className="ds-input-group">
          <span className="ds-input-group-separator">Loại báo cáo</span>
          <Select
            aria-label="Loại báo cáo"
            value={reportType}
            onChange={(e) => setReportType(Number(e.target.value))}
          >
            {REPORT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </div>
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
        <Button variant="primary" loading={reportQuery.isFetching} onClick={submit}>
          Xem báo cáo
        </Button>
      </div>

      {formError ? <InlineAlert tone="warning">{formError}</InlineAlert> : null}

      <div style={{ marginTop: '24px' }}>
        {renderContent()}
      </div>
    </section>
  )
}
