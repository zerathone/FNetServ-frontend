// task report-shell (Task 2) — fnet-web nhận biết vỏ DisplayShell (đường báo cáo D1).
// Hợp đồng: ARCHITECT/CONTRACT_DISPLAY_SHELL.md mục 9. Vỏ inject `window.fnetShell` TRƯỚC script của trang;
// không có vỏ (trình duyệt / tablet thường) ⇒ mọi hàm ở đây trả "không có vỏ" và app chạy y như cũ.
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

declare global {
  interface Window {
    fnetShell?: FnetShell
  }
}

export type ShellState =
  /** Không có `window.fnetShell` ⇒ chạy như trình duyệt thường. */
  | { kind: 'none' }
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
  const shell = getFnetShell()
  return shell ? shell.backendUrl.trim().replace(/\/+$/, '') : undefined
}
