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

/**
 * task control-panel (2026-12-17): trang CHỈ ADMIN dùng được (khớp menu MFC `g_bAdminRight`: ServerSideDlg.cpp MenuOnOff). Với tài khoản
 * không phải admin (user chốt 2026-12-17): mục menu trái bị LÀM MỜ + khiên màu cảnh báo, KHÔNG bấm để mở trang được; nếu vẫn tới được
 * route (gõ link/tìm kiếm/lệnh từ vỏ) ⇒ màn `NoRightPage` (khiên + câu thông báo), trang gốc KHÔNG mount ⇒ không gọi API, không sửa được gì.
 * ⚠ Khác `ROUTE_GATES`: khóa (ổ khóa) = tính năng chưa mở ở cửa sổ này; khiên = tài khoản chưa đủ quyền.
 * ⚠ Chỉ là lớp giao diện của Bảng điều khiển — web thường đã có AdminRoute; server hard-gate riêng từng endpoint (xem handler).
 */
export const ROUTE_ADMIN_ONLY: ReadonlySet<string> = new Set([
  '/staff-rights', // MFC IDR_STAFFRIGHT = admin; GET + POST /staff/rights: ensureAdminOrLoopback (SystemHandlers.cpp StaffRightsRequestHandler)
  '/anonyms', // MFC IDR_ANONYMOUS_INFO = admin ("Quản lý thông tin khách vãng lai"); trang web trước đây không kiểm quyền gì
])

/** Trang chỉ admin dùng được (theo server) — chỉ có nghĩa ở mode `manage`. Đường dẫn thường hoặc có `?query`. */
export function isAdminOnlyRoute(path: string): boolean {
  if (!isManageMode()) return false
  const clean = path.split(/[?#]/, 1)[0].toLowerCase()
  return ROUTE_ADMIN_ONLY.has(clean.length > 1 ? clean.replace(/\/+$/, '') : clean)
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

/**
 * Trạng thái của một đích. Ngoài mode `manage` luôn `open`. `route` nhận đường dẫn thường hoặc có `?query`.
 * `ignoreMode` = true: tra bảng như thể đang ở mode `manage` — CHỈ để bản web đầy đủ (MainLayout) xem trước "cửa sổ hiển thị
 * sẽ ẩn/khóa mục nào" (bộ lọc menu "Chỉ mục dùng được"); KHÔNG dùng để khóa tính năng thật.
 */
export function gateOf(kind: GateKind, id: string, ignoreMode = false): Gate {
  if (!ignoreMode && !isManageMode()) return 'open'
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
export const LOCKED_HINT = 'Không áp dụng ở màn hình này'
