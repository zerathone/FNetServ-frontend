import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Button, type ButtonVariant } from './Button'

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string
  icon: ReactNode
  variant?: ButtonVariant
  loading?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', loading = false, disabled, className = '', ...props },
  ref,
) {
  return (
    <Button
      ref={ref}
      variant={variant}
      disabled={disabled || loading}
      className={`ds-icon-button ${className}`.trim()}
      aria-label={label}
      title={label}
      {...props}
    >
      {loading ? <span className="ds-spinner" aria-hidden="true" /> : <span aria-hidden="true">{icon}</span>}
    </Button>
  )
})
