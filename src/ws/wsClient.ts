import { API_BASE_URL } from '../api/client'
import { useAuthStore } from '../store/auth'
import { useWsStatusStore } from '../store/wsStatus'

export type WsMessage<T = unknown> = {
  type: string
  data?: T
  requestId?: string
}

type SubscriberFn = (msg: WsMessage) => void
type PendingRequest = {
  /** Lệnh đã gửi — để khớp `error unsupported_message_type` (server cũ không echo requestId). */
  type: string
  expectedType: string
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: number
}

const REQUEST_TIMEOUT_MS = 7_000
const RECONNECT_MAX_MS = 30_000
/** Mã đóng server gửi khi phiên (token) của socket đã bị xóa — `session_revoked` (task ws-kick-close). */
export const WS_CLOSE_SESSION_REVOKED = 4401

export class WsCommandError extends Error {
  readonly status: string
  readonly requiredRight?: number
  /** task 2.22r: lý do chi tiết server gửi kèm (vd `cooldown`, `port_in_use`) — chỉ để hiển thị/log. */
  readonly reason?: string

  constructor(status: string, requiredRight?: number, reason?: string) {
    super(
      status === 'forbidden'
        ? 'Không đủ quyền thực hiện lệnh.'
        : status === 'offline'
          ? 'Máy trạm đang ngoại tuyến.'
          : status === 'timeout'
            ? 'Máy trạm không phản hồi trong thời gian chờ.'
            : status === 'busy'
              ? reason === 'cooldown'
                ? 'Vừa chụp máy này, vui lòng chờ vài giây rồi thử lại.'
                : reason === 'port_in_use'
                  ? 'Máy quầy đang chụp màn hình bằng phần mềm quản lý, vui lòng thử lại sau.'
                  : 'Đang có một yêu cầu chụp màn hình khác, vui lòng thử lại sau vài giây.'
              : status === 'unsupported'
                ? 'Máy chủ hiện không hỗ trợ chức năng này.'
                : 'Không thực hiện được lệnh realtime.',
    )
    this.name = 'WsCommandError'
    this.status = status
    this.requiredRight = requiredRight
    this.reason = reason
  }
}

/** Gốc URL WebSocket (dev qua Vite proxy `/api`, prod theo API_BASE_URL). Dùng chung cho `/ws`
 *  và cầu nối noVNC `/ws/vnc` (task 2.22r-D). */
export function realtimeWsBase() {
  return import.meta.env.DEV
    ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api`
    : API_BASE_URL.replace(/^http/, 'ws')
}

let requestSequence = 0
export function makeWsRequestId(now = Date.now()) {
  requestSequence = (requestSequence + 1) % 1_000_000
  return `web_${now.toString(36)}_${requestSequence.toString(36)}`
}

function commandFamily(type: string) {
  const separator = type.lastIndexOf('.')
  return separator > 0 ? type.slice(0, separator) : type
}

class WsClient {
  private socket: WebSocket | null = null
  private retryCount = 0
  private timer: number | null = null
  private token: string | null = null
  private subscribers = new Set<SubscriberFn>()
  private pending = new Map<string, PendingRequest>()
  private domains: string[] = []
  private intentionalDisconnect = false

  public connect(token: string) {
    if (this.token && this.token !== token) {
      this.closeSocket('Phiên realtime đã thay đổi.')
    }
    this.token = token
    this.intentionalDisconnect = false
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return
    }
    this.createSocket()
  }

  public disconnect() {
    this.intentionalDisconnect = true
    this.token = null
    this.clearTimer()
    this.closeSocket('Kết nối realtime đã đóng.')
    useWsStatusStore.getState().setDisconnected()
  }

  public setDomains(domains: string[]) {
    this.domains = [...new Set(domains)]
    if (this.socket?.readyState === WebSocket.OPEN) this.sendSubscription()
  }

  public subscribe(fn: SubscriberFn): () => void {
    this.subscribers.add(fn)
    return () => this.subscribers.delete(fn)
  }

  public send(msg: object): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify(msg))
    return true
  }

  public request<TData extends { status?: string; requiredRight?: number }>(
    type: string,
    payload: Record<string, unknown>,
    timeoutMs = REQUEST_TIMEOUT_MS,
    expectedTypeOverride?: string,
  ): Promise<TData> {
    const requestId = makeWsRequestId()
    // §17-IMPL: hầu hết command trả về `<family>.result`, nhưng `workstation.apps.close` trả
    // riêng `workstation.apps.close.result` (khác `.get` cùng family) -- phải cho override.
    const expectedType = expectedTypeOverride ?? `${commandFamily(type)}.result`
    return new Promise<TData>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId)
        reject(new WsCommandError('timeout'))
      }, timeoutMs)
      this.pending.set(requestId, {
        type,
        expectedType,
        resolve: (value) => resolve(value as TData),
        reject,
        timer,
      })
      if (!this.send({ type, requestId, ...payload })) {
        window.clearTimeout(timer)
        this.pending.delete(requestId)
        reject(new Error('Realtime chưa kết nối.'))
      }
    })
  }

  public sendBinary(buf: ArrayBuffer): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false
    this.socket.send(buf)
    return true
  }

  private createSocket() {
    if (this.intentionalDisconnect || !this.token) return
    useWsStatusStore.getState().setConnecting(this.retryCount > 0)
    const url = `${realtimeWsBase()}/ws?token=${encodeURIComponent(this.token)}`

    try {
      const socket = new WebSocket(url)
      const socketToken = this.token
      this.socket = socket
      socket.binaryType = 'arraybuffer'
      socket.onopen = () => {
        this.retryCount = 0
      }
      socket.onclose = (event) => {
        if (this.socket === socket) this.socket = null
        useWsStatusStore
          .getState()
          .setDisconnected(this.intentionalDisconnect ? null : { code: event.code, reason: event.reason })
        this.rejectPending('Kết nối realtime bị gián đoạn.')
        // task ws-kick-close (F1): server đóng 4401 `session_revoked` = phiên đã bị xóa (đăng xuất ở nơi khác,
        // bị đá, thiết bị bị thu hồi, hết hạn...). Kết nối lại với CÙNG token chỉ nhận lại 4401 ⇒ dừng
        // reconnect và đăng xuất như khi REST trả 401. Chỉ làm khi phiên bị đóng vẫn là phiên đang đăng nhập
        // (tránh đăng xuất nhầm phiên mới nếu socket cũ đóng muộn sau khi đăng nhập lại).
        if (event.code === WS_CLOSE_SESSION_REVOKED && !this.intentionalDisconnect) {
          this.clearTimer()
          if (socketToken && socketToken === useAuthStore.getState().token) {
            useAuthStore.getState().logout()
          }
          return
        }
        if (!this.intentionalDisconnect) this.scheduleReconnect()
      }
      socket.onerror = () => {
        useWsStatusStore.getState().setError('Không kết nối được realtime.')
      }
      socket.onmessage = (event) => this.handleMessage(event)
    } catch {
      useWsStatusStore.getState().setError('Không thể khởi tạo realtime.')
      this.scheduleReconnect()
    }
  }

  private handleMessage(event: MessageEvent) {
    if (event.data instanceof ArrayBuffer) {
      this.emit({ type: 'binary', data: event.data })
      return
    }
    try {
      const message = JSON.parse(String(event.data)) as WsMessage
      if (!message || typeof message !== 'object' || typeof message.type !== 'string') return

      if (message.type === 'hello') {
        const data = message.data as
          | { protocolVersion?: number; capabilities?: { remoteLegacyViewer?: unknown; remoteNoVnc?: unknown } }
          | undefined
        // task 2.22r-C: capabilities additive — server cu khong gui thi null (an nut remote).
        const caps = data?.capabilities
        useWsStatusStore.getState().setConnected(
          data?.protocolVersion ?? 1,
          caps
            ? { remoteLegacyViewer: caps.remoteLegacyViewer === true, remoteNoVnc: caps.remoteNoVnc === true }
            : null,
        )
        this.sendSubscription()
      } else if (message.type === 'subscribed') {
        const data = message.data as { domains?: string[] } | undefined
        useWsStatusStore.getState().setSubscribedDomains(data?.domains ?? [])
      } else if (message.type === 'system.listener_status') {
        // task system-listener-status: server gui truc tiep (khong loc domain) ngay sau "hello",
        // roi qua broadcastFiltered(DOMAIN_SYSTEM) moi lan doi that su -- validate kieu vi day la
        // du lieu tu server, sai kieu thi bo qua thay vi luu rac vao store.
        const data = message.data as { firebase?: unknown; sse?: unknown } | undefined
        const sseValues = ['connected', 'disconnected', 'disabled']
        if (
          data &&
          typeof data.firebase === 'boolean' &&
          typeof data.sse === 'string' &&
          sseValues.includes(data.sse)
        ) {
          useWsStatusStore.getState().setListenerStatus({
            firebase: data.firebase,
            sse: data.sse as 'connected' | 'disconnected' | 'disabled',
          })
        }
      }

      // Server chưa có lệnh này (bản cũ) trả `error unsupported_message_type` KHÔNG kèm requestId,
      // chỉ có `received` = type đã gửi => báo lỗi ngay thay vì để người dùng chờ hết timeout.
      if (message.type === 'error' && !message.requestId) {
        const data = message.data as { message?: string; received?: string } | undefined
        if (data?.message === 'unsupported_message_type' && data.received) {
          this.pending.forEach((pending, id) => {
            if (pending.type !== data.received) return
            window.clearTimeout(pending.timer)
            this.pending.delete(id)
            pending.reject(new WsCommandError('unsupported'))
          })
        }
      }

      if (message.requestId) {
        const pending = this.pending.get(message.requestId)
        if (pending && pending.expectedType === message.type) {
          window.clearTimeout(pending.timer)
          this.pending.delete(message.requestId)
          const data = message.data as
            | { status?: string; requiredRight?: number; reason?: string }
            | undefined
          if (data?.status && data.status !== 'ok') {
            pending.reject(new WsCommandError(data.status, data.requiredRight, data.reason))
          } else {
            pending.resolve(message.data)
          }
        }
      }
      this.emit(message)
    } catch {
      useWsStatusStore.getState().setError('Realtime trả message không hợp lệ.')
    }
  }

  private emit(message: WsMessage) {
    this.subscribers.forEach((subscriber) => subscriber(message))
  }

  private sendSubscription() {
    if (!this.domains.length) return
    this.send({ type: 'subscribe', domains: this.domains })
  }

  private scheduleReconnect() {
    if (this.intentionalDisconnect || !this.token) return
    this.clearTimer()
    const delay = Math.min(1_000 * 2 ** Math.min(this.retryCount, 5), RECONNECT_MAX_MS)
    const jitter = Math.round(Math.random() * 500)
    this.retryCount += 1
    this.timer = window.setTimeout(() => this.createSocket(), delay + jitter)
  }

  private closeSocket(reason: string) {
    const socket = this.socket
    this.socket = null
    if (socket) socket.close()
    this.rejectPending(reason)
  }

  private rejectPending(reason: string) {
    this.pending.forEach((pending) => {
      window.clearTimeout(pending.timer)
      pending.reject(new Error(reason))
    })
    this.pending.clear()
  }

  private clearTimer() {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
  }
}

export const wsClient = new WsClient()
