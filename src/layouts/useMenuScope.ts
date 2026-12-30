// Bộ lọc menu của vai trò Quản lý / Phân tích — dùng chung cho sidebar bản web đầy đủ (MainLayout) và cửa sổ hiển thị (ManageNav).
//  - `all`: hiện mọi mục áp dụng được; mục tài khoản chưa đủ quyền (hoặc, ở cửa sổ hiển thị, bị khóa) hiện mờ/khóa, không bấm được.
//  - `available`: chỉ mục tài khoản có quyền VÀ cửa sổ hiển thị không ẩn/khóa — tức đúng tập mục dùng được ngay.
// Lựa chọn được nhớ giữa các lần mở (localStorage); mặc định "Thu gọn".

import { useState } from 'react'

export type MenuScope = 'all' | 'available'

const MENU_SCOPE_KEY = 'fnet.menuScope'

function readMenuScope(): MenuScope {
  try {
    return window.localStorage.getItem(MENU_SCOPE_KEY) === 'all' ? 'all' : 'available'
  } catch {
    return 'available'
  }
}

export function useMenuScope(): readonly [MenuScope, (next: MenuScope) => void] {
  const [scope, setScopeState] = useState<MenuScope>(readMenuScope)
  const setScope = (next: MenuScope) => {
    setScopeState(next)
    try {
      window.localStorage.setItem(MENU_SCOPE_KEY, next)
    } catch {
      /* localStorage bị chặn: chỉ mất việc ghi nhớ */
    }
  }
  return [scope, setScope] as const
}
