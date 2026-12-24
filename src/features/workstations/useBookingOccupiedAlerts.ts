import { useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getBookingList } from '../../api/onlineBooking'
import type { WorkstationRuntime } from '../../api/workstations'
import { useWsStatusStore } from '../../store/wsStatus'
import { toYMD } from '../online-booking/onlineBookingModel'
import {
  DEFAULT_EARLY_LOGIN_MIN,
  findOccupiedBookingAlerts,
  type OccupiedBookingAlert,
} from './bookingOccupiedModel'
import { useWsReservationBoard } from './useWorkstationReservations'

// Nút "Máy đặt trước đang dùng" trên trang Máy trạm. Dữ liệu là phần BỔ SUNG như icon vé: lỗi / thiếu quyền / tính năng tắt ⇒
// không có cảnh báo, trang Máy trạm vẫn chạy bình thường (không báo lỗi, không poll lại khi đã lỗi).

const EMPTY: OccupiedBookingAlert[] = []

function sameAlerts(a: readonly OccupiedBookingAlert[], b: readonly OccupiedBookingAlert[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, i) => item.bookId === b[i].bookId && item.pc === b[i].pc && item.occupant === b[i].occupant)
  )
}

/**
 * `machines` + `serverTimeMs` = ảnh chụp /workstations/runtime mà trang đã tải sẵn (không gọi lại).
 * `nowMs` = giờ trình duyệt của đồng hồ trang, được quy về giờ máy chủ bằng độ lệch của lần tải /board gần nhất.
 */
// task sound-web S6: tham số tuỳ chọn `pollEnabled` (mặc định true ⇒ trang Máy trạm không đổi). Provider âm thanh toàn cục truyền
// `false` khi cue `reserved_in_use` tắt ⇒ không truy vấn gì thêm.
export function useBookingOccupiedAlerts(
  machines: readonly WorkstationRuntime[],
  serverTimeMs: number | null,
  nowMs: number,
  pollEnabled: boolean = true,
): OccupiedBookingAlert[] {
  const connected = useWsStatusStore((state) => state.connected)
  const boardQuery = useWsReservationBoard({ enabled: pollEnabled })
  const board = boardQuery.data
  const enabled = pollEnabled && board?.enabled === true

  // Đơn bắt đầu từ hôm qua (đơn qua đêm) tới ngày mai (báo trước giờ bắt đầu có thể rơi vào cuối hôm nay). Khoá theo NGÀY.
  const today = new Date(nowMs)
  const fromDate = toYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))
  const toDate = toYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))
  const bookingsQuery = useQuery({
    queryKey: ['ws-occupied-bookings', fromDate, toDate],
    queryFn: () => getBookingList({ status: 'confirmed', fromDate, toDate, limit: 200 }),
    enabled,
    refetchInterval: (q) => (q.state.status === 'error' ? false : connected ? 30_000 : 10_000),
    retry: false,
  })

  const items = bookingsQuery.data?.items
  const earlyLoginMin = board?.earlyLoginMin ?? DEFAULT_EARLY_LOGIN_MIN
  const dataUpdatedAt = boardQuery.dataUpdatedAt
  const tick = Math.floor(nowMs / 10_000) // làm tròn 10 giây: không tính lại mỗi giây khi trang chạy đồng hồ
  const stableRef = useRef<OccupiedBookingAlert[]>(EMPTY)

  return useMemo(() => {
    let next = EMPTY
    if (enabled && board && items && serverTimeMs != null) {
      const serverAtFetch = Date.parse(board.serverTime)
      const drift = Number.isNaN(serverAtFetch) ? 0 : serverAtFetch - dataUpdatedAt
      next = findOccupiedBookingAlerts(items, machines, earlyLoginMin, tick * 10_000 + drift, serverTimeMs)
    }
    // Giữ ĐÚNG tham chiếu cũ khi nội dung không đổi: tránh dựng lại thanh nút mỗi 10 giây.
    if (!sameAlerts(stableRef.current, next)) stableRef.current = next.length === 0 ? EMPTY : next
    return stableRef.current
  }, [enabled, board, items, machines, earlyLoginMin, dataUpdatedAt, tick, serverTimeMs])
}
