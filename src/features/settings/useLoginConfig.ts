// Cấu hình form đăng nhập máy trạm (task login-config) — đọc `/settings/login` bằng React Query.
import { useQuery } from '@tanstack/react-query'
import {
  getLoginConfig,
  LOGIN_POSITION_CENTER,
  LOGIN_POSITION_LEFT,
  LOGIN_POSITION_RIGHT,
  type LoginPosition,
} from '../../api/settings'

export const LOGIN_CONFIG_QUERY_KEY = ['settings', 'login'] as const

export function useLoginConfigQuery(enabled = true) {
  return useQuery({
    queryKey: LOGIN_CONFIG_QUERY_KEY,
    queryFn: getLoginConfig,
    enabled,
    staleTime: 60_000,
    retry: false,
  })
}

/** Thứ tự + nhãn hiển thị của 3 vị trí; số chỉ dùng nội bộ, người dùng chỉ thấy nhãn tiếng Việt. */
export const LOGIN_POSITION_OPTIONS: ReadonlyArray<{ position: LoginPosition; label: string; description?: string }> = [
  { position: LOGIN_POSITION_LEFT, label: 'Bên trái', description: 'Mặc định' },
  { position: LOGIN_POSITION_CENTER, label: 'Ở giữa' },
  { position: LOGIN_POSITION_RIGHT, label: 'Bên phải' },
]

/** Giá trị lạ (server mới hơn có thêm vị trí) ⇒ coi như mặc định "Bên trái" để radio luôn có một lựa chọn. */
export function normalizeLoginPosition(value: unknown): LoginPosition {
  return LOGIN_POSITION_OPTIONS.find((option) => option.position === value)?.position ?? LOGIN_POSITION_LEFT
}
