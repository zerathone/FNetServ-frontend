import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'

type MoneyInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'inputMode' | 'value' | 'onChange'
> & {
  /** Tên trường. Khi có `icon`, nhãn chỉ còn cho trình đọc màn hình; chữ hiển thị là `placeholder`. */
  label: string
  /** Có icon: render dạng input group (icon ở ô tiền tố bên trái) thay vì nhãn chữ phía trên. */
  icon?: ReactNode
  value: number | null
  onChange: (value: number | null) => void
  hint?: string
  error?: string
  currency?: string
  allowNegative?: boolean
  /** Giá trị đã sửa mà chưa lưu: tô nền ô nhập cho tới khi lưu (hoặc hoàn tác). */
  dirty?: boolean
}

const formatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })

function toDisplay(value: number | null) {
  return value === null ? '' : formatter.format(value)
}

export function MoneyInput({
  label,
  icon,
  value,
  onChange,
  hint,
  error,
  currency = 'đ',
  allowNegative = false,
  dirty = false,
  id,
  className = '',
  ...props
}: MoneyInputProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const messageId = `${inputId}-message`
  const [display, setDisplay] = useState(() => toDisplay(value))
  const inputRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    if (props.autoFocus && !props.disabled) inputRef.current?.focus()
  }, [props.autoFocus, props.disabled])

  useEffect(() => {
    setDisplay(toDisplay(value))
  }, [value])

  return (
    <label className={`ds-field ${className}`}>
      {icon ? (
        <span className="ds-visually-hidden">{label}</span>
      ) : (
        <span className="ds-field__label">{label}</span>
      )}
      <span
        className={`ds-money-input${icon ? ' ds-money-input--prefixed' : ''}${error ? ' ds-money-input--error' : ''}${dirty ? ' is-changed' : ''}`}
      >
        {icon ? (
          <span className="ds-money-input__prefix" aria-hidden="true" title={label}>
            {icon}
          </span>
        ) : null}
        <input
          {...props}
          ref={inputRef}
          id={inputId}
          className="ds-money-input__control"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={display}
          aria-invalid={Boolean(error)}
          aria-describedby={hint || error ? messageId : undefined}
          onChange={(event) => {
            const retainFocus = props.autoFocus && document.activeElement === event.currentTarget
            const raw = event.target.value
            const digits = raw.replace(/\D/g, '')
            const negative = allowNegative && raw.trimStart().startsWith('-')
            const nextValue = digits ? Number(digits) * (negative ? -1 : 1) : null
            setDisplay(nextValue === null ? '' : formatter.format(nextValue))
            onChange(nextValue)

            if (retainFocus) {
              window.requestAnimationFrame(() => inputRef.current?.focus())
            }
          }}
        />
        <span aria-hidden="true">{currency}</span>
      </span>
      {error || hint ? (
        <span
          id={messageId}
          className={error ? 'ds-field__error' : 'ds-field__hint'}
        >
          {error ?? hint}
        </span>
      ) : null}
    </label>
  )
}
