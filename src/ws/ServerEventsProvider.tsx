import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { wsClient } from './wsClient'
import { CHAT_QUERY_KEY } from '../api/chat'
import { useAuthStore } from '../store/auth'
import {
  OPERATIONS_NOTIFICATIONS_QUERY_KEY,
  type OperationNotification,
  type OperationNotificationSnapshot,
} from '../api/notifications'
import {
  mergeNotificationEvent,
  notificationDescription,
  notificationIsDisplayable,
} from '../features/notifications/notificationModel'
import { SHIFT_CHANGED_QUERY_KEYS } from '../features/shifts/shiftScopeModel'
// task sound-web S1: `shouldPlaySound`/`playNotificationSound` không còn dùng ở đây — tiếng đi qua engine cue mới (độc lập toast).
// import { shouldAlert, shouldPlaySound } from '../features/notifications/notificationPrefsModel'
// import { playNotificationSound } from '../features/notifications/notificationSound'
import { shouldAlert } from '../features/notifications/notificationPrefsModel'
import { createCountTracker, shouldSoundOnUpdate } from '../features/sound/cueResolver'
import { noteSoundHello, playForChatMessage, playForNotification, startSoundEngine } from '../features/sound/soundEngine'
import { refreshSoundOutput, useSoundOutput } from '../store/soundOutput'
// task sound-web S2/S6: `login`/`shutdown` từ `workstation.update` + `reserved_in_use` từ mọi trang.
import { OccupiedBookingSoundWatcher } from '../features/sound/OccupiedBookingSoundWatcher'
import { createWorkstationSoundTracker } from '../features/sound/workstationSoundModel'
import {
  armShutdownTimer,
  handleWorkstationUpdateSound,
  isWorkstationSoundWanted,
  seedWorkstationSoundBaseline,
} from '../features/sound/workstationSoundRuntime'
import { useSoundPrefs } from '../store/soundPrefs'
import { useNotificationPrefs } from '../store/notificationPrefs'
import { invalidateNotificationDomain } from '../lib/fintechQueries'
import { pushToast } from '../store/toast'

// task 2.23: `workstation.update` / `order.changed` la event THEO SU KIEN (Listener + call-site
// money/combo emit), phong 400 may co the don hang tram event/phut -> moi event 1 lan
// invalidateQueries = bao refetch. Gom bang timer trailing: nhieu event trong cua so -> 1 lan
// invalidate. KHONG debounce `hello` (reconnect phai invalidate ALL ngay -- flow_websocket.md muc 2.3).
const WS_UPDATE_DEBOUNCE_MS = 1500
const ORDER_CHANGED_DEBOUNCE_MS = 1000
const CHAT_INVALIDATE_DEBOUNCE_MS = 300
/** Phản ứng (tim) không cần nhanh: gom ≥ 2 s để không dồn tải server khi nhiều người thả liên tục (D5). */
const CHAT_REACTION_DEBOUNCE_MS = 2000
const SUBSCRIBED_DOMAINS = [
  'workstation',
  'order',
  'member',
  'chat',
  'config',
  'payment',
  'system',
  'notification',
  // task work-shift S5: `shift.changed` (mở / chốt / đóng cưỡng bức / đổi chế độ / ngừng / tiếp tục nhận đơn). Thiếu domain này
  // thì session đã `subscribe` danh sách cố định sẽ bị server lọc mất event.
  'shift',
]
/** Gom nhiều `shift.changed` dồn dập (vd mở ca kéo theo tiếp tục nhận đơn) thành một lần làm mới. */
const SHIFT_CHANGED_DEBOUNCE_MS = 300

export function ServerEventsProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const token = useAuthStore((state) => state.token)
  const helloCountRef = useRef(0)
  const wsUpdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const orderChangedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chatReactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shiftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // task sound-web S1 (P4): `id → count` đã thấy, để `updated` mà `count` TĂNG (tin bị server gộp) vẫn kêu. Cache react-query có thể
  // CHƯA có (hộp thông báo chưa từng nạp) nên không dựa riêng vào cache. Cắt bớt khi > 2.000 mục; `hello` xoá hết.
  const notificationCountsRef = useRef(createCountTracker(2000))
  // task sound-web S2: trạng thái cuối theo máy để bắt CHUYỂN trạng thái (login = AVAILABLE→ONLINE; tắt máy = →DISCONNECT, xác nhận sau 8 s).
  const workstationSoundRef = useRef(createWorkstationSoundTracker())
  const shutdownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (token) {
      wsClient.setDomains(SUBSCRIBED_DOMAINS)
      wsClient.connect(token)
    } else {
      wsClient.disconnect()
      helloCountRef.current = 0
    }
  }, [token])

  // task sound-web S1: nơi phát âm thanh (`GET /settings/sound`) nạp khi có token (và mỗi `hello`, xem bên dưới); engine nạp trước
  // file âm thanh khi cấu hình đổi. Máy chưa cấu hình (âm thanh hiệu lực TẮT) không tải gì, không tạo AudioContext.
  useEffect(() => {
    if (!token) {
      useSoundOutput.getState().reset()
      return
    }
    void refreshSoundOutput()
    return startSoundEngine()
  }, [token])

  // task sound-web S2: khi login/shutdown vừa được "muốn" (âm thanh hiệu lực + cue bật) ⇒ điền trạng thái nền MỘT lần (không poll).
  useEffect(() => {
    if (!token) return
    let wasWanted = false
    const check = () => {
      const wanted = isWorkstationSoundWanted()
      if (wanted && !wasWanted) void seedWorkstationSoundBaseline(queryClient, workstationSoundRef.current)
      wasWanted = wanted
    }
    check()
    const offPrefs = useSoundPrefs.subscribe(check)
    const offOutput = useSoundOutput.subscribe(check)
    return () => {
      offPrefs()
      offOutput()
    }
  }, [token, queryClient])

  // task 2.7b: dev-only — cho test-card gọi lệnh C->S từ DevTools console, ví dụ:
  //   wsClient.send({ type: 'workstation.apps.get', requestId: 'r1', hostName: 'PC-05' })
  //   wsClient.sendBinary(new TextEncoder().encode('hello').buffer)  // server echo lại
  useEffect(() => {
    if (import.meta.env.DEV) {
      ;(window as unknown as { wsClient: typeof wsClient }).wsClient = wsClient
    }
  }, [])

  useEffect(() => {
    const scheduleWorkstationsInvalidate = () => {
      if (wsUpdateTimerRef.current) clearTimeout(wsUpdateTimerRef.current)
      wsUpdateTimerRef.current = setTimeout(() => {
        wsUpdateTimerRef.current = null
        void queryClient.invalidateQueries({ queryKey: ['workstations'] })
      }, WS_UPDATE_DEBOUNCE_MS)
    }

    const scheduleOrdersInvalidate = () => {
      if (orderChangedTimerRef.current) clearTimeout(orderChangedTimerRef.current)
      orderChangedTimerRef.current = setTimeout(() => {
        orderChangedTimerRef.current = null
        void queryClient.invalidateQueries({ queryKey: ['pending-orders'] })
        void queryClient.invalidateQueries({ queryKey: ['pending-orders-combo'] })
        // Nhóm "Đơn hàng" ở drawer chi tiết máy (trang Máy trạm): GET /workstations/orders.
        void queryClient.invalidateQueries({ queryKey: ['workstation-orders'] })
      }, ORDER_CHANGED_DEBOUNCE_MS)
    }

    const scheduleChatInvalidate = () => {
      if (chatTimerRef.current) clearTimeout(chatTimerRef.current)
      chatTimerRef.current = setTimeout(() => {
        chatTimerRef.current = null
        void queryClient.invalidateQueries({ queryKey: CHAT_QUERY_KEY })
      }, CHAT_INVALIDATE_DEBOUNCE_MS)
    }

    // task chat-C9: gom tín hiệu `chat.reaction` rồi chỉ invalidate luồng tin. THROTTLE (không đặt lại timer khi
    // đã có timer): nếu debounce trượt thì người khác bật/tắt 👍 liên tục sẽ làm luồng tin KHÔNG BAO GIỜ được tươi.
    // Tối đa 1 lần tải / 2 s, chậm nhất 2 s sau tín hiệu đầu (D5: ưu tiên an toàn hơn tốc độ).
    const scheduleChatReactionInvalidate = () => {
      if (chatReactTimerRef.current) return
      chatReactTimerRef.current = setTimeout(() => {
        chatReactTimerRef.current = null
        void queryClient.invalidateQueries({ queryKey: [...CHAT_QUERY_KEY, 'messages'] })
      }, CHAT_REACTION_DEBOUNCE_MS)
    }

    // task work-shift S5: `shift.changed` chỉ là TÍN HIỆU ({reason, shiftId?}) — không lấy số tiền / trạng thái từ event, chỉ làm
    // mới các query về ca và các ô thống kê theo mốc mở ca; số thật đọc lại qua REST. Poll 60 giây của `useShift` vẫn giữ làm
    // lưới an toàn (đổi trạng thái ngoài REST không phát event).
    const scheduleShiftInvalidate = () => {
      if (shiftTimerRef.current) clearTimeout(shiftTimerRef.current)
      shiftTimerRef.current = setTimeout(() => {
        shiftTimerRef.current = null
        for (const queryKey of SHIFT_CHANGED_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey: [...queryKey] })
      }, SHIFT_CHANGED_DEBOUNCE_MS)
    }

    const unsubscribe = wsClient.subscribe((msg) => {
      switch (msg.type) {
        case 'hello':
          helloCountRef.current += 1
          // task sound-web S1: sau reconnect các id thông báo được nạp lại ⇒ quên bảng count (không kêu bù); im sau hello cho
          // cue có luật bão; đọc lại nơi phát (admin có thể đã đổi `server`/`desktop`).
          notificationCountsRef.current.clear()
          noteSoundHello()
          void refreshSoundOutput()
          // task sound-web S2: sau reconnect trạng thái máy được nạp lại ⇒ quên bảng trạng thái + ca tắt máy đang chờ, rồi điền nền lại.
          workstationSoundRef.current.clear()
          if (isWorkstationSoundWanted()) void seedWorkstationSoundBaseline(queryClient, workstationSoundRef.current)
          if (helloCountRef.current >= 2) {
            // Reconnect thành công sau khi rớt -> invalidate TOÀN BỘ
            queryClient.removeQueries({ queryKey: OPERATIONS_NOTIFICATIONS_QUERY_KEY })
            void queryClient.invalidateQueries()
          }
          console.debug('WS hello', msg.data)
          break

        case 'workstation.update':
          // task 2.23: debounce ~1500ms (payload chỉ là signal, snapshot lấy qua REST)
          scheduleWorkstationsInvalidate()
          // task sound-web S2: tiếng login/tắt máy (theo CHUYỂN trạng thái từng máy; policy lo bão + im 20 s sau hello).
          handleWorkstationUpdateSound(msg.data, workstationSoundRef.current, () =>
            armShutdownTimer(shutdownTimerRef, queryClient, workstationSoundRef.current),
          )
          break

        case 'order.changed':
          // task 2.24: DÙNG CHUNG 1 event cho cả 2 tab của Order Queue — combo mua bằng tiền mặt
          // cũng emit WM_SET_SERVICE_ORDER_COLOR (ComboHandlers.cpp:648) và bridge đã dịch sang
          // `order.changed`, nên chỉ cần thêm queryKey của tab combo, KHÔNG thêm message WS mới.
          // task 2.23: debounce ~1000ms cùng cơ chế.
          scheduleOrdersInvalidate()
          break

        case 'shift.changed':
          scheduleShiftInvalidate()
          break

        case 'member.updated': {
          // Signal-only: số dư thật vẫn lấy qua REST. task 2.44-A3: memberId > 0 ở 6 call-site
          // mới (§16.1-IMPL) cho phép refetch đúng 1 hội viên; 2 nguồn cũ vẫn phát 0 -> refetch rộng.
          const memberId = (msg.data as { memberId?: number } | undefined)?.memberId ?? 0
          void queryClient.invalidateQueries({ queryKey: ['users'] })
          void queryClient.invalidateQueries({
            queryKey: memberId > 0 ? ['user-detail', memberId] : ['user-detail'],
          })
          void queryClient.invalidateQueries({ queryKey: ['workstation-user'] })
          void queryClient.invalidateQueries({ queryKey: ['workstations'] })
          break
        }

        case 'usergroup.changed':
          void queryClient.invalidateQueries({ queryKey: ['user-groups'] })
          break

        case 'promotion.changed':
          void queryClient.invalidateQueries({ queryKey: ['promotions'] })
          break

        case 'webblock.changed':
          void queryClient.invalidateQueries({ queryKey: ['webblock'] })
          break

        case 'paymentwait.changed':
          void queryClient.invalidateQueries({ queryKey: ['payment-wait'] })
          void queryClient.invalidateQueries({ queryKey: ['workstations'] })
          break

        case 'operation.notification.created':
        case 'operation.notification.updated': {
          const notification = msg.data as OperationNotification
          // task sound-web S1: ⚠️ lấy `prevCount` TRƯỚC `setQueryData` bên dưới — đọc cache SAU đó là đọc phải `count` MỚI
          // ⇒ `updated` không bao giờ kêu. Thứ tự: bảng count trong provider → cache react-query; cả hai không có ⇒ undefined
          // ⇒ KHÔNG kêu (vừa reconnect/tải lại — tránh bão sau `hello`).
          const isUpdatedEvent = msg.type === 'operation.notification.updated'
          const prevCount = isUpdatedEvent
            ? (notificationCountsRef.current.get(notification.id) ??
              queryClient
                .getQueryData<OperationNotificationSnapshot>(OPERATIONS_NOTIFICATIONS_QUERY_KEY)
                ?.items.find((item) => item.id === notification.id)?.count)
            : undefined
          if (typeof notification.id === 'string' && typeof notification.count === 'number') {
            notificationCountsRef.current.set(notification.id, notification.count)
          }
          queryClient.setQueryData<OperationNotificationSnapshot>(
            OPERATIONS_NOTIFICATIONS_QUERY_KEY,
            (current) => mergeNotificationEvent(current, notification),
          )
          if (!queryClient.getQueryData(OPERATIONS_NOTIFICATIONS_QUERY_KEY)) {
            void queryClient.invalidateQueries({ queryKey: OPERATIONS_NOTIFICATIONS_QUERY_KEY })
          }
          void invalidateNotificationDomain(queryClient, notification)
          // Loại không biết + không có tiêu đề: ẩn khỏi hộp thông báo thì cũng không báo toast/âm.
          if (msg.type === 'operation.notification.created' && notificationIsDisplayable(notification)) {
            // Thiết lập thông báo (trang /notification-settings): chỉ chặn toast + âm báo, tin vẫn
            // vào hộp thông báo ở trên. `critical` luôn qua (xem shouldAlert).
            const prefs = useNotificationPrefs.getState()
            if (shouldAlert(prefs, notification)) {
              pushToast(notificationDescription(notification), 'info')
              // if (shouldPlaySound(prefs, notification)) playNotificationSound(notification.severity)
            }
            // task sound-web S1: TIẾNG độc lập toast (cue theo `type`, không qua shouldAlert/shouldPlaySound) — chỉ phụ thuộc
            // store `soundPrefs` + cổng `output`. Máy chưa cấu hình ở trình duyệt thường ⇒ im như cũ.
            playForNotification(notification)
          } else if (isUpdatedEvent && notificationIsDisplayable(notification) && shouldSoundOnUpdate(prevCount, notification)) {
            // Tin bị server GỘP (cùng dedupeKey, `count` tăng): kêu lại như MFC nhưng KHÔNG bật lại toast (spam toast là xấu).
            // `count` không đổi (ack/claim/resolve do thu ngân khác bấm) ⇒ không kêu.
            playForNotification(notification)
          }
          break
        }

        case 'chat.message':
        case 'chat.read':
          // Kênh chat Messenger (task chat-v2/C3): payload chỉ là tín hiệu nhẹ {convId,id,dir,kind} /
          // {convId,who,upToId}; danh sách + luồng + badge lấy lại qua REST. Gom debounce vì khách có thể
          // gõ liên tục. `client.message` cũ vẫn chạy song song (xem case bên dưới).
          // Toast tin nhắn (ChatToastHost) cũng đọc từ cùng queryKey `chat` nên tự làm tươi theo lần invalidate này.
          scheduleChatInvalidate()
          // task sound-web S1: khách gửi cho thu ngân (`dir === 2`, SỐ) ⇒ cue `chat`. Một tin sinh cả `chat.message` lẫn notification
          // `client_message` — cùng cue, cooldown 1,5 s chặn kêu đôi.
          if (msg.type === 'chat.message') playForChatMessage(msg.data)
          break

        case 'chat.reaction':
          // task chat-C9 (D4/D5): thả tim chỉ là tín hiệu nhẹ — chỉ làm tươi các luồng tin ĐANG MỞ, sau ≥ 2 s
          // (gộp nhiều tín hiệu; ưu tiên an toàn hơn tốc độ). KHÔNG đụng danh sách hội thoại / badge / nút topbar.
          scheduleChatReactionInvalidate()
          break

        case 'tab.notification':
        case 'client.message':
        case 'pong':
        case 'error':
          console.debug(`WS ${msg.type}`, msg.data)
          break

        // task 2.22r-A: đã bỏ case `workstation.volume*` — WebUI không còn chỉnh âm lượng.

        case 'binary':
          // task 2.7b: nền binary (binary_echo). Ảnh chụp màn hình (2.22r) KHÔNG đi đường này —
          // tải qua REST `POST /workstations/screen/image`.
          console.debug('WS binary frame', (msg.data as ArrayBuffer)?.byteLength, 'bytes')
          break

        default:
          // Ignore unknown types
          break
      }
    })

    return () => {
      unsubscribe()
      if (wsUpdateTimerRef.current) clearTimeout(wsUpdateTimerRef.current)
      if (orderChangedTimerRef.current) clearTimeout(orderChangedTimerRef.current)
      if (chatTimerRef.current) clearTimeout(chatTimerRef.current)
      if (chatReactTimerRef.current) clearTimeout(chatReactTimerRef.current)
      if (shiftTimerRef.current) clearTimeout(shiftTimerRef.current)
      if (shutdownTimerRef.current) clearTimeout(shutdownTimerRef.current)
      shutdownTimerRef.current = null
      shiftTimerRef.current = null
      chatReactTimerRef.current = null
      wsUpdateTimerRef.current = null
      orderChangedTimerRef.current = null
      chatTimerRef.current = null
    }
  }, [queryClient])

  // task sound-web S6: bộ theo dõi `reserved_in_use` toàn cục (không render gì; không poll khi cue tắt).
  // return <>{children}</>
  return (
    <>
      {children}
      <OccupiedBookingSoundWatcher />
    </>
  )
}
