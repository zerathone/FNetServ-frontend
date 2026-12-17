import { ShieldCheckered } from '@phosphor-icons/react'
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Button, type ButtonVariant } from './Button'
import { isNoRightDisabled, isNoRightShield } from './noRight'

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string
  icon: ReactNode
  variant?: ButtonVariant
  loading?: boolean
  /** Thiếu quyền ⇒ disabled; Bảng điều khiển: thêm khiên nhỏ ở góc, vẫn nổi. Xem ./noRight.ts. */
  noRight?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', loading = false, disabled, noRight, className = '', ...props },
  ref,
) {
  // Không truyền `noRight` xuống Button: nút icon giữ nguyên biểu tượng thao tác, khiên chỉ là huy hiệu ở góc.
  const shield = isNoRightShield(noRight)
  return (
    <Button
      ref={ref}
      variant={variant}
      disabled={disabled || loading || isNoRightDisabled(noRight)}
      className={`ds-icon-button ${shield ? 'ds-icon-button--no-right' : ''} ${className}`.trim()}
      aria-label={label}
      title={label}
      data-no-right={shield ? 'true' : undefined}
      {...props}
    >
      {loading ? <span className="ds-spinner" aria-hidden="true" /> : <span aria-hidden="true">{icon}</span>}
      {shield ? (
        <span className="ds-icon-button__shield" aria-hidden="true">
          <ShieldCheckered size={11} weight="fill" />
        </span>
      ) : null}
    </Button>
  )
})
