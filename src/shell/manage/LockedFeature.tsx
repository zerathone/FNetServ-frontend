// task manage-shell — thể hiện "khóa" của chế độ `manage` (design §5.4). Khóa là UI, không phải bảo mật (xem manageShellPolicy.ts).
// Các component ở đây KHÔNG gọi API; nơi dùng phải KHÔNG mount trang/khối gốc khi bị khóa (đó là cách bảo đảm "trang khóa không gọi API").

import type { ReactNode } from 'react'
import { Lock } from '@phosphor-icons/react'
import { gateOf, LOCKED_HINT } from './manageShellPolicy'

/** Ổ khóa nhỏ đi kèm nhãn (sidebar, tab, công tắc, kết quả tìm kiếm). Có nhãn đọc cho trình đọc màn hình. */
export function LockBadge({ size = 14 }: { size?: number }) {
  return (
    <span className="manage-lock-badge" role="img" aria-label={LOCKED_HINT} title={LOCKED_HINT}>
      <Lock size={size} weight="fill" aria-hidden="true" />
    </span>
  )
}

/** Màn thay cho cả một trang bị khóa — nằm trong khung shell (topbar + sidebar còn nguyên), KHÔNG redirect. */
export function LockedFeature({ title, heading: Heading = 'h1' }: { title: string; heading?: 'h1' | 'h2' }) {
  return (
    <section className="manage-locked" aria-labelledby="manage-locked-title">
      <span className="manage-locked__icon" aria-hidden="true">
        <Lock size={44} weight="duotone" />
      </span>
      <Heading id="manage-locked-title" className="manage-locked__title">
        {title}
      </Heading>
      <p className="manage-locked__text">
        Tính năng này chưa mở trong cửa sổ Quản lý. {LOCKED_HINT}.
      </p>
    </section>
  )
}

/** Thẻ thu gọn thay cho một khối bị khóa trong trang (giữ id `setting-<anchor>` để liên kết/tìm kiếm vẫn cuộn tới). */
export function LockedBlock({ anchor, title, parentHasId = false }: { anchor: string; title: string; parentHasId?: boolean }) {
  return (
    <section
      id={parentHasId ? undefined : `setting-${anchor}`}
      className="settings-section settings-section--compact manage-locked-block"
      aria-label={`${title} (đã khóa)`}
    >
      <header className="manage-locked-block__head">
        <span className="manage-locked-block__icon" aria-hidden="true">
          <Lock size={20} weight="duotone" />
        </span>
        <div>
          <h2>{title}</h2>
          <p>{LOCKED_HINT}.</p>
        </div>
      </header>
    </section>
  )
}

/**
 * Bọc một khối của trang Cài đặt: `open` ⇒ dựng `children`; `locked` ⇒ thẻ thu gọn (children KHÔNG được mount ⇒ không query);
 * `hidden` ⇒ không dựng gì. Ngoài mode `manage` luôn `open` ⇒ trả đúng `children` như cũ.
 */
export function GatedBlock({
  anchor,
  title,
  children,
  parentHasId = false,
}: {
  anchor: string
  title: string
  children: ReactNode
  /** Nơi dùng đã tự bọc phần tử `id="setting-<anchor>"` (tránh trùng id). */
  parentHasId?: boolean
}) {
  const gate = gateOf('settingsBlock', anchor)
  if (gate === 'hidden') return null
  if (gate === 'locked') return <LockedBlock anchor={anchor} title={title} parentHasId={parentHasId} />
  return <>{children}</>
}
