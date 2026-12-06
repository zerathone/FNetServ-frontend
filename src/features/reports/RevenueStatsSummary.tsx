// Khối thống kê phía trên bên phải cho báo cáo "Thống kê doanh thu" hằng ngày (revenue-stats, type 1 & 2).
import { Fragment, useMemo } from 'react'
import { buildDailyCashSummaryItems } from './revenueStatsModel.ts'

const NUMBER_FORMAT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

export function RevenueStatsSummary({ data }: { data: unknown }) {
  const items = useMemo(() => (Array.isArray(data) ? buildDailyCashSummaryItems(data) : null), [data])

  if (!items) return null

  return (
    <div className="revenue-stats-summary-wrap" aria-label="Tổng hợp doanh thu hằng ngày">
      <div className="revenue-stats-summary">
        {items.map((item) => (
          <Fragment key={item.label}>
            {item.dividerBefore ? <div className="revenue-stats-summary__divider" aria-hidden="true" /> : null}
            <span
              className={`revenue-stats-summary__label${item.bold ? ' revenue-stats-summary__label--bold' : ''}`}
            >
              {item.label}:
            </span>
            <span
              className={`revenue-stats-summary__value revenue-stats-summary__value--${item.tone}${
                item.bold ? ' revenue-stats-summary__value--bold' : ''
              }`}
            >
              {NUMBER_FORMAT.format(item.value)}
            </span>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
