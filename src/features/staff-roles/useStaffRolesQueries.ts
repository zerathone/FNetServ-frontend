import { useQuery, useQueryClient } from '@tanstack/react-query'
import { staffRolesApi } from '../../api/staffRoles'
import { isRolesDisabled } from './staffRolesModel'

/** Không thử lại khi tính năng tắt (kết quả chắc chắn như nhau); lỗi khác thử lại đúng một lần. */
const retryUnlessDisabled = (failureCount: number, error: unknown) => !isRolesDisabled(error) && failureCount < 1

export const ROLES_KEY = ['roles'] as const
export const STAFF_ROLES_KEY = ['staffRoles'] as const

export function useRolesQuery() {
  return useQuery({ queryKey: ROLES_KEY, queryFn: () => staffRolesApi.listRoles(), retry: retryUnlessDisabled })
}

export function useStaffRoleListQuery() {
  return useQuery({ queryKey: STAFF_ROLES_KEY, queryFn: () => staffRolesApi.listStaff(), retry: retryUnlessDisabled })
}

/**
 * Chi tiết một vai trò (kèm cây quyền). Tắt tự làm mới khi quay lại cửa sổ: bản nháp đang soạn không được bị đè.
 * `roleId = 0` ⇒ cây trống để tạo mới.
 */
export function useRoleDetailQuery(roleId: number | null) {
  return useQuery({
    queryKey: ['roles', 'detail', roleId],
    queryFn: () => staffRolesApi.getRoleDetail(roleId as number),
    enabled: roleId !== null,
    refetchOnWindowFocus: false,
    retry: retryUnlessDisabled,
  })
}

/** Mọi thứ phụ thuộc vai trò sau một lần ghi: danh sách vai trò, danh sách nhân viên, quyền ở trang Phân quyền nhân viên. */
export function useInvalidateRoleData() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ROLES_KEY }),
      queryClient.invalidateQueries({ queryKey: STAFF_ROLES_KEY }),
      queryClient.invalidateQueries({ queryKey: ['staffRights'] }),
    ])
}
