import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Chọn MỘT tháng — cùng giao diện/popup với `DatePicker` (dùng chung class `ds-date-picker__*`)
 * để thay `<input type="month">` của trình duyệt. Giá trị trao đổi: 'YYYY-MM', rỗng = chưa chọn.
 * Popup render qua portal (position: fixed) nên không bị vùng overflow cắt.
 */
export type MonthPickerProps = {
  value: string
  onChange: (value: string) => void
  /** 'YYYY-MM' — tháng nhỏ nhất được chọn (bao gồm). */
  min?: string
  /** 'YYYY-MM' — tháng lớn nhất được chọn (bao gồm). */
  max?: string
  placeholder?: string
  disabled?: boolean
  id?: string
  className?: string
  'aria-label'?: string
}

const POPOVER_WIDTH = 288
const POPOVER_HEIGHT_ESTIMATE = 250

const pad = (n: number) => String(n).padStart(2, '0')

function parseYM(value: string): { year: number; month: number } | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  return month >= 1 && month <= 12 ? { year, month } : undefined
}

export function MonthPicker({
  value,
  onChange,
  min,
  max,
  placeholder = 'Chọn tháng',
  disabled = false,
  id,
  className = '',
  'aria-label': ariaLabel,
}: MonthPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(() => parseYM(value)?.year ?? new Date().getFullYear())
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)

  const selected = parseYM(value)
  const now = new Date()
  const thisMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  const isDisabledMonth = (ym: string) =>
    (min !== undefined && min !== '' && ym < min) || (max !== undefined && max !== '' && ym > max)
  const minYear = min ? parseYM(min)?.year : undefined
  const maxYear = max ? parseYM(max)?.year : undefined

  const openPopover = () => {
    if (disabled) return
    setViewYear(parseYM(value)?.year ?? now.getFullYear())
    setOpen(true)
  }
  const close = () => setOpen(false)

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      const height = popoverRef.current?.offsetHeight ?? POPOVER_HEIGHT_ESTIMATE
      const below = rect.bottom + 6
      const top = below + height > window.innerHeight && rect.top - 6 - height > 0 ? rect.top - 6 - height : below
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - POPOVER_WIDTH - 8))
      setPosition({ top, left })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  const pick = (ym: string) => {
    if (isDisabledMonth(ym)) return
    onChange(ym)
    close()
  }

  return (
    <div ref={rootRef} className={`ds-date-picker ${className}`.trim()}>
      <button
        id={id}
        type="button"
        className={`ds-date-picker__control ds-date-picker__control--button${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : openPopover())}
      >
        <span className={`ds-date-picker__value${selected ? '' : ' is-placeholder'}`}>
          {selected ? `Tháng ${pad(selected.month)}/${selected.year}` : placeholder}
        </span>
        <CalendarBlank className="ds-date-picker__icon" size={18} weight="bold" aria-hidden="true" />
      </button>

      {open
        ? createPortal(
            <div
              ref={popoverRef}
              className="ds-date-picker__popover"
              role="dialog"
              aria-label="Chọn tháng"
              style={{ top: position?.top ?? -9999, left: position?.left ?? -9999, width: POPOVER_WIDTH }}
              onMouseDown={(event) => event.preventDefault()}
            >
              <header className="ds-date-picker__header">
                <button
                  type="button"
                  className="ds-date-picker__nav"
                  aria-label="Năm trước"
                  disabled={minYear !== undefined && viewYear <= minYear}
                  onClick={() => setViewYear((year) => year - 1)}
                >
                  <CaretLeft size={14} weight="bold" aria-hidden="true" />
                </button>
                <span />
                <span className="ds-date-picker__title ds-date-picker__title--static">Năm {viewYear}</span>
                <span />
                <button
                  type="button"
                  className="ds-date-picker__nav"
                  aria-label="Năm sau"
                  disabled={maxYear !== undefined && viewYear >= maxYear}
                  onClick={() => setViewYear((year) => year + 1)}
                >
                  <CaretRight size={14} weight="bold" aria-hidden="true" />
                </button>
              </header>

              <div className="ds-date-picker__months">
                {Array.from({ length: 12 }, (_, index) => {
                  const ym = `${viewYear}-${pad(index + 1)}`
                  const isSelected = ym === value
                  return (
                    <button
                      key={ym}
                      type="button"
                      className={`ds-date-picker__month${isSelected ? ' is-selected' : ''}`}
                      disabled={isDisabledMonth(ym)}
                      aria-pressed={isSelected}
                      onClick={() => pick(ym)}
                    >
                      {`Tháng ${index + 1}`}
                    </button>
                  )
                })}
              </div>

              <footer className="ds-date-picker__footer">
                <button
                  type="button"
                  className="ds-date-picker__today"
                  disabled={isDisabledMonth(thisMonth)}
                  onClick={() => pick(thisMonth)}
                >
                  Tháng này
                </button>
              </footer>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
