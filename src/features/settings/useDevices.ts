import { useQuery } from '@tanstack/react-query'
import { getDeviceApprovalFlag, listDevices } from '../../api/devices'

export const DEVICE_FLAG_KEY = ['settings', 'device-approval'] as const
export const DEVICE_LIST_KEY = ['security', 'devices'] as const

/** Công tắc "Duyệt thiết bị" (GET /settings/device-approval). Không tự refetch: chỉ đổi khi admin bấm. */
export function useDeviceFlag() {
  return useQuery({ queryKey: DEVICE_FLAG_KEY, queryFn: getDeviceApprovalFlag, retry: false })
}

/**
 * Danh sách thiết bị (GET /security/devices). Hook chỉ được mount khi khối Cài đặt → Bảo mật đang hiển thị nên "polling 10 giây"
 * tự dừng khi rời mục; tab trình duyệt ẩn cũng không gọi (`refetchIntervalInBackground: false`).
 */
export function useDeviceList() {
  return useQuery({
    queryKey: DEVICE_LIST_KEY,
    queryFn: listDevices,
    retry: false,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  })
}
