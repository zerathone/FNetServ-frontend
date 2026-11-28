// task staff-roles (SR-3) — client REST cho 11 route vai trò nhân viên.
// Hợp đồng: handoff/HANDOFF_staff-roles-be.md §4.4 (FE KHÔNG đổi hợp đồng). Chỉ chứa kiểu + lời gọi; logic thuần ở
// features/staff-roles/staffRolesModel.ts. Lỗi nghiệp vụ = ApiError (status "0", message tiếng Việt từ máy chủ);
// tính năng tắt = ApiError có `code === 'ROLES_DISABLED'` (đọc từ data.code, KHÔNG so chuỗi message).
import { apiGet, apiPost } from './client'

/** Trạng thái hiển thị của một nhân viên (design §4.1). */
export type StaffRoleState = 'manager' | 'role' | 'drift' | 'custom'

/**
 * `isSystem` / `tier`: máy chủ lưu TINYINT. Hợp đồng chưa nói rõ JSON là số hay bool cho `isSystem`
 * ⇒ nhận cả hai, FE chuẩn hoá bằng `asFlag()` (model) — xem "Câu hỏi cho BE" trong handoff FE.
 */
export interface RoleSummary {
  roleId: number
  code: string
  name: string
  description: string
  isSystem: boolean | number
  tier: number
  rightCount: number
  staffCount: number
}

/** Một nút của cây quyền — cùng hình dạng `GET /staff/rights`. `code`/`parentFunction` có thể là số hoặc chuỗi (trang cũ vẫn String() hết). */
export interface RightsFunction {
  code: string | number
  name: string
  parentFunction: string | number
  level: number
  order: number
  granted: boolean | number
}

export interface RoleDetail {
  roleId: number
  code: string
  name: string
  description: string
  isSystem: boolean | number
  tier: number
  functions: RightsFunction[]
}

export interface RoleSaveRequest {
  /** Vắng hoặc 0 ⇒ tạo mới. */
  roleId?: number
  name: string
  description: string
  functionCodes: string[]
}

export interface RoleSaveResult {
  roleId: number
  affected: number
  skippedDrift: number
  /** staffId áp quyền lỗi (rỗng ở ca thường). Máy chủ cũ không có trường này ⇒ undefined = rỗng. */
  failed?: number[]
}

export interface RoleSuggest {
  roleId: number
  name: string
  /** Độ giống (Jaccard) — hợp đồng chỉ ghi tên `percent`; FE hiểu là 0..100 (xem câu hỏi mở). */
  percent: number
}

export interface StaffRoleRow {
  staffId: number
  username: string
  state: StaffRoleState
  roleId?: number | null
  roleName?: string | null
  extraCount: number
  rightCount: number
  suggest?: RoleSuggest | null
}

export interface RolePreviewItem {
  code: string | number
  name: string
}

export interface RolePreview {
  add: RolePreviewItem[]
  remove: RolePreviewItem[]
  /** Mã quyền lạ (không có trong FunctionTb) — chỉ có mã, không có tên. */
  unknown: Array<string | number>
  /** `remove ∪ unknown` — sẽ thành quyền thêm nếu giữ quyền hiện có. */
  keepAsExtra: Array<string | number>
}

export const staffRolesApi = {
  listRoles: () => apiGet<RoleSummary[]>('/roles'),

  /** `roleId = 0` ⇒ toàn bộ cây với `granted=false` (dùng cho "Tạo vai trò"). */
  getRoleDetail: (roleId: number) => apiGet<RoleDetail>(`/roles/detail?roleId=${roleId}`),

  saveRole: (body: RoleSaveRequest) => apiPost<RoleSaveResult, RoleSaveRequest>('/roles/save', body),

  deleteRole: (roleId: number) => apiPost<{ detached: number }, { roleId: number }>('/roles/delete', { roleId }),

  listStaff: () => apiGet<StaffRoleRow[]>('/staff/role/list'),

  previewAssign: (staffId: number, roleId: number) =>
    apiPost<RolePreview, { staffId: number; roleId: number }>('/staff/role/preview', { staffId, roleId }),

  assignRole: (staffId: number, roleId: number, keepCurrentAsExtra: boolean) =>
    apiPost<{ state: StaffRoleState }, { staffId: number; roleId: number; keepCurrentAsExtra: boolean }>(
      '/staff/role/assign',
      { staffId, roleId, keepCurrentAsExtra },
    ),

  setExtras: (staffId: number, functionCodes: string[]) =>
    apiPost<{ extraCount: number }, { staffId: number; functionCodes: string[] }>('/staff/role/extras', {
      staffId,
      functionCodes,
    }),

  reapplyRole: (staffId: number) =>
    apiPost<{ state: StaffRoleState }, { staffId: number }>('/staff/role/reapply', { staffId }),

  detachRole: (staffId: number) =>
    apiPost<{ state: 'custom' }, { staffId: number }>('/staff/role/detach', { staffId }),

  /** Trả `null` khi không có role nào đủ giống. */
  suggestRole: (staffId: number) => apiGet<RoleSuggest | null>(`/staff/role/suggest?staffId=${staffId}`),
}
