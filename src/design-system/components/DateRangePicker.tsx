import { ArrowRight, CalendarBlank, CaretDown, CaretLeft, CaretRight, X } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'

type DateRangePickerProps = {
  fromDate: string
  toDate: string
  onFromDateChange: (value: string) => void
  onToDateChange: (value: string) => void
  label?: string
  className?: string
  /**
   * Chọn thêm giờ:phút ('HH:mm', 24h) cho hai đầu khoảng: truyền ĐỦ cả 4 prop dưới đây thì ô hiện "dd/mm/yyyy HH:mm" và
   * popup có hàng chọn giờ ở chân. Không truyền ⇒ chỉ chọn ngày như cũ.
   */
  fromTime?: string
  toTime?: string
  onFromTimeChange?: (value: string) => void
  onToTimeChange?: (value: string) => void
  /** Preset shortcuts giống Ant Design RangePicker. Mặc định: Hôm nay, Hôm qua, 7 ngày, 30 ngày, Tháng này, Tháng trước */
  presets?: Array<{ label: string; value: () => [string, string] }>
}

type RangeBoundary = 'start' | 'end'

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

function parseDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return year && month && day ? new Date(year, month - 1, day) : undefined
}

function dateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1)
}

function addDays(date: Date, amount: number) {
  const d = new Date(date)
  d.setDate(d.getDate() + amount)
  return d
}

function buildMonthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const firstWeekday = (first.getDay() + 6) % 7
  const gridStart = new Date(month.getFullYear(), month.getMonth(), 1 - firstWeekday)

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart)
    date.setDate(gridStart.getDate() + index)
    return date
  })
}

function formatMonth(month: Date) {
  return `Tháng ${month.getMonth() + 1} ${month.getFullYear()}`
}

function formatValue(value: string, placeholder: string) {
  const date = parseDate(value)
  return date ? date.toLocaleDateString('vi-VN') : placeholder
}

const pad2 = (n: number) => String(n).padStart(2, '0')

type TimeSide = 'from' | 'to'
type TimePart = 'hour' | 'minute'
type ActiveTimeTarget = { side: TimeSide; part: TimePart }

function parseTimeParts(value: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  return {
    hour: match ? Math.min(23, Number(match[1])) : 0,
    minute: match ? Math.min(59, Number(match[2])) : 0,
  }
}

/** Hai nút mở bảng chọn giờ (00–23) + phút (00–59) theo dạng lưới inline bên dưới. */
function TimeField({
  label,
  value,
  activePart,
  onToggle,
}: {
  label: string
  value: string
  activePart: TimePart | null
  onToggle: (part: TimePart) => void
}) {
  const { hour, minute } = parseTimeParts(value)
  return (
    <span className="ds-date-range__time">
      <span className="ds-date-range__time-label">{label}</span>
      <button
        type="button"
        className={`ds-date-range__time-trigger${activePart === 'hour' ? ' is-active' : ''}`}
        aria-label={`${label} — giờ`}
        aria-expanded={activePart === 'hour'}
        onClick={() => onToggle('hour')}
      >
        <span>{pad2(hour)}</span>
        <CaretDown className="ds-date-range__time-caret" size={12} weight="bold" aria-hidden="true" />
      </button>
      <span className="ds-date-range__time-colon" aria-hidden="true">:</span>
      <button
        type="button"
        className={`ds-date-range__time-trigger${activePart === 'minute' ? ' is-active' : ''}`}
        aria-label={`${label} — phút`}
        aria-expanded={activePart === 'minute'}
        onClick={() => onToggle('minute')}
      >
        <span>{pad2(minute)}</span>
        <CaretDown className="ds-date-range__time-caret" size={12} weight="bold" aria-hidden="true" />
      </button>
    </span>
  )
}

function getTodayValue() {
  const today = new Date()
  return dateValue(today)
}

/** Preset mặc định — giống pattern Ant Design RangePicker presets */
const DEFAULT_PRESETS: DateRangePickerProps['presets'] = [
  {
    label: 'Hôm nay',
    value: () => {
      const today = getTodayValue()
      return [today, today]
    },
  },
  {
    label: 'Hôm qua',
    value: () => {
      const v = dateValue(addDays(new Date(), -1))
      return [v, v]
    },
  },
  {
    label: '7 ngày qua',
    value: () => [dateValue(addDays(new Date(), -6)), getTodayValue()],
  },
  {
    label: '30 ngày qua',
    value: () => [dateValue(addDays(new Date(), -29)), getTodayValue()],
  },
  {
    label: 'Tháng này',
    value: () => {
      const now = new Date()
      const start = new Date(now.getFullYear(), now.getMonth(), 1)
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      return [dateValue(start), dateValue(end)]
    },
  },
  {
    label: 'Tháng trước',
    value: () => {
      const now = new Date()
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      const end = new Date(now.getFullYear(), now.getMonth(), 0)
      return [dateValue(start), dateValue(end)]
    },
  },
]

/** A single popup calendar that selects a start and end date as one range.
 *  Hỗ trợ Ant Design-style preset shortcuts và hover preview của range trước khi confirm.
 */
export function DateRangePicker({
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  label = 'Khoảng thời gian',
  className = '',
  presets = DEFAULT_PRESETS,
  fromTime = '00:00',
  toTime = '23:59',
  onFromTimeChange,
  onToTimeChange,
}: DateRangePickerProps) {
  const showTime = onFromTimeChange !== undefined && onToTimeChange !== undefined
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [boundary, setBoundary] = useState<RangeBoundary>('start')
  const [draftFromDate, setDraftFromDate] = useState<string | undefined>()
  const [draftToDate, setDraftToDate] = useState<string | undefined>()
  /** Ngày đang hover — dùng để preview range trước khi confirm (Ant Design pattern) */
  const [hoverDate, setHoverDate] = useState<string | undefined>()
  const [activeTime, setActiveTime] = useState<ActiveTimeTarget | null>(null)
  const [viewMonth, setViewMonth] = useState(() => {
    const start = parseDate(fromDate) ?? new Date()
    return new Date(start.getFullYear(), start.getMonth(), 1)
  })

  useEffect(() => {
    if (!open) return

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setActiveTime(null)
        setOpen(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (activeTime) {
        setActiveTime(null)
        return
      }
      setOpen(false)
    }

    document.addEventListener('mousedown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, activeTime])

  const openPicker = (nextBoundary: RangeBoundary) => {
    const selectedValue = nextBoundary === 'start' ? fromDate : toDate
    const selectedDate = parseDate(selectedValue)
    if (selectedDate) setViewMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1))
    setBoundary(nextBoundary)
    setOpen(true)
  }

  const selectDate = (selectedDate: Date) => {
    const selectedValue = dateValue(selectedDate)
    const selectedFromDate = draftFromDate ?? fromDate

    if (boundary === 'start') {
      setDraftFromDate(selectedValue)
      setDraftToDate('')
      setBoundary('end')
      return
    }

    if (!selectedFromDate) {
      setDraftFromDate(selectedValue)
      setDraftToDate('')
      return
    }

    if (selectedValue >= selectedFromDate) {
      onFromDateChange(selectedFromDate)
      onToDateChange(selectedValue)
    } else {
      onFromDateChange(selectedValue)
      onToDateChange(selectedFromDate)
    }
    setDraftFromDate(undefined)
    setDraftToDate(undefined)
    setHoverDate(undefined)
    setActiveTime(null)
    setOpen(false)
  }

  /** Chọn nhanh qua preset — giống Ant Design RangePicker presets */
  const selectPreset = (preset: NonNullable<DateRangePickerProps['presets']>[number]) => {
    const [start, end] = preset.value()
    onFromDateChange(start)
    onToDateChange(end)
    setDraftFromDate(undefined)
    setDraftToDate(undefined)
    setHoverDate(undefined)
    setActiveTime(null)
    setOpen(false)
  }

  const toggleTimeTarget = (side: TimeSide, part: TimePart) => {
    setActiveTime((current) =>
      current && current.side === side && current.part === part ? null : { side, part },
    )
  }

  const clear = () => {
    onFromDateChange('')
    onToDateChange('')
    setDraftFromDate(undefined)
    setDraftToDate(undefined)
    setHoverDate(undefined)
    setBoundary('start')
  }

  const visibleFromDate = open && draftFromDate !== undefined ? draftFromDate : fromDate
  const visibleToDate = open && draftToDate !== undefined ? draftToDate : toDate
  const endMonth = addMonths(viewMonth, 1)
  const months = [viewMonth, endMonth]

  // Hover preview — giống Ant Design RangePicker:
  // - Đang chọn start: hoverDate hiện tại = previewFrom, toDate không đổi
  // - Đang chọn end:   previewFrom/previewTo tính từ anchor ↔ hover (tự đảo chiều nếu hover trước anchor)
  const anchorDate = draftFromDate ?? fromDate
  const previewFrom =
    boundary === 'start' && hoverDate
      ? hoverDate
      : boundary === 'end' && hoverDate
        ? hoverDate >= anchorDate ? anchorDate : hoverDate
        : visibleFromDate
  const previewTo =
    boundary === 'end' && hoverDate
      ? hoverDate >= anchorDate ? hoverDate : anchorDate
      : visibleToDate

  return (
    <div ref={rootRef} className={`ds-date-range${showTime ? ' ds-date-range--time' : ''} ${className}`.trim()}>
      <div className="ds-date-range__control" role="group" aria-label={label}>
        <CalendarBlank className="ds-date-range__calendar" size={18} weight="bold" aria-hidden="true" />
        <button
          type="button"
          className={`ds-date-range__value${open && boundary === 'start' ? ' is-active' : ''}`}
          aria-label="Ngày bắt đầu"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => openPicker('start')}
        >
          {formatValue(previewFrom, 'Từ ngày')}
          {showTime && previewFrom ? ` ${fromTime}` : ''}
        </button>
        <ArrowRight className="ds-date-range__separator" size={16} weight="bold" aria-hidden="true" />
        <button
          type="button"
          className={`ds-date-range__value${open && boundary === 'end' ? ' is-active' : ''}`}
          aria-label="Ngày kết thúc"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => openPicker('end')}
        >
          {formatValue(previewTo, 'Đến ngày')}
          {showTime && previewTo ? ` ${toTime}` : ''}
        </button>
        {visibleFromDate || visibleToDate ? (
          <button type="button" className="ds-date-range__clear" aria-label="Xóa khoảng ngày" title="Xóa khoảng ngày" onClick={clear}>
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="ds-date-range__popover" role="dialog" aria-label="Chọn khoảng ngày">
          <header className="ds-date-range__header">
            <button type="button" className="ds-date-range__navigate" aria-label="Tháng trước" onClick={() => setViewMonth((month) => addMonths(month, -1))}>
              <CaretLeft size={18} weight="bold" aria-hidden="true" />
            </button>
            <div className="ds-date-range__month-titles">
              {months.map((month) => <strong key={month.toISOString()}>{formatMonth(month)}</strong>)}
            </div>
            <button type="button" className="ds-date-range__navigate" aria-label="Tháng sau" onClick={() => setViewMonth((month) => addMonths(month, 1))}>
              <CaretRight size={18} weight="bold" aria-hidden="true" />
            </button>
          </header>

          <div className="ds-date-range__months">
            {months.map((month) => (
              <section key={month.toISOString()} className="ds-date-range__month" aria-label={formatMonth(month)}>
                <div className="ds-date-range__weekdays">
                  {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
                </div>
                <div className="ds-date-range__days">
                  {buildMonthDays(month).map((date) => {
                    const value = dateValue(date)
                    const isStart = value === previewFrom
                    const isEnd = value === previewTo
                    const isInRange = Boolean(previewFrom && previewTo && value > previewFrom && value < previewTo)
                    const isOutsideMonth = date.getMonth() !== month.getMonth()
                    const isToday = value === getTodayValue()
                    const classes = [
                      'ds-date-range__day',
                      isOutsideMonth ? 'is-outside' : '',
                      isInRange ? 'is-in-range' : '',
                      isStart ? 'is-range-start' : '',
                      isEnd ? 'is-range-end' : '',
                      isToday ? 'is-today' : '',
                    ].filter(Boolean).join(' ')

                    return (
                      <button
                        key={value}
                        type="button"
                        className={classes}
                        aria-label={date.toLocaleDateString('vi-VN')}
                        aria-pressed={isStart || isEnd}
                        onClick={() => selectDate(date)}
                        onMouseEnter={() => setHoverDate(value)}
                        onMouseLeave={() => setHoverDate(undefined)}
                      >
                        {date.getDate()}
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>

          {showTime ? (
            <div className="ds-date-range__times">
              <div className="ds-date-range__times-row">
                <TimeField
                  label="Từ giờ"
                  value={fromTime}
                  activePart={activeTime?.side === 'from' ? activeTime.part : null}
                  onToggle={(part) => toggleTimeTarget('from', part)}
                />
                <TimeField
                  label="Đến giờ"
                  value={toTime}
                  activePart={activeTime?.side === 'to' ? activeTime.part : null}
                  onToggle={(part) => toggleTimeTarget('to', part)}
                />
              </div>

              {activeTime ? (() => {
                const isFrom = activeTime.side === 'from'
                const isHour = activeTime.part === 'hour'
                const targetLabel = isFrom ? 'Từ giờ' : 'Đến giờ'
                const { hour, minute } = parseTimeParts(isFrom ? fromTime : toTime)
                const currentValue = isHour ? hour : minute
                const optionCount = isHour ? 24 : 60
                const onChangeTime = isFrom ? onFromTimeChange : onToTimeChange
                return (
                  <div
                    className="ds-date-range__time-panel"
                    role="group"
                    aria-label={`${targetLabel} — ${isHour ? 'chọn giờ' : 'chọn phút'}`}
                  >
                    <div
                      className={`ds-date-range__time-grid ${
                        isHour ? 'ds-date-range__time-grid--hours' : 'ds-date-range__time-grid--minutes'
                      }`}
                    >
                      {Array.from({ length: optionCount }, (_, num) => {
                        const isSelected = num === currentValue
                        return (
                          <button
                            key={num}
                            type="button"
                            className={`ds-date-range__time-option${isSelected ? ' is-selected' : ''}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              const next = isHour ? `${pad2(num)}:${pad2(minute)}` : `${pad2(hour)}:${pad2(num)}`
                              onChangeTime?.(next)
                              setActiveTime(null)
                            }}
                          >
                            {pad2(num)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })() : null}
            </div>
          ) : null}

          {presets && presets.length > 0 && (
            <div className="ds-date-range__presets">
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="ds-date-range__preset"
                  onClick={() => selectPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
