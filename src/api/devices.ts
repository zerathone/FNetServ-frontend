import { apiGet, apiPost, apiPut } from './client'

/**
 * task device-approval-fe — API duyệt thiết bị web (hợp đồng thật ở handoff/HANDOFF_device-approval-BE.md).
 * Chỉ admin (gồm sysadmin). Id thiết bị nằm trong body JSON, không có path-param. Lỗi trả HTTP 200 + status "0" nên
 * `ApiError.message` chính là mã lỗi của máy chủ (vd `device_limit_reached`).
 */

/** 0 = chờ duyệt, 1 = đã duyệt, 2 = bị chặn. */
export type DeviceStatus = 0 | 1 | 2

export type WebDevice = {
  id: number
  name: string
  userAgent: string
  ip: string
  status: DeviceStatus
  /** Chuỗi giờ máy chủ "YYYY-MM-DD HH:MM:SS" hoặc null — không đổi múi giờ. */
  createdAt: string | null
  approvedAt: string | null
  /** Tên người duyệt (có thể là "sysadmin"). */
  approvedBy: string | null
  lastSeenAt: string | null
  lastStaffName: string | null
  sessionCount: number
  isCurrent: boolean
}

export type DeviceList = {
  devices: WebDevice[]
  pendingCount: number
  approvedCount: number
  /** Giới hạn thiết bị được duyệt — luôn đọc từ máy chủ, không hardcode. */
  maxApproved: number
}

export type DeviceApprovalFlag = {
  enabled: boolean
  /** Chỉ có khi vừa bật (0 → 1): số phiên LAN chưa được duyệt đã bị đăng xuất. */
  kickedSessions?: number
}

export const getDeviceApprovalFlag = () => apiGet<DeviceApprovalFlag>('/settings/device-approval')
export const setDeviceApprovalFlag = (enabled: boolean) =>
  apiPut<DeviceApprovalFlag, { enabled: boolean }>('/settings/device-approval', { enabled })

export const listDevices = () => apiGet<DeviceList>('/security/devices')

export type DeviceAction = 'approve' | 'reject' | 'signout' | 'revoke'

export const runDeviceAction = (action: DeviceAction, id: number) =>
  apiPost<{ id: number; status?: number; kickedSessions?: number }, { id: number }>(`/security/devices/${action}`, { id })

export const renameDevice = (id: number, name: string) =>
  apiPost<{ id: number; name: string }, { id: number; name: string }>('/security/devices/rename', { id, name })
