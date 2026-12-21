// task report-shell (Task 2) — fnet-web nhận biết vỏ DisplayShell (đường báo cáo D1).
// Hợp đồng: ARCHITECT/CONTRACT_DISPLAY_SHELL.md mục 9. Vỏ inject `window.fnetShell` TRƯỚC script của trang;
// không có vỏ (trình duyệt / tablet thường) ⇒ mọi hàm ở đây trả "không có vỏ" và app chạy y như cũ.
//
// task electron-full-web (2026-12-21): ba chế độ có `window.fnetShell`, phân biệt bằng `host` + `mode`:
//   - host 'display-shell' + mode 'report' : DisplayShell (WebView2) — cây ReportShellApp, phiên do vỏ nạp.
//   - host 'display-shell' + mode 'manage' : DisplayShell — cây ManageShellApp, khoá tính năng theo manifest.
//   - host 'electron'      + mode 'full'   : vỏ Electron `fnet-desktop` — chạy TOÀN BỘ app như trình duyệt thường
//     (thu ngân tự đăng nhập trong web, KHÔNG có `session`), chỉ lấy `backendUrl` từ vỏ + báo `ready()` một lần.
//     Hợp đồng: ARCHITECT/CONTRACT_ELECTRON_SHELL.md. Ở `full`, `getFnetShell()` vẫn trả undefined để exportPdf/shellAds/
//     noRight... (những thứ của DisplayShell) không bật.
//
// File này CỐ Ý không import gì từ app (api/store/...) để `api/client.ts` import được mà không tạo vòng.

export type FnetShellSession = {
  token: string
  /** Cho phép rỗng: web chỉ dùng sessionId cho chat mute / cache ca — cả hai không có trong chế độ report. */
  sessionId: string
  staffId: number
  staffName: string
  isAdmin: boolean
  /** Mã quyền (số nguyên) — bên store là `{code, name}`. */
  rights: number[]
}

export type ShellExportResult = {
  ok: boolean
  cancelled?: boolean
  path?: string
  error?: string
}

export type ShellPdfResult = ShellExportResult

export type FnetShellBuildInfo = {
  id: string
  integrityOk: boolean
  reason?: string
}

export type FnetShell = Readonly<{
  apiVersion: 1
  host: 'display-shell'
  // task manage-shell (hợp đồng §14 mục 1): thêm mode `manage`; giá trị khác vẫn bị từ chối ở evaluateShell.
  mode: 'report' | 'manage'
  backendUrl: string
  initialRoute: string
  build?: FnetShellBuildInfo
  session: FnetShellSession
  ready(): void
  exportPdf?(opts: { filename?: string; landscape?: boolean }): Promise<ShellExportResult>
  exportFile?(opts: { filename?: string; base64: string }): Promise<ShellExportResult>
  openFile?(path: string): Promise<ShellExportResult>
  showInFolder?(path: string): Promise<ShellExportResult>
  // task shell-ads (hợp đồng §15): mở URL `https` bằng trình duyệt mặc định. Fire-and-forget — `ok:true` chỉ nghĩa là
  // message đã gửi tới vỏ; vỏ tự chặn (không https / throttle 1 lần/giây) mà không báo lại.
  openExternal?(url: string): Promise<{ ok: boolean; error?: string }>
}>

/**
 * task electron-full-web: cầu nối của vỏ Electron (CONTRACT_ELECTRON_SHELL.md mục 1). KHÔNG có session/initialRoute/token
 * và KHÔNG có các hàm của DisplayShell (exportPdf...). `setBusy`/`setTheme` là tuỳ chọn phía web — luôn kiểm `typeof`.
 */
export type FnetShellElectron = Readonly<{
  apiVersion: 1
  host: 'electron'
  mode: 'full'
  backendUrl: string
  shellVersion: string
  bundleBuild: string
  ready(): void
  setBusy?(flag: boolean): void
  setTheme?(t: { color: string; symbolColor: string }): void
}>

declare global {
  interface Window {
    // task electron-full-web: dòng cũ `fnetShell?: FnetShell` mở rộng cho cả hai dạng vỏ.
    // fnetShell?: FnetShell
    fnetShell?: FnetShell | FnetShellElectron
  }
}

export type ShellState =
  /** Không có `window.fnetShell` ⇒ chạy như trình duyệt thường. */
  | { kind: 'none' }
  /** task electron-full-web: vỏ Electron hợp lệ, chế độ `full` ⇒ cây app đầy đủ như trình duyệt thường. */
  | { kind: 'full'; shell: FnetShellElectron }
  /** Vỏ hợp lệ, chế độ `report`. */
  | { kind: 'report'; shell: FnetShell }
  /** Vỏ hợp lệ, chế độ `manage` (task manage-shell). */
  | { kind: 'manage'; shell: FnetShell }
  /** Có vỏ nhưng không dùng được (sai phiên bản / thiếu phiên). KHÔNG được gọi `ready()`. */
  | { kind: 'error'; message: string; detail: string }

let cached: ShellState | null = null

function evaluateShell(): ShellState {
  const raw = (typeof window === 'undefined' ? undefined : (window as { fnetShell?: unknown }).fnetShell) as
    | Partial<Record<string, unknown>>
    | undefined
  if (raw === undefined || raw === null) return { kind: 'none' }

  // task electron-full-web: vỏ Electron đi nhánh RIÊNG, đặt trước các kiểm tra của DisplayShell (không đòi `session`).
  // Chữ lỗi nói về "vỏ ứng dụng"/"cài lại" — không nhắc "phần mềm quản lý" (chữ của DisplayShell).
  if (raw.host === 'electron') {
    if (raw.apiVersion !== 1) {
      return {
        kind: 'error',
        message: 'Phiên bản vỏ ứng dụng không tương thích',
        detail: 'Giao diện này cần vỏ ứng dụng phiên bản khác. Hãy cập nhật hoặc cài lại ứng dụng rồi mở lại.',
      }
    }
    if (raw.mode !== 'full') {
      return {
        kind: 'error',
        message: 'Chế độ của vỏ ứng dụng không được hỗ trợ',
        detail: 'Vỏ ứng dụng báo một chế độ mà giao diện này không hỗ trợ. Hãy cập nhật hoặc cài lại ứng dụng rồi mở lại.',
      }
    }
    if (typeof raw.backendUrl !== 'string' || raw.backendUrl.trim() === '') {
      return {
        kind: 'error',
        message: 'Vỏ ứng dụng thiếu địa chỉ máy chủ',
        detail: 'Vỏ ứng dụng không cho biết địa chỉ máy chủ dữ liệu. Hãy mở Cài đặt kết nối của ứng dụng, hoặc cài lại ứng dụng.',
      }
    }
    return { kind: 'full', shell: raw as unknown as FnetShellElectron }
  }

  if (raw.apiVersion !== 1) {
    return {
      kind: 'error',
      message: 'Phiên bản phần mềm quản lý không tương thích',
      detail: 'Màn hình này cần phần mềm quản lý phiên bản mới hơn. Hãy cập nhật phần mềm quản lý rồi mở lại.',
    }
  }
  // task manage-shell: dòng cũ `if (raw.mode !== 'report')` được mở rộng cho `manage` (giữ lại dạng comment).
  // if (raw.mode !== 'report') {
  if (raw.mode !== 'report' && raw.mode !== 'manage') {
    return {
      kind: 'error',
      message: 'Chế độ mở màn hình không được hỗ trợ',
      detail: 'Phần mềm quản lý mở màn hình này ở chế độ không được hỗ trợ. Hãy đóng cửa sổ và mở lại từ phần mềm quản lý.',
    }
  }
  const session = raw.session as Partial<FnetShellSession> | undefined
  if (!session || typeof session.token !== 'string' || session.token === '') {
    return {
      kind: 'error',
      message: 'Thiếu phiên đăng nhập',
      detail: 'Phần mềm quản lý không chuyển phiên đăng nhập sang màn hình này. Hãy đóng cửa sổ và mở lại từ phần mềm quản lý.',
    }
  }
  if (typeof raw.backendUrl !== 'string' || raw.backendUrl.trim() === '') {
    return {
      kind: 'error',
      message: 'Thiếu địa chỉ máy chủ',
      detail: 'Phần mềm quản lý không cho biết địa chỉ máy chủ dữ liệu. Hãy đóng cửa sổ và mở lại từ phần mềm quản lý.',
    }
  }
  if (raw.mode === 'manage') return { kind: 'manage', shell: raw as unknown as FnetShell }
  return { kind: 'report', shell: raw as unknown as FnetShell }
}

/** Đọc + kiểm hợp lệ MỘT lần (vỏ là Object.freeze, không đổi trong vòng đời trang). */
export function getShellState(): ShellState {
  if (cached === null) cached = evaluateShell()
  return cached
}

/** `window.fnetShell` có tồn tại không (kể cả vỏ hỏng) — App dùng để rẽ nhánh sang `ReportShellApp`. */
export function hasFnetShell(): boolean {
  return getShellState().kind !== 'none'
}

/** task electron-full-web: vỏ Electron hợp lệ, chế độ `full` (chạy cả app như trình duyệt thường). */
export function isFullShell(): boolean {
  return getShellState().kind === 'full'
}

/** Cầu nối Electron hợp lệ (chỉ khi `full`); `undefined` ở mọi trường hợp khác. Dùng cho `ready`/`setTheme`. */
export function getElectronShell(): FnetShellElectron | undefined {
  const state = getShellState()
  return state.kind === 'full' ? state.shell : undefined
}

/** Vỏ hợp lệ ở chế độ `report`. */
export function isReportMode(): boolean {
  return getShellState().kind === 'report'
}

/** Vỏ hợp lệ ở chế độ `manage` (task manage-shell). Chỉ dùng cho manifest khóa — không gắn thêm hành vi nào khác. */
export function isManageMode(): boolean {
  return getShellState().kind === 'manage'
}

/**
 * Vỏ hợp lệ (cả `report` lẫn `manage`): nguồn `backendUrl`, phiên, xuất PDF/Excel qua vỏ. Dòng cũ chỉ trả cho `report`
 * (giữ lại dạng comment); `manage` cần đúng các khả năng đó vì chạy báo cáo ở vai trò Phân tích.
 */
export function getFnetShell(): FnetShell | undefined {
  const state = getShellState()
  // return state.kind === 'report' ? state.shell : undefined
  return state.kind === 'report' || state.kind === 'manage' ? state.shell : undefined
}

/** Địa chỉ REST do vỏ cấp (đã bỏ dấu `/` cuối); `undefined` khi không có vỏ hợp lệ ⇒ `API_BASE_URL` giữ hành vi cũ. */
export function getShellBackendUrl(): string | undefined {
  // task electron-full-web: `full` cũng cấp backendUrl (đọc từ vỏ Electron); getFnetShell() vẫn undefined ở `full`.
  // const shell = getFnetShell()
  const shell = getFnetShell() ?? getElectronShell()
  return shell ? shell.backendUrl.trim().replace(/\/+$/, '') : undefined
}
