// task report-shell — trạng thái thu gọn / mở ngăn kéo của sidebar trong chế độ `report`.
// Là store riêng (không dùng localStorage — hợp đồng mục 9.7) vì nút mở menu (thanh trên) và class của khung nằm ở
// ReportShellApp, còn sidebar nằm trong BrowserRouter: hai bên không chung cây component.

import { create } from 'zustand'

type ShellNavState = {
  /** Sidebar thu gọn (chỉ icon) — chỉ có nghĩa ở cửa sổ rộng > 900 px. */
  collapsed: boolean
  /** Ngăn kéo sidebar đang mở — chỉ có nghĩa ở cửa sổ hẹp ≤ 900 px. */
  mobileOpen: boolean
  /** Probe REST đã xong (ReportShellSession set) — sidebar chỉ gọi request phụ (tên phòng máy) sau mốc này, không bắn trước `ready()`. */
  probeOk: boolean
  setProbeOk: (ok: boolean) => void
  toggleCollapsed: () => void
  toggleMobile: () => void
  closeMobile: () => void
}

export const useShellNavStore = create<ShellNavState>((set) => ({
  collapsed: false,
  mobileOpen: false,
  probeOk: false,
  setProbeOk: (ok) => set({ probeOk: ok }),
  toggleCollapsed: () => set((state) => ({ collapsed: !state.collapsed })),
  toggleMobile: () => set((state) => ({ mobileOpen: !state.mobileOpen })),
  closeMobile: () => set({ mobileOpen: false }),
}))
