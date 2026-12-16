import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRolesFeature, updateRolesFeature } from '../../api/settings'
import { Button, InlineAlert, StateView, Switch } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { useInvalidateRoleData } from '../staff-roles/useStaffRolesQueries'
import { SettingsConfirmDialog } from './SettingsConfirmDialog'
import { OpsErrorState } from './SettingsOpsKit'
import {
  DISABLE_CONSEQUENCES,
  EMPTY_CASHIER_WARNING,
  ROLES_FEATURE_MALFORMED,
  describeRolesFeatureSaveError,
  enabledSummary,
  isForbiddenError,
  isRolesFeatureDirty,
  mergeSaveResult,
  normalizeRolesFeature,
  shouldWarnEmptyCashier,
  type RolesFeatureState,
} from './rolesFeatureModel'

const QUERY_KEY = ['settings', 'roles'] as const

/**
 * Cài đặt → Bảo mật và lưu trữ → "Vai trò nhân viên" (GET|POST /settings/roles, chỉ ADMIN). Công tắc cờ INT_ROLES_ENABLE:
 * bật thì trang Vai trò nhân viên hoạt động và vai trò được áp xuống quyền nhân viên; tắt thì mọi nhân viên GIỮ NGUYÊN quyền
 * hiện có (RightTb không bao giờ bị thay thế), chỉ chức năng quản lý vai trò ngừng. Dạng draft + nút Lưu như các khối settings-opts;
 * TẮT phải xác nhận, BẬT áp dụng ngay (không đổi quyền ai).
 */
export function RolesFeatureSection({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient()
  const invalidateRoleData = useInvalidateRoleData()
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async (): Promise<RolesFeatureState> => {
      const state = normalizeRolesFeature(await getRolesFeature())
      if (state === null) throw new Error(ROLES_FEATURE_MALFORMED)
      return state
    },
    retry: false,
  })
  const [draft, setDraft] = useState<boolean | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const data = query.data
  const checked = draft ?? data?.enabled ?? false
  const dirty = isRolesFeatureDirty(data?.enabled, draft)

  const mutation = useMutation({
    mutationFn: (enabled: boolean) => updateRolesFeature({ enabled }),
    onSuccess: (result, enabled) => {
      const confirmed = result?.enabled ?? enabled
      queryClient.setQueryData<RolesFeatureState>(QUERY_KEY, (previous) => mergeSaveResult(previous, { enabled: confirmed }))
      setDraft(null)
      setConfirmOpen(false)
      pushToast(
        confirmed
          ? 'Đã bật tính năng vai trò nhân viên.'
          : 'Đã tắt tính năng vai trò nhân viên. Nhân viên giữ nguyên quyền hiện có.',
        'success',
      )
      // Số quyền Thu ngân + trang /staff-roles, banner /staff-rights cập nhật ngay, không cần tải lại trang.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
      void invalidateRoleData()
    },
    onError: (err: Error) => {
      setConfirmOpen(false)
      pushToast(describeRolesFeatureSaveError(err), 'error')
      // Mất phản hồi vẫn có thể là máy chủ đã đổi ⇒ đọc lại giá trị thật.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    },
  })

  const requestSave = (event: FormEvent) => {
    event.preventDefault()
    if (!isAdmin || !dirty) return
    if (checked) mutation.mutate(true)
    else setConfirmOpen(true)
  }

  // GET cũng Admin-only: không phải Admin ⇒ `forbidden` ⇒ ẩn hẳn khối (không toast, không làm vỡ trang Cài đặt).
  if (isForbiddenError(query.error)) return null

  return (
    <form id="setting-roles-feature" className="settings-section settings-section--compact" onSubmit={requestSave}>
      <header>
        <h2>Vai trò nhân viên</h2>
        <p>
          Gom quyền thành vai trò (ví dụ Thu ngân) rồi gán cho nhân viên thay vì tick từng quyền. Quyền hiệu lực của nhân viên vẫn do
          bảng quyền hiện có quyết định nên giao diện cơ bản và Web đều thấy như nhau.
        </p>
      </header>
      {isAdmin ? null : <InlineAlert tone="warning">Chỉ quản trị viên được đổi cài đặt này.</InlineAlert>}
      {query.isLoading ? (
        <StateView title="Đang tải cấu hình" />
      ) : query.isError || !data ? (
        <OpsErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div className="settings-toggle-list">
            <Switch
              checked={checked}
              savedChecked={data.enabled}
              onCheckedChange={setDraft}
              disabled={!isAdmin || mutation.isPending}
              label="Bật tính năng vai trò nhân viên"
              description="Bật = mở trang Vai trò nhân viên và áp quyền theo vai trò xuống nhân viên. Tắt = nhân viên đã gán vai trò vẫn giữ nguyên quyền hiện có (không ai mất quyền), chỉ chức năng quản lý vai trò ngừng hoạt động."
            />
          </div>
          {shouldWarnEmptyCashier(checked, data.cashierRightsCount) ? (
            <InlineAlert tone="warning">
              {EMPTY_CASHIER_WARNING}{' '}
              {data.enabled ? (
                <Link to="/staff-roles">Mở trang Vai trò nhân viên (tab Vai trò)</Link>
              ) : (
                <span>Lưu cài đặt này rồi mở trang Vai trò nhân viên để thiết lập.</span>
              )}
            </InlineAlert>
          ) : null}
          <p className="ops-hint">
            {enabledSummary(data)} Bật hoặc tắt có hiệu lực ngay trên máy chủ. Tắt không xóa vai trò hay quyền của ai; menu Web và giao diện cơ bản
            của nhân viên chỉ đổi sau khi họ đăng nhập lại.
          </p>
          <footer>
            <Button
              type="submit"
              variant="primary"
              disabled={!isAdmin || !dirty}
              loading={mutation.isPending && !confirmOpen}
            >
              Lưu cài đặt vai trò
            </Button>
          </footer>
        </>
      )}
      <SettingsConfirmDialog
        open={confirmOpen}
        title="Tắt tính năng vai trò nhân viên?"
        consequences={DISABLE_CONSEQUENCES}
        confirmLabel="Tắt tính năng"
        danger
        pending={mutation.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => mutation.mutate(false)}
      />
    </form>
  )
}
