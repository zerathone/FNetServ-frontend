import type { ReactNode } from 'react'

type AlertTone = 'info' | 'warning' | 'danger' | 'success'

const icons: Record<AlertTone, string> = {
  info: 'i',
  warning: '!',
  danger: '×',
  success: '✓',
}

export function InlineAlert({
  tone = 'info',
  children,
  icon,
}: {
  tone?: AlertTone
  children: ReactNode
  /** Thay ký tự mặc định theo `tone` (vd icon khiên cho thông báo thiếu quyền). */
  icon?: ReactNode
}) {
  return (
    <div className={`ds-alert ds-alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="ds-alert__icon" aria-hidden="true">
        {icon ?? icons[tone]}
      </span>
      <div>{children}</div>
    </div>
  )
}
