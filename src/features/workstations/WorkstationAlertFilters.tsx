import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, CurrencyCircleDollar, Money, Warning } from '@phosphor-icons/react'
import { useSustained } from './useSustained'
import type { OccupiedBookingAlert } from './bookingOccupiedModel'
import type { WorkstationFilter } from './workstationModel'
import './workstation-alert-filters.css'

// Nút lọc nhanh cho ba trạng thái CẦN XỬ LÝ NGAY: máy còn nợ (tiền giờ chơi), khách đã rời còn nợ dịch vụ, và máy cảnh báo.
// Chỉ hiện khi có ít nhất 1 máy (hoặc bộ lọc đó đang bật — để còn chỗ bấm tắt khi số máy về 0).
// Riêng CẢNH BÁO không nhạy: máy rớt mạng chớp nhoáng là chuyện thường, nên nút chỉ hiện khi có máy cảnh báo LIÊN TỤC
// WARNING_SUSTAIN_MS (2,5 phút); về 0 máy là tắt ngay. Còn nợ / Nợ dịch vụ hiện ngay (MFC cũng rung chuông ngay).
// Đặt ở hàng nút đầu trang, BÊN TRÁI nút "Chờ tính tiền" (không đặt ở thanh công cụ vì hàng đó bị khối "Chờ duyệt" kiểu thẻ ngang chiếm / che).
// Bấm lần nữa để bỏ lọc (về "Tất cả").
//
// Nút thứ tư "Máy đặt trước đang dùng" KHÔNG phải bộ lọc: đơn đặt máy đã duyệt sắp tới giờ vào mà máy còn người khác ngồi
// (bookingOccupiedModel). Hiện ngay (không chờ như Cảnh báo — là mốc theo giờ, không chớp). Bấm = sang trang Đặt máy trước
// lọc đúng đơn đó; nhiều đơn thì mở menu chọn đơn/máy trước.

/** Thời gian máy cảnh báo phải kéo dài liên tục trước khi nút Cảnh báo xuất hiện (2–3 phút, chọn mức giữa). */
const WARNING_SUSTAIN_MS = 150_000

type AlertKey = Extract<WorkstationFilter, 'debt' | 'serviceDebt' | 'warning'>

type WorkstationAlertFiltersProps = {
  debtCount: number
  /** Khách đã rời máy còn nợ dịch vụ chưa thu tiền. */
  serviceDebtCount: number
  warningCount: number
  /** Đơn đặt máy đã duyệt, sắp/đã tới giờ vào mà máy còn người khác dùng. */
  occupiedAlerts: readonly OccupiedBookingAlert[]
  filter: WorkstationFilter
  onFilterChange: (filter: WorkstationFilter) => void
  /** Mở trang Đặt máy trước tại đúng đơn này. */
  onOpenOccupiedBooking: (alert: OccupiedBookingAlert) => void
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function describeAlert(alert: OccupiedBookingAlert): string {
  return `${alert.pc}: đơn ${alert.bookCode} (${alert.member}) từ ${formatClock(alert.fromMs)}, máy đang có ${alert.occupant} dùng`
}

function OccupiedBookingButton({
  alerts,
  onOpen,
}: {
  alerts: readonly OccupiedBookingAlert[]
  onOpen: (alert: OccupiedBookingAlert) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const many = alerts.length > 1

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // Còn 1 đơn thì menu vô nghĩa: đóng để lần sau có thêm đơn không tự bật sẵn.
  useEffect(() => {
    if (!many) setMenuOpen(false)
  }, [many])

  return (
    <div className="ws-alert-filter-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ws-alert-filter ws-alert-filter--occupied"
        aria-haspopup={many ? 'menu' : undefined}
        aria-expanded={many ? menuOpen : undefined}
        title={
          many
            ? 'Có đơn đặt máy sắp tới giờ vào mà máy còn người dùng — bấm để chọn đơn xử lý'
            : `${describeAlert(alerts[0])} — bấm để mở đơn (đổi máy hoặc huỷ)`
        }
        onClick={() => (many ? setMenuOpen((open) => !open) : onOpen(alerts[0]))}
      >
        <CalendarCheck size={16} weight="fill" aria-hidden="true" />
        <span>Máy đặt trước đang dùng</span>
        <span className="ws-alert-filter__count">{alerts.length}</span>
      </button>
      {many && menuOpen ? (
        <div className="ws-alert-menu" role="menu" aria-label="Đơn đặt trước có máy đang dùng">
          {alerts.map((alert) => (
            <button
              key={alert.bookId}
              type="button"
              role="menuitem"
              className="ws-alert-menu__item"
              title={describeAlert(alert)}
              onClick={() => {
                setMenuOpen(false)
                onOpen(alert)
              }}
            >
              <strong>{alert.pc}</strong>
              <span>{alert.bookCode}</span>
              <span>từ {formatClock(alert.fromMs)}</span>
              <span className="ws-alert-menu__who">{alert.occupant} đang dùng</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function WorkstationAlertFilters({
  debtCount,
  serviceDebtCount,
  warningCount,
  occupiedAlerts,
  filter,
  onFilterChange,
  onOpenOccupiedBooking,
}: WorkstationAlertFiltersProps) {
  const warningSustained = useSustained(warningCount > 0, WARNING_SUSTAIN_MS)
  const items: Array<{ key: AlertKey; label: string; count: number; show: boolean; icon: typeof Money }> = [
    { key: 'debt', label: 'Còn nợ', count: debtCount, show: debtCount > 0, icon: Money },
    { key: 'serviceDebt', label: 'Nợ dịch vụ', count: serviceDebtCount, show: serviceDebtCount > 0, icon: CurrencyCircleDollar },
    { key: 'warning', label: 'Cảnh báo', count: warningCount, show: warningSustained, icon: Warning },
  ]
  const visible = items.filter((item) => item.show || filter === item.key)
  if (visible.length === 0 && occupiedAlerts.length === 0) return null

  return (
    <div className="ws-alert-filters" role="group" aria-label="Lọc nhanh máy cần xử lý">
      {occupiedAlerts.length > 0 ? <OccupiedBookingButton alerts={occupiedAlerts} onOpen={onOpenOccupiedBooking} /> : null}
      {visible.map(({ key, label, count, icon: Icon }) => {
        const active = filter === key
        return (
          <button
            key={key}
            type="button"
            className={`ws-alert-filter ws-alert-filter--${key}${active ? ' is-active' : ''}`}
            aria-pressed={active}
            title={active ? `Đang lọc ${label.toLocaleLowerCase('vi-VN')} — bấm để bỏ lọc` : `Chỉ xem máy ${label.toLocaleLowerCase('vi-VN')}`}
            onClick={() => onFilterChange(active ? 'all' : key)}
          >
            <Icon size={16} weight="fill" aria-hidden="true" />
            <span>{label}</span>
            <span className="ws-alert-filter__count">{count}</span>
          </button>
        )
      })}
    </div>
  )
}
