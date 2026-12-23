import { useAuthStore } from '../store/auth'
import { pushToast } from '../store/toast'
import { useDebugStore } from '../store/debugStore'
import { useShiftBlockStore } from '../store/shiftBlock'
import { classifyShiftBlock, pickErrorCode } from '../features/shifts/shiftScopeModel'
import { getShellBackendUrl } from '../shell/fnetShell'

// Dev: đi qua Vite proxy (/api -> 127.0.0.1:18099) để tránh CORS (backend chưa gắn
// Access-Control-Allow-Origin ở phần lớn route).
// Prod: đọc VITE_API_BASE_URL (IP LAN của server, chốt user 2026-07-16) — KHÔNG
// hardcode loopback của chính tablet. Fallback về loopback chỉ để không vỡ build khi
// quên set env (dev-only); prod thật BẮT BUỘC set .env.production / .env.local.
// task report-shell: chạy trong DisplayShell thì địa chỉ REST do vỏ cấp (`window.fnetShell.backendUrl`, cổng thật đang
// chạy của Server). Không có vỏ ⇒ `getShellBackendUrl()` = undefined ⇒ rơi xuống biểu thức cũ, y nguyên.
// (Dòng cũ giữ lại bên dưới dạng comment theo quy tắc "không xoá dòng cũ".)
// export const API_BASE_URL: string = import.meta.env.DEV
//   ? '/api'
//   : ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:18099')
export const API_BASE_URL: string =
  getShellBackendUrl() ??
  (import.meta.env.DEV
    ? '/api'
    : ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://127.0.0.1:18099'))

export type ApiEnvelope<T> = {
  status: string
  message: string
  data: T | ''
  error: string
}

export class ApiError<TDetails = unknown> extends Error {
  readonly httpStatus: number
  readonly code?: string
  readonly details?: TDetails

  constructor(
    message: string,
    options: { httpStatus?: number; code?: string; details?: TDetails } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.httpStatus = options.httpStatus ?? 200
    this.code = options.code
    this.details = options.details
  }
}

function authHeaders(): HeadersInit {
  const token = useAuthStore.getState().token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** Lỗi 403 RBAC_DENIED — KHÔNG logout, mang thông tin quyền để tầng trên xử lý nếu cần. */
export class RbacDeniedError extends Error {
  requiredRight?: number
  requiredRightName?: string
  constructor(message: string, requiredRight?: number, requiredRightName?: string) {
    super(message)
    this.name = 'RbacDeniedError'
    this.requiredRight = requiredRight
    this.requiredRightName = requiredRightName
  }
}

/** 403 (RBAC_DENIED hoặc "forbidden" của ensureAdminOrLoopback) ⇒ tài khoản thiếu quyền, KHÔNG phải lỗi tải/mạng. */
export function isForbiddenError(error: unknown): boolean {
  if (error instanceof RbacDeniedError) return true
  if (!(error instanceof ApiError)) return false
  if (error.httpStatus === 403) return true
  // `ensureAdminOrLoopback` (server) trả HTTP 200 + status "0" + message "forbidden" (không phải 403) ⇒ ApiError httpStatus 200.
  return /^forbidden$/i.test(error.message.trim()) || /^forbidden$/i.test(error.code ?? '')
}

/** Câu "thiếu quyền" ngắn gọn cho khối/trang: có tên quyền (server RBAC_DENIED gửi kèm) thì ghi tên, không thì chỉ "Chưa có quyền". Không bao giờ in mã số. */
export function forbiddenText(error: unknown): string {
  const name = error instanceof RbacDeniedError ? error.requiredRightName?.trim() : ''
  return name && !/^\d+$/.test(name) ? `Chưa có quyền: ${name}` : 'Chưa có quyền'
}

/**
 * task work-shift S5-FE (F4) — MỘT chỗ dùng chung cho lỗi chặn theo ca: `SHIFT_REQUIRED` (thu tiền / tạo QR khi chưa mở ca,
 * chế độ Bắt buộc) và `ORDER_PAUSED` (tạo đơn món khi đang dừng nhận đơn / chưa có ca). Hai mã này luôn là lỗi nghiệp vụ
 * máy chủ đã từ chối TRƯỚC khi ghi gì (0 ghi) nên không đụng idem của nơi gọi. Báo thẻ thông báo có nút lối tắt (xem
 * `features/shifts/ShiftBlockNotice`) và trả câu hướng dẫn để dùng làm `message` của `ApiError` — màn nào đang hiện
 * `error.message` cũng nói đúng câu, không phải sửa từng màn. Mã khác ⇒ null (nơi gọi giữ nguyên hành vi cũ, kể cả cách
 * lấy `code`: `code` ở cấp ngoài của vỏ CHỈ được đọc để nhận ra hai mã này, không đổi `ApiError.code` của lỗi khác).
 */
function noteShiftBlock(code: unknown, message: string, details: unknown) {
  const block = classifyShiftBlock(code, message, details)
  if (block) useShiftBlockStore.getState().report(block)
  return block
}

async function parseEnvelope<T>(response: Response): Promise<T> {
  let rawBody: unknown
  try {
    rawBody = await response.json()
  } catch {
    rawBody = undefined
  }

  // 401: token hết hạn/không hợp lệ → logout + về login (hành vi cũ).
  if (response.status === 401) {
    useAuthStore.getState().logout()
    const body = rawBody as { message?: string; code?: string } | undefined
    throw new ApiError(body?.message || 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', {
      httpStatus: 401,
      code: body?.code,
      details: rawBody,
    })
  }

  // 403: thiếu quyền. Nếu body là RBAC_DENIED → toast message backend (KHÔNG logout).
  if (response.status === 403) {
    const body = (rawBody ?? {}) as Partial<{
      code: string
      message: string
      requiredRight: number
      requiredRightName: string
      data: { code?: string }
    }>
    const code = body.code ?? body.data?.code
    if (body.code === 'RBAC_DENIED') {
      const message = body.message || 'Bạn không có quyền thực hiện thao tác này.'
      // Đọc thẳng message backend (khớp tên quyền MFC) — không tự chế câu chữ.
      pushToast(message, 'error')
      useDebugStore.getState().addLog({
        type: 'API_ERROR',
        message: `403 RBAC_DENIED`,
        url: response.url,
        details: body
      })
      throw new RbacDeniedError(message, body.requiredRight, body.requiredRightName)
    }
    useDebugStore.getState().addLog({
      type: 'API_ERROR',
      message: `403 Forbidden`,
      url: response.url,
      details: body
    })
    const message = body.message || 'Bạn không có quyền truy cập (403)'
    const block = noteShiftBlock(code, message, body.data)
    throw new ApiError(block?.message ?? message, {
      httpStatus: 403,
      code: block?.code ?? code,
      details: rawBody,
    })
  }

  if (!response.ok) {
    const body = rawBody as { message?: string; code?: string; data?: { code?: string } } | undefined
    const errorMsg = body?.message || `HTTP ${response.status} ${response.statusText}`
    useDebugStore.getState().addLog({
      type: 'API_ERROR',
      message: errorMsg,
      url: response.url,
    })
    const errorCode = body?.code ?? body?.data?.code
    const block = noteShiftBlock(errorCode, errorMsg, body?.data)
    throw new ApiError(block?.message ?? errorMsg, {
      httpStatus: response.status,
      code: block?.code ?? errorCode,
      details: rawBody,
    })
  }

  if (!rawBody || typeof rawBody !== 'object') {
    useDebugStore.getState().addLog({
      type: 'API_ERROR',
      message: 'Invalid JSON response',
      url: response.url,
    })
    throw new ApiError('Máy chủ trả dữ liệu không hợp lệ', {
      httpStatus: response.status,
      details: rawBody,
    })
  }

  const payload = rawBody as ApiEnvelope<T>

  if (payload.status !== '1') {
    const details = payload.data === '' ? undefined : payload.data
    const code =
      details && typeof details === 'object' && 'code' in details
        ? String((details as { code: unknown }).code)
        : undefined
    useDebugStore.getState().addLog({
      type: 'API_ERROR',
      message: payload.message || 'Request failed (status != 1)',
      url: response.url,
      details: payload
    })
    const message = payload.message || 'Request failed'
    // HTTP 200 + status "0" (D29/D48): `data.code` trước, rồi `code` ở cấp ngoài (S4 ghi cả hai).
    const block = noteShiftBlock(pickErrorCode(details, (payload as { code?: unknown }).code), message, details)
    throw new ApiError(block?.message ?? message, {
      httpStatus: response.status,
      code: block?.code ?? code,
      details,
    })
  }

  return payload.data === '' ? (undefined as T) : payload.data
}

// ===== Mock dev — chỉ `npm run dev` VÀ có biến trong `.env.development.local` =====
//   VITE_ORDERS_MOCK       trang Đơn dịch vụ (1 | empty | error | slow | many = thêm ~500 phiếu hoàn thành để đo render)
//   VITE_WORKSTATIONS_MOCK danh sách máy đang chạy /workstations/runtime (1 | empty | error | slow | icons | occupied)
//   VITE_HEALTH_MONITOR_MOCK trang Theo dõi hoạt động: /workstations/runtime + phần cứng (xem ./healthMonitorMock.ts;
//                          many = 400 máy để đo render — bật kèm VITE_WORKSTATIONS_MOCK=1 và VITE_ORDERS_MOCK=many)
// Chi tiết + dữ liệu giả: ./ordersMock.ts. Bản build luôn là undefined nên nhánh này không bao giờ chạy.
// Endpoint không có trong bảng mock vẫn đi ra server thật.
function readMockFlag(raw: string | undefined): string | undefined {
  return raw && raw !== '0' ? raw : undefined
}
const ORDERS_MOCK = readMockFlag(import.meta.env.DEV ? (import.meta.env.VITE_ORDERS_MOCK as string | undefined) : undefined)
const WORKSTATIONS_MOCK = readMockFlag(
  import.meta.env.DEV ? (import.meta.env.VITE_WORKSTATIONS_MOCK as string | undefined) : undefined,
)

const HEALTH_MONITOR_MOCK = readMockFlag(
  import.meta.env.DEV ? (import.meta.env.VITE_HEALTH_MONITOR_MOCK as string | undefined) : undefined,
)

async function tryHealthMock<T>(path: string): Promise<{ hit: true; data: T } | { hit: false }> {
  if (!HEALTH_MONITOR_MOCK) return { hit: false }
  const { mockHealthRequest } = await import('./healthMonitorMock')
  const result = await mockHealthRequest(HEALTH_MONITOR_MOCK, path)
  return result.handled ? { hit: true, data: result.data as T } : { hit: false }
}

async function tryOrdersMock<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ hit: true; data: T } | { hit: false }> {
  if (!ORDERS_MOCK && !WORKSTATIONS_MOCK) return { hit: false }
  const { mockOrdersRequest } = await import('./ordersMock')
  const result = await mockOrdersRequest(
    { orders: ORDERS_MOCK, workstations: WORKSTATIONS_MOCK },
    method,
    path,
    body,
  )
  return result.handled ? { hit: true, data: result.data as T } : { hit: false }
}

export async function apiGet<T>(path: string): Promise<T> {
  // Mock trang Theo dõi hoạt động đứng TRƯỚC mock Đơn dịch vụ: danh sách máy của nó là tập cha của 6 máy bên kia.
  // NGOẠI LỆ: kịch bản VITE_WORKSTATIONS_MOCK=icons (mọi tổ hợp icon máy trạm) phải thắng cho /workstations/runtime,
  // nếu không bật cả hai thì trang Máy trạm chỉ thấy 14 máy của mock Theo dõi hoạt động.
  const iconsMockOwnsRuntime = WORKSTATIONS_MOCK === 'icons' && path.split('?')[0] === '/workstations/runtime'
  const healthMock = iconsMockOwnsRuntime ? ({ hit: false } as const) : await tryHealthMock<T>(path)
  if (healthMock.hit) return healthMock.data
  const mock = await tryOrdersMock<T>('GET', path)
  if (mock.hit) return mock.data
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { ...authHeaders() },
  })
  return parseEnvelope<T>(response)
}

export async function apiPost<TResponse, TBody>(path: string, body: TBody): Promise<TResponse> {
  const mock = await tryOrdersMock<TResponse>('POST', path, body)
  if (mock.hit) return mock.data
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  })

  return parseEnvelope<TResponse>(response)
}

export async function apiGetBlob(path: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { ...authHeaders() },
  })
  if (response.status === 401) {
    useAuthStore.getState().logout()
    throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')
  }
  if (!response.ok) {
    throw new Error(`Không tải được dữ liệu (${response.status})`)
  }
  return response.blob()
}

/** task 2.22r-B: POST JSON, nhận về nhị phân (ảnh chụp màn hình). 404 = ảnh không còn (hết hạn/đã tải). */
export async function apiPostBlob<TBody>(path: string, body: TBody, timeoutMs = 15_000): Promise<Blob> {
  // Có hạn chót: tải nhị phân (ảnh màn hình) mà treo thì UI không được quay vô hạn.
  // Hạn chót phủ cả lúc đọc thân (blob), không chỉ lúc chờ header.
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (response.status === 401) {
      useAuthStore.getState().logout()
      throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')
    }
    if (!response.ok) {
      throw new ApiError(`Không tải được dữ liệu (${response.status})`, { httpStatus: response.status })
    }
    return await response.blob()
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Tải dữ liệu từ máy chủ quá thời gian chờ.')
    throw error
  } finally {
    window.clearTimeout(timer)
  }
}

export async function apiPostForm<TResponse>(
  path: string,
  body: Record<string, string | number | boolean | null | undefined>,
): Promise<TResponse> {
  const form = new URLSearchParams()
  Object.entries(body).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      form.set(key, String(value))
    }
  })

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      ...authHeaders(),
    },
    body: form,
  })

  return parseEnvelope<TResponse>(response)
}

export async function apiPut<TResponse, TBody>(path: string, body: TBody): Promise<TResponse> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  })

  return parseEnvelope<TResponse>(response)
}

export async function apiDelete<TResponse, TBody = unknown>(path: string, body?: TBody): Promise<TResponse> {
  const options: RequestInit = {
    method: 'DELETE',
    headers: { ...authHeaders() },
  }
  if (body !== undefined) {
    options.headers = { ...options.headers, 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`${API_BASE_URL}${path}`, options)
  return parseEnvelope<TResponse>(response)
}
