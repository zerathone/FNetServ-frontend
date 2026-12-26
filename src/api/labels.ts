import { apiPost } from './client'

// task labels-3 (bản rút gọn) — danh mục nhãn + nhãn hội viên ("Nguồn khách").
// Hợp đồng: handoff/HANDOFF_labels-1-core.md mục 4.3 (5 route). Phía dịch vụ (`/label/service/*`) CHƯA có — không khai báo ở đây.
// Tách khỏi `users.ts`: nguồn khách ghi qua `/label/member/set` RIÊNG, độc lập `PUT /user` và `expectedVersion`.

/** Server trả cờ dạng số 0/1 (có thể là bool ở vài route) — đọc bằng `labelFlag` trong labelsModel. */
export type LabelFlag = number | boolean

export type LabelItem = {
  labelId: number
  code: string
  name: string
  description: string
  color: string
  sortOrder: number
  active: LabelFlag
  isSystem: LabelFlag
}

export type LabelGroup = {
  labelId: number
  code: string
  name: string
  description: string
  /** 1 = hội viên, 2 = hàng hoá (đợt này web chỉ dùng 1). */
  appliesTo: number
  /** 1 = chọn một, 2 = chọn nhiều. */
  selectMode: number
  isRequired: LabelFlag
  color: string
  sortOrder: number
  active: LabelFlag
  isSystem: LabelFlag
  labels: LabelItem[]
}

export type LabelCatalog = { groups: LabelGroup[] }

export function getLabelCatalog(includeInactive: boolean) {
  return apiPost<LabelCatalog, { includeInactive: boolean }>('/label/catalog/list', { includeInactive })
}

/** Tạo: có `parentId` + `code`. Sửa: có `labelId` (KHÔNG gửi `code` — mã bất biến). */
export type LabelSaveBody = {
  labelId?: number
  /** 0 = tạo nhóm; > 0 = tạo nhãn thuộc nhóm. */
  parentId?: number
  code?: string
  name: string
  description?: string
  color?: string
  sortOrder?: number
  /** Chỉ nhóm. */
  appliesTo?: number
  selectMode?: number
  isRequired?: number
}

export function saveLabel(body: LabelSaveBody) {
  return apiPost<{ labelId: number; created: boolean }, LabelSaveBody>('/label/catalog/save', body)
}

/** Nhãn/nhóm `isSystem=1` không tắt được (lỗi `system_label`). */
export function setLabelActive(body: { labelId: number; active: 0 | 1 }) {
  return apiPost<{ labelId: number; active: LabelFlag }, typeof body>('/label/catalog/set-active', body)
}

export type MemberLabelGroup = {
  groupId: number
  labelIds: number[]
  /** 0 = hệ thống tự gán (vd FZONE khi hội viên tự đăng ký qua mobile). */
  staffId: number
  createDate: string
}

export type MemberLabels = { userId: number; groups: MemberLabelGroup[] }

export function getMemberLabels(userId: number) {
  return apiPost<MemberLabels, { userId: number }>('/label/member/get', { userId })
}

/** `labelIds: []` = xoá nhãn của nhóm đó ("Chưa rõ"). */
export function setMemberLabels(body: { userId: number; groupId: number; labelIds: number[] }) {
  return apiPost<{ userId: number; groupId: number; labelIds: number[] }, typeof body>('/label/member/set', body)
}
