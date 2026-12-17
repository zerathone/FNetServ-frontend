// task control-panel (2026-12-17) — thể hiện "không đủ quyền" bằng icon khiên (ShieldCheckered).
// Phân biệt với ổ khóa (`LockBadge`, manage/LockedFeature.tsx): ổ khóa = tính năng CHƯA MỞ ở cửa sổ này; khiên = TÀI KHOẢN này
// chưa đủ quyền. Nút có khiên = disabled (bấm không có tác dụng) nhưng khiên vẫn nổi màu warning (user chốt lại 2026-12-17);
// server vẫn chặn thật bằng 403 RBAC_DENIED nếu gọi đường khác.

import type { ReactNode } from 'react'
import { ShieldCheckered } from '@phosphor-icons/react'
import { InlineAlert } from '../design-system/components'
import { NO_RIGHT_HINT } from '../design-system/components/noRight'

// Hằng dùng chung với Button/IconButton `noRight` (định nghĩa ở design-system/components/noRight.ts để tránh vòng import).
export { NO_RIGHT_HINT }

/** Khiên nhỏ cạnh nhãn (sidebar, tiêu đề khối, nút). */
export function NoRightBadge({ size = 14, title = NO_RIGHT_HINT }: { size?: number; title?: string }) {
  return (
    <span className="no-right-badge" role="img" aria-label={title} title={title} style={{ display: 'inline-flex', flex: '0 0 auto', color: 'var(--color-warning)' }}>
      <ShieldCheckered size={size} weight="fill" aria-hidden="true" />
    </span>
  )
}

/**
 * Màn thay cho cả một trang mà tài khoản không đủ quyền dùng (trang chỉ-admin ở Bảng điều khiển) — nằm trong khung shell, KHÔNG gọi API
 * (nơi dùng KHÔNG mount trang gốc). Dùng lại class `manage-locked*` của manageShell.css, đổi icon thành khiên màu cảnh báo.
 */
export function NoRightPage({ title }: { title: string }) {
  return (
    <section className="manage-locked" aria-labelledby="manage-no-right-title">
      <span className="manage-locked__icon" aria-hidden="true" style={{ color: 'var(--color-warning)' }}>
        <ShieldCheckered size={44} weight="duotone" />
      </span>
      <h1 id="manage-no-right-title" className="manage-locked__title">
        {title}
      </h1>
      <p className="manage-locked__text">{NO_RIGHT_HINT}</p>
    </section>
  )
}

/** Dòng thông báo thiếu quyền (thay `InlineAlert tone="warning"` chữ "!" ở các khối chỉ-admin). */
export function NoRightNotice({ children }: { children: ReactNode }) {
  return (
    <InlineAlert tone="warning" icon={<ShieldCheckered size={22} weight="fill" />}>
      {children}
    </InlineAlert>
  )
}
