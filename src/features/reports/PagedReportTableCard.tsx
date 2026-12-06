// Khung .table-card có phân trang mặc định 50 dòng cho mọi bảng dữ liệu báo cáo.
// Khi xuất PDF (printAll) hoặc trình duyệt in (beforeprint), tạm thời hiển thị đủ mọi dòng.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ListPagination, ListToolbar, Select } from '../../design-system/components'
import {
  clampReportPage,
  computeReportPageCount,
  DEFAULT_REPORT_PAGE_SIZE,
  REPORT_PAGE_SIZE_OPTIONS,
  sliceReportRows,
} from './reportPaginationModel'
import './reportPrint.css'

const TOTAL_FORMAT = new Intl.NumberFormat('vi-VN')

type PagedReportTableCardProps<T> = {
  rows: readonly T[]
  title?: string
  printAll?: boolean
  defaultPageSize?: number
  cardStyle?: CSSProperties
  children: (visibleRows: readonly T[]) => ReactNode
}

export function PagedReportTableCard<T>({
  rows,
  title,
  printAll = false,
  defaultPageSize = DEFAULT_REPORT_PAGE_SIZE,
  cardStyle,
  children,
}: PagedReportTableCardProps<T>) {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [isBrowserPrinting, setIsBrowserPrinting] = useState(false)
  const prevRowsRef = useRef(rows)

  // Reset về trang 1 khi tập dữ liệu thay đổi (tránh giữ trang cũ khi tải báo cáo mới).
  useEffect(() => {
    const prev = prevRowsRef.current
    prevRowsRef.current = rows
    if (prev !== rows && (prev.length > 0 || rows.length > 0)) {
      setPage(0)
    }
  }, [rows])

  useEffect(() => {
    const onBeforePrint = () => {
      flushSync(() => setIsBrowserPrinting(true))
    }
    const onAfterPrint = () => {
      setIsBrowserPrinting(false)
    }
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
    }
  }, [])

  const totalRows = rows.length
  const totalPages = computeReportPageCount(totalRows, pageSize)
  const safePage = clampReportPage(page, totalRows, pageSize)
  const showAll = printAll || isBrowserPrinting
  const visibleRows = showAll ? rows : sliceReportRows(rows, safePage, pageSize)

  return (
    <div className="table-card" style={cardStyle ?? { marginBottom: '24px' }}>
      {title && <h3 className="endpoint-title" style={{ padding: '16px 16px 0' }}>{title}</h3>}
      {totalRows > 0 && (
        <ListToolbar
          className="report-print-hide"
          count={
            <>
              Tổng <strong>{TOTAL_FORMAT.format(totalRows)}</strong> dòng
            </>
          }
          actions={
            <>
              <Select
                aria-label="Số dòng mỗi trang"
                className="report-page-size-select"
                value={String(pageSize)}
                onChange={(event) => {
                  setPageSize(Number(event.target.value))
                  setPage(0)
                }}
              >
                {REPORT_PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}/trang
                  </option>
                ))}
                <option value="0">Tất cả</option>
              </Select>
              <ListPagination
                page={safePage}
                totalPages={totalPages}
                canNext={safePage < totalPages - 1}
                onPrevious={() => setPage((p) => Math.max(0, clampReportPage(p, totalRows, pageSize) - 1))}
                onNext={() => setPage((p) => Math.min(totalPages - 1, clampReportPage(p, totalRows, pageSize) + 1))}
              />
            </>
          }
        />
      )}
      <div style={{ overflowX: 'auto' }}>{children(visibleRows)}</div>
    </div>
  )
}
