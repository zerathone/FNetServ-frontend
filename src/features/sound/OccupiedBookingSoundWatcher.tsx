import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getWorkstationsRuntime } from '../../api/workstations'
import { isFullShell } from '../../shell/fnetShell'
import { useAuthStore } from '../../store/auth'
import { useSoundOutput } from '../../store/soundOutput'
import { useSoundPrefs } from '../../store/soundPrefs'
import { useWsStatusStore } from '../../store/wsStatus'
import { useBookingOccupiedAlerts } from '../workstations/useBookingOccupiedAlerts'
import { createOccupiedAlertTracker, occupiedSoundActive } from './occupiedAlertSoundModel'
import { playCue } from './soundEngine'
import { isCueEnabled, resolveEffectiveEnabled } from './soundPrefsModel'

// task sound-web S6 — tiếng `reserved_in_use` từ MỌI trang (không chỉ khi đang mở trang Máy trạm). Tái dùng ĐÚNG nguồn của nút
// "Máy đặt trước đang dùng": `useBookingOccupiedAlerts` (cùng queryKey ['ws-reservations'] / ['ws-occupied-bookings'] / ['workstations'],
// cùng nhịp 30 s khi WS nối, 10 s / 5 s khi mất WS) — react-query gộp request trùng khi trang Máy trạm cũng đang mở.
// CHỈ poll khi cue đang bật (`occupiedSoundActive`); cue tắt ⇒ cả ba truy vấn `enabled:false`, không thêm request nào.
// Không render gì; mount một lần trong ServerEventsProvider.

const TICK_MS = 10_000
const EMPTY_MACHINES: never[] = []

export function OccupiedBookingSoundWatcher() {
  const queryClient = useQueryClient()
  const token = useAuthStore((state) => state.token)
  const prefEnabled = useSoundPrefs((state) => state.enabled)
  const cueEnabled = useSoundPrefs((state) => isCueEnabled(state, 'reserved_in_use'))
  const output = useSoundOutput((state) => state.output)
  const connected = useWsStatusStore((state) => state.connected)
  const [now, setNow] = useState(() => Date.now())
  const trackerRef = useRef(createOccupiedAlertTracker())

  const effectiveEnabled = resolveEffectiveEnabled({ enabled: prefEnabled, output, fullShell: isFullShell() })
  const active = occupiedSoundActive({ hasToken: Boolean(token), effectiveEnabled, cueEnabled })

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [active])

  // Cùng khoá + hàm + nhịp với trang Máy trạm (WorkstationWorkspace) ⇒ dùng chung cache.
  const snapshotQuery = useQuery({
    queryKey: ['workstations'],
    queryFn: getWorkstationsRuntime,
    enabled: active,
    refetchInterval: connected ? 30_000 : 5_000,
  })
  const snapshot = Array.isArray(snapshotQuery.data) ? null : snapshotQuery.data
  const alerts = useBookingOccupiedAlerts(snapshot?.items ?? EMPTY_MACHINES, snapshot?.serverTimeMs ?? null, now, active)

  // "Đã tải đủ" = có ảnh chụp máy + bảng đặt máy + danh sách đơn. Chưa đủ thì danh sách cảnh báo rỗng là do CHƯA có dữ liệu,
  // không phải do hết cảnh báo ⇒ không được đưa vào bộ chống lặp (nếu không, tải xong lại bị tính là "mới").
  const ready =
    active &&
    snapshot != null &&
    queryClient.getQueryData(['ws-reservations']) !== undefined &&
    queryClient.getQueriesData({ queryKey: ['ws-occupied-bookings'] }).some(([, data]) => data !== undefined)

  useEffect(() => {
    if (!active) {
      trackerRef.current.reset()
      return
    }
    if (!ready) return
    const fresh = trackerRef.current.observe(alerts, Date.now())
    // Nhiều cảnh báo mới cùng nhịp vẫn chỉ MỘT tiếng.
    if (fresh.length > 0) playCue('reserved_in_use', 'normal', 'attention')
  }, [active, ready, alerts])

  return null
}
