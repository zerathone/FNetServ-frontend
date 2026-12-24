import type { QueryClient } from '@tanstack/react-query'
import { getWorkstationsRuntime, type WorkstationsRuntimeSnapshot } from '../../api/workstations'
import { OPERATIONS_NOTIFICATIONS_QUERY_KEY, type OperationNotificationSnapshot } from '../../api/notifications'
import { isFullShell } from '../../shell/fnetShell'
import { useSoundOutput } from '../../store/soundOutput'
import { useSoundPrefs } from '../../store/soundPrefs'
import { playCue } from './soundEngine'
import { isCueEnabled, resolveEffectiveEnabled } from './soundPrefsModel'
import {
  hasActiveWorkstationWarning,
  parseWorkstationUpdate,
  type WorkstationSoundTracker,
} from './workstationSoundModel'

// task sound-web S2 — lớp NỐI (có store/react-query/engine) cho `workstationSoundModel` (thuần). Dùng bởi ServerEventsProvider.

const SHUTDOWN_POLL_MS = 1000

/** Âm thanh hiệu lực đang bật VÀ ít nhất một trong hai cue login/shutdown đang bật. */
export function isWorkstationSoundWanted(): boolean {
  const prefs = useSoundPrefs.getState()
  const effective = resolveEffectiveEnabled({
    enabled: prefs.enabled,
    output: useSoundOutput.getState().output,
    fullShell: isFullShell(),
  })
  return effective && (isCueEnabled(prefs, 'login') || isCueEnabled(prefs, 'shutdown'))
}

/**
 * Điền trạng thái nền cho các máy chưa biết (một lần REST `/workstations/runtime`, dùng chung cache trang Máy trạm, KHÔNG poll).
 * Cần vì máy rảnh không phát sự kiện nào cho tới lúc có khách đăng nhập: không có nền thì lần đăng nhập đầu của mỗi máy bị bỏ lỡ.
 * Lỗi mạng / thiếu quyền ⇒ bỏ qua (chỉ mất lần kêu đầu của từng máy, tracker vẫn chạy bằng sự kiện WS).
 */
export async function seedWorkstationSoundBaseline(queryClient: QueryClient, tracker: WorkstationSoundTracker): Promise<void> {
  try {
    const data = await queryClient.fetchQuery<WorkstationsRuntimeSnapshot>({
      queryKey: ['workstations'],
      queryFn: getWorkstationsRuntime,
      staleTime: 10_000,
    })
    const items = Array.isArray(data) ? data : data?.items
    if (Array.isArray(items)) tracker.seed(items)
  } catch {
    // âm thanh chỉ là phụ trợ
  }
}

/** Một `workstation.update` ⇒ (có thể) kêu `login`; ca `shutdown` được hẹn xác nhận. Không bao giờ ném lỗi. */
export function handleWorkstationUpdateSound(
  data: unknown,
  tracker: WorkstationSoundTracker,
  onShutdownPending: () => void,
): void {
  try {
    const update = parseWorkstationUpdate(data)
    if (!update) return
    const { login } = tracker.observe(update, Date.now())
    if (login) playCue('login', 'normal', 'attention')
    if (tracker.pendingCount() > 0) onShutdownPending()
  } catch (error) {
    console.warn('[sound] workstation.update that bai (bo qua)', error)
  }
}

/** Xác nhận các ca `shutdown` đã chờ đủ (máy vẫn DISCONNECT, không có cảnh báo mở) ⇒ mỗi máy một lệnh, policy lo chống bão. */
export function flushShutdownSounds(queryClient: QueryClient, tracker: WorkstationSoundTracker): void {
  try {
    const snapshot = queryClient.getQueryData<OperationNotificationSnapshot>(OPERATIONS_NOTIFICATIONS_QUERY_KEY)
    const due = tracker.collectDueShutdowns(Date.now(), (host) => hasActiveWorkstationWarning(snapshot?.items, host))
    for (let i = 0; i < due.length; i += 1) playCue('shutdown', 'normal', 'attention')
  } catch (error) {
    console.warn('[sound] xac nhan shutdown that bai (bo qua)', error)
  }
}

/** Hẹn kiểm tra mỗi giây khi còn ca chờ; tự dừng khi hết. `timerRef` do provider giữ để dọn. */
export function armShutdownTimer(
  timerRef: { current: ReturnType<typeof setTimeout> | null },
  queryClient: QueryClient,
  tracker: WorkstationSoundTracker,
): void {
  if (timerRef.current !== null) return
  timerRef.current = setTimeout(function tick() {
    timerRef.current = null
    flushShutdownSounds(queryClient, tracker)
    if (tracker.pendingCount() > 0) timerRef.current = setTimeout(tick, SHUTDOWN_POLL_MS)
  }, SHUTDOWN_POLL_MS)
}
