import type { ReactNode } from 'react'
import { CaretDown } from '@phosphor-icons/react'

// task sound-web S3: tách nguyên văn từ NotificationSettingsPage.tsx để thẻ "Âm thanh" (SoundSettingsCard) dùng chung khung
// mà không import vòng với trang. Kiểu dáng ở notification-settings.css (trang đã nạp).
export function SettingsCard({
  icon,
  title,
  hint,
  badge,
  control,
  expanded,
  onToggleExpanded,
  dimmed = false,
  children,
}: {
  icon: ReactNode
  title: string
  hint: string
  badge?: ReactNode
  control: ReactNode
  expanded: boolean
  onToggleExpanded: () => void
  dimmed?: boolean
  children: ReactNode
}) {
  return (
    <section className={`notif-settings-card${dimmed ? ' is-dimmed' : ''}`}>
      <header className="notif-settings-card__header">
        <span className="notif-settings-card__icon" aria-hidden="true">
          {icon}
        </span>
        <span className="notif-settings-card__copy">
          <strong>{title}</strong>
          <small>{hint}</small>
        </span>
        {badge}
        {control}
        <button
          type="button"
          className={`notif-settings-card__chevron${expanded ? ' is-open' : ''}`}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Thu gọn' : 'Mở rộng'} ${title}`}
          onClick={onToggleExpanded}
        >
          <CaretDown size={18} weight="bold" aria-hidden="true" />
        </button>
      </header>
      {expanded ? <div className="notif-settings-card__body">{children}</div> : null}
    </section>
  )
}
