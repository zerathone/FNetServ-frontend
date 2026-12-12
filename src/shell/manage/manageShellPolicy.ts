// task manage-shell — MANIFEST khóa/ẩn của chế độ `manage` (ARCHITECT/DESIGN_DISPLAY_SHELL_MANAGE.md §5.2 + §6; hợp đồng §14 mục 7).
//
// ⚠ KHÓA = GIAO DIỆN, KHÔNG PHẢI RANH GIỚI BẢO MẬT. Token của cửa sổ là quyền thật của admin; ai gọi thẳng REST bằng token vẫn
//   không bị manifest này cản (ranh giới thật là phía server, D3 — chưa làm). Mục đích duy nhất: không đưa cho người dùng
//   thứ chưa sẵn sàng/chưa kiểm. KHÔNG dùng ổ khóa thay cho phân quyền nhân viên.
//
// Ba trạng thái: `open` (mặc định, kể cả khi không có trong bảng) · `locked` (thấy, có ổ khóa, không vào) · `hidden` (không thấy).
// Manifest CHỈ có hiệu lực khi `window.fnetShell.mode === 'manage'`; trình duyệt thường / mode `report` / (sau này) Electron đầy
// đủ ⇒ `gateOf` luôn trả `open` ⇒ cùng một bundle, khác host, mở khóa mà không phải sửa danh sách.
//
// Mọi điểm cắm (route table, SettingsPage, ClientRuntimeSection, search index) CHỈ gọi `gateOf(...)`, không rải `if (mode === 'manage')`.

import { isManageMode } from '../fnetShell'

export type Gate = 'open' | 'locked' | 'hidden'

/** Route (đã chuẩn hoá, không query). Khoá kết thúc bằng `/*` khớp mọi đường dẫn con. Không có trong bảng ⇒ open. */
export const ROUTE_GATES: Readonly<Record<string, Gate>> = {
  '/staff-roles': 'locked',
  '/inventory': 'locked',
  '/combos': 'locked',
  '/online-booking/settings': 'locked',
  '/workstations': 'locked',
  '/notification-settings': 'locked',
  '/ui-catalog': 'locked',
  // Cả nhóm Nhật ký (mg-log): tắt hẳn, không ổ khóa.
  '/logs/*': 'hidden',
}

/** Tab của trang Cài đặt, theo `SettingsSection`. */
export const SETTINGS_TABS: Readonly<Record<string, Gate>> = {
  orders: 'locked',
  shift: 'locked',
  wsmap: 'locked',
}

/** Khối trong tab, theo anchor (id phần tử bỏ tiền tố `setting-`). */
export const SETTINGS_BLOCKS: Readonly<Record<string, Gate>> = {
  'roles-feature': 'locked',
  'chat-channel': 'locked',
  'remote-control': 'locked',
}

/** Công tắc trong form, khoá dạng `<khối>.<trường>`. Công tắc khoá ⇒ `disabled` và KHÔNG được đưa vào patch khi lưu. */
export const SETTINGS_FIELDS: Readonly<Record<string, Gate>> = {
  'client-runtime.hubWeb': 'locked',
  'client-runtime.ipStrict': 'locked',
}

export type GateKind = 'route' | 'settingsTab' | 'settingsBlock' | 'settingsField'

function routeGate(path: string): Gate {
  const exact = ROUTE_GATES[path]
  if (exact) return exact
  for (const [key, gate] of Object.entries(ROUTE_GATES)) {
    if (key.endsWith('/*') && path.startsWith(key.slice(0, -1))) return gate
  }
  return 'open'
}

/** Trạng thái của một đích. Ngoài mode `manage` luôn `open`. `route` nhận đường dẫn thường hoặc có `?query`. */
export function gateOf(kind: GateKind, id: string): Gate {
  if (!isManageMode()) return 'open'
  switch (kind) {
    case 'route': {
      const path = id.split(/[?#]/, 1)[0].toLowerCase()
      return routeGate(path.length > 1 ? path.replace(/\/+$/, '') : path)
    }
    case 'settingsTab':
      return SETTINGS_TABS[id] ?? 'open'
    case 'settingsBlock':
      return SETTINGS_BLOCKS[id] ?? 'open'
    case 'settingsField':
      return SETTINGS_FIELDS[id] ?? 'open'
  }
}

/** Chữ hiển thị chung cho mọi nơi báo khóa. */
export const LOCKED_HINT = 'Chỉ mở ở bản đầy đủ (Electron)'
