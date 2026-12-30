// 2 nút vuông chỉ icon dính liền kiểu segmented: Tất cả (mọi mục) | Thu gọn (chỉ mục dùng được). CSS: `.workspace-scope*` trong App.css.

import { Asterisk, ListChecks } from '@phosphor-icons/react'
import type { MenuScope } from './useMenuScope'

const OPTIONS = [
  {
    id: 'all',
    label: 'Tất cả',
    icon: <Asterisk size={13} weight="bold" />,
    hint: 'Tất cả: hiện mọi mục; mục chưa đủ quyền hoặc bị khóa hiện mờ, không bấm được',
  },
  {
    id: 'available',
    label: 'Thu gọn',
    icon: <ListChecks size={13} weight="bold" />,
    hint: 'Thu gọn: chỉ hiện mục tài khoản có quyền và không bị ẩn hay khóa ở cửa sổ hiển thị',
  },
] as const

export function MenuScopeSwitch({ scope, onChange }: { scope: MenuScope; onChange: (next: MenuScope) => void }) {
  return (
    <div className="workspace-scope" role="group" aria-label="Hiển thị menu">
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={scope === option.id}
          aria-label={option.label}
          title={option.hint}
          className={scope === option.id ? 'workspace-scope__btn workspace-scope__btn--active' : 'workspace-scope__btn'}
          onClick={() => onChange(option.id)}
        >
          <span aria-hidden="true">{option.icon}</span>
        </button>
      ))}
    </div>
  )
}
