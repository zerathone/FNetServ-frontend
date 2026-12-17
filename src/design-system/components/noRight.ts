// task control-panel (2026-12-17) — "thiếu quyền" cho Button/IconButton.
//
// `noRight` (prop của Button/IconButton) = tài khoản này chưa đủ quyền cho thao tác của nút:
//   · MỌI nơi: nút bị disabled (bấm không có tác dụng, không gọi server, không ra toast forbidden).
//   · Riêng Bảng điều khiển (DisplayShell mode `manage`): thêm khiên ShieldCheckered màu warning, vẫn rõ nét dù nút mờ
//     (user chốt lại 2026-12-17: nút có khiên = disabled, khiên vẫn nổi; trước đó từng để không disabled).
//   · Server vẫn là nơi chặn thật (strictRbac → 403 RBAC_DENIED) phòng khi gọi bằng đường khác.
//
// File này tách riêng (không import component) để Button.tsx không tạo vòng import với components/NoRight.tsx.

import { isManageMode } from '../../shell/fnetShell'

export const NO_RIGHT_HINT = 'Chưa có quyền'

/** Hiện khiên trên nút (chỉ trong Bảng điều khiển). */
export function isNoRightShield(noRight: boolean | undefined): boolean {
  return Boolean(noRight) && isManageMode()
}

/** `noRight` ⇒ nút disabled (mọi nơi). */
export function isNoRightDisabled(noRight: boolean | undefined): boolean {
  return Boolean(noRight)
}
