import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import {
  staffRolesApi,
  type RoleDetail,
  type RolePreview,
  type RoleSummary,
  type StaffRoleRow,
  type RightsFunction,
} from '../../api/staffRoles'
import { staffRightsApi } from '../../api/staffRights'
import { Button, ConfirmAction, Dialog, InlineAlert, Select } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { RightsTree } from './RightsTree'
import { buildRightsTree, extrasToSend, grantedCodes, sameCodeSet } from './rightsTreeModel'
import {
  DRIFT_MESSAGE,
  assignResultMessage,
  describeRolesError,
  extrasResultMessage,
  isDriftError,
  summarizePreview,
} from './staffRolesModel'
import { STAFF_ROLES_KEY, useInvalidateRoleData, useRoleDetailQuery } from './useStaffRolesQueries'
import './staff-roles.css'

function reportError(error: unknown, invalidate: () => Promise<unknown>) {
  const message = describeRolesError(error)
  // Tính năng tắt: không toast đỏ. Với MỌI lỗi ghi đều làm mới dữ liệu: máy chủ có thể đã ghi một phần (vd APPLY_FAILED — vai trò/
  // quyền thêm đã lưu nhưng áp lỗi) hoặc trạng thái đã đổi (NO_ROLE, STAFF_NOT_FOUND…) ⇒ danh sách phải hiện trạng thái thật để
  // nút "Áp lại" (chỉ có khi `drift`) xuất hiện và làm theo được lời khuyên của máy chủ.
  void invalidate()
  if (message !== null) pushToast(message, 'error')
}

const itemText = (code: string | number, name?: string) => (name ? `${code} — ${name}` : String(code))

// ---------------------------------------------------------------------------------------------
// Chuyển sang vai trò…
// ---------------------------------------------------------------------------------------------

type AssignRoleDialogProps = {
  staff: StaffRoleRow
  /** Đã loại vai trò Quản lý (tier=1). */
  roles: readonly RoleSummary[]
  initialRoleId?: number
  onClose: () => void
}

export function AssignRoleDialog({ staff, roles, initialRoleId, onClose }: AssignRoleDialogProps) {
  const invalidate = useInvalidateRoleData()
  const labelId = useId()
  const keepId = useId()
  const [roleId, setRoleId] = useState(initialRoleId && roles.some((r) => r.roleId === initialRoleId) ? initialRoleId : 0)
  // Mặc định BẬT: không ai mất quyền đột ngột giữa ca (design §5.1).
  const [keepCurrent, setKeepCurrent] = useState(true)
  const role = roles.find((r) => r.roleId === roleId) ?? null

  const previewQuery = useQuery({
    queryKey: [...STAFF_ROLES_KEY, 'preview', staff.staffId, roleId],
    queryFn: () => staffRolesApi.previewAssign(staff.staffId, roleId),
    enabled: roleId > 0,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

  const assignMutation = useMutation({
    mutationFn: () => staffRolesApi.assignRole(staff.staffId, roleId, keepCurrent),
    onSuccess: () => {
      pushToast(assignResultMessage(staff.username, role?.name ?? ''), 'success')
      void invalidate()
      onClose()
    },
    onError: (error) => reportError(error, invalidate),
  })

  const summary = previewQuery.data ? summarizePreview(previewQuery.data, keepCurrent) : null
  const busy = assignMutation.isPending

  return (
    <Dialog
      open
      size="md"
      title={`Chuyển ${staff.username} sang vai trò`}
      description="Xem trước quyền sẽ thêm và bớt rồi mới xác nhận."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={busy}
            disabled={roleId <= 0 || !previewQuery.data}
            onClick={() => assignMutation.mutate()}
          >
            Chuyển vai trò
          </Button>
        </>
      }
    >
      <div className="role-dialog__stack">
        <div className="field compact-field">
          <span id={labelId}>Vai trò mới</span>
          <Select
            aria-labelledby={labelId}
            value={roleId > 0 ? String(roleId) : ''}
            onChange={(event: { target: { value: string } }) => setRoleId(Number(event.target.value) || 0)}
          >
            <option value="">Chọn vai trò…</option>
            {roles.map((r) => (
              <option key={r.roleId} value={String(r.roleId)}>
                {r.name}
              </option>
            ))}
          </Select>
        </div>

        <label className="role-dialog__check" htmlFor={keepId}>
          <input id={keepId} type="checkbox" checked={keepCurrent} onChange={(e) => setKeepCurrent(e.target.checked)} />
          <span>Giữ quyền hiện có ngoài vai trò dưới dạng quyền thêm</span>
        </label>

        {roleId <= 0 ? (
          <p className="staff-roles__muted">Chọn một vai trò để xem trước thay đổi quyền.</p>
        ) : previewQuery.isLoading ? (
          <p role="status" className="staff-roles__muted">Đang tính thay đổi quyền…</p>
        ) : previewQuery.isError ? (
          <InlineAlert tone="danger">
            {describeRolesError(previewQuery.error) ?? 'Tính năng vai trò chưa được bật.'}{' '}
            <Button type="button" variant="secondary" onClick={() => void previewQuery.refetch()}>
              Thử lại
            </Button>
          </InlineAlert>
        ) : previewQuery.data && summary ? (
          <PreviewBlocks preview={previewQuery.data} keepCurrent={keepCurrent} summary={summary} />
        ) : null}
      </div>
    </Dialog>
  )
}

function PreviewBlocks({
  preview,
  keepCurrent,
  summary,
}: {
  preview: RolePreview
  keepCurrent: boolean
  summary: ReturnType<typeof summarizePreview>
}) {
  const outsideNote = keepCurrent ? 'sẽ giữ thành quyền thêm' : 'sẽ bị gỡ'
  return (
    <div className="role-dialog__preview" aria-label="Xem trước thay đổi quyền">
      <section className="role-dialog__block">
        <h3>Quyền sẽ được thêm ({summary.addCount})</h3>
        {preview.add.length === 0 ? (
          <span className="staff-roles__muted">Không có.</span>
        ) : (
          <ul>
            {preview.add.map((i) => (
              <li key={String(i.code)}>{itemText(i.code, i.name)}</li>
            ))}
          </ul>
        )}
      </section>
      <section className={`role-dialog__block${keepCurrent ? '' : ' is-warning'}`}>
        <h3>
          Quyền ngoài vai trò — {outsideNote} ({summary.removeCount})
        </h3>
        {preview.remove.length === 0 ? (
          <span className="staff-roles__muted">Không có.</span>
        ) : (
          <ul>
            {preview.remove.map((i) => (
              <li key={String(i.code)}>{itemText(i.code, i.name)}</li>
            ))}
          </ul>
        )}
      </section>
      <section className={`role-dialog__block${keepCurrent ? '' : ' is-warning'}`}>
        <h3>
          Mã quyền lạ (không có trong danh mục) — {outsideNote} ({summary.unknownCount})
        </h3>
        {preview.unknown.length === 0 ? (
          <span className="staff-roles__muted">Không có.</span>
        ) : (
          <ul>
            {preview.unknown.map((code) => (
              <li key={String(code)}>{itemText(code)}</li>
            ))}
          </ul>
        )}
      </section>
      {!keepCurrent && summary.removedCount > 0 ? (
        <InlineAlert tone="warning">
          {summary.removedCount} quyền hiện có của nhân viên sẽ bị gỡ. Bật lại ô giữ quyền hiện có nếu không muốn mất quyền nào.
        </InlineAlert>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Quyền thêm…
// ---------------------------------------------------------------------------------------------

type ExtrasDialogProps = {
  staff: StaffRoleRow
  onClose: () => void
  /** Từ thông báo "đã lệch": đóng hộp này rồi mở hộp Áp lại vai trò. */
  onReapply: () => void
  /** Từ thông báo "đã lệch": đóng hộp này rồi mở hộp Chuyển vai trò (vai trò hiện tại chọn sẵn, giữ quyền hiện có). */
  onAssign: () => void
}

/**
 * Thông báo nhân viên đã lệch vai trò + 2 lối đi sẵn có. `/staff/role/extras` từ chối nhân viên `drift` (code DRIFT, không ghi gì)
 * nên KHÔNG có nút lưu ở đây. Trạng thái `drift` luôn lấy từ `state` do máy chủ trả — FE không tự suy.
 */
function DriftNotice({ onReapply, onAssign }: { onReapply: () => void; onAssign: () => void }) {
  return (
    <div className="role-dialog__stack">
      <InlineAlert tone="warning">{DRIFT_MESSAGE}</InlineAlert>
      <div className="role-editor__actions">
        <Button type="button" variant="warning-outline" onClick={onReapply}>
          Áp lại vai trò
        </Button>
        <Button type="button" variant="primary" onClick={onAssign}>
          Gán lại vai trò (giữ quyền hiện có)
        </Button>
      </div>
    </div>
  )
}

/** Cây quyền của nhân viên: mã do vai trò cung cấp luôn tick + khoá; tick thêm = quyền thêm. */
export function ExtrasDialog({ staff, onClose, onReapply, onAssign }: ExtrasDialogProps) {
  const invalidate = useInvalidateRoleData()
  // Máy chủ trả DRIFT khi FE còn tưởng "role" (danh sách cũ) ⇒ chuyển sang cùng thông báo + tải lại danh sách nhân viên.
  const [driftSeen, setDriftSeen] = useState(false)
  const isDrift = staff.state === 'drift' || driftSeen

  const rightsQuery = useQuery({
    queryKey: [...STAFF_ROLES_KEY, 'extras', staff.staffId],
    queryFn: async () => {
      const response = await staffRightsApi.getRights(staff.staffId)
      const functions: RightsFunction[] = response.functions || []
      return functions
    },
    enabled: !isDrift,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const roleQuery = useRoleDetailQuery(isDrift ? null : (staff.roleId ?? null))

  const loading = rightsQuery.isLoading || roleQuery.isLoading
  const failed = rightsQuery.isError || roleQuery.isError || (!loading && (!rightsQuery.data || !roleQuery.data))

  return (
    <Dialog open size="lg" title={`Quyền thêm cho ${staff.username}`} description={staff.roleName ? `Vai trò: ${staff.roleName}` : undefined} onClose={onClose}>
      {isDrift ? (
        <DriftNotice onReapply={onReapply} onAssign={onAssign} />
      ) : loading ? (
        <p role="status" className="staff-roles__muted">Đang tải quyền hạn…</p>
      ) : failed || !rightsQuery.data || !roleQuery.data ? (
        <InlineAlert tone="danger">
          {describeRolesError(rightsQuery.error ?? roleQuery.error) ?? 'Không tải được quyền hạn.'}{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void rightsQuery.refetch()
              void roleQuery.refetch()
            }}
          >
            Thử lại
          </Button>
        </InlineAlert>
      ) : (
        <ExtrasForm
          staff={staff}
          functions={rightsQuery.data}
          role={roleQuery.data}
          onClose={onClose}
          onDrift={() => {
            setDriftSeen(true)
            void invalidate() // làm mới danh sách nhân viên để chip đổi sang "đã chỉnh tay"
          }}
        />
      )}
    </Dialog>
  )
}

function ExtrasForm({
  staff,
  functions,
  role,
  onClose,
  onDrift,
}: {
  staff: StaffRoleRow
  functions: RightsFunction[]
  role: RoleDetail
  onClose: () => void
  onDrift: () => void
}) {
  const invalidate = useInvalidateRoleData()
  const roleCodes = useMemo(() => grantedCodes(role.functions), [role.functions])
  const { nodeMap } = useMemo(() => buildRightsTree(functions), [functions])
  const initial = useMemo(() => {
    const set = grantedCodes(functions)
    roleCodes.forEach((c) => set.add(c))
    return set
  }, [functions, roleCodes])
  const [checked, setChecked] = useState<Set<string>>(() => new Set(initial))
  const dirty = !sameCodeSet(initial, checked)
  // Mã đang giữ nhưng không có trong cây (mã lạ) không hiện ở đây; số mã đếm được ít hơn tổng ⇒ cảnh báo.
  const hiddenCodes = staff.rightCount > grantedCodes(functions).size

  const saveMutation = useMutation({
    mutationFn: () => staffRolesApi.setExtras(staff.staffId, extrasToSend(checked, roleCodes, nodeMap)),
    onSuccess: (result) => {
      pushToast(extrasResultMessage(staff.username, result.extraCount), 'success')
      void invalidate()
      onClose()
    },
    // DRIFT: không toast đỏ trần — chuyển sang thông báo "đã lệch" kèm 2 nút hành động (xem ExtrasDialog).
    onError: (error) => (isDriftError(error) ? onDrift() : reportError(error, invalidate)),
  })

  return (
    <div className="role-dialog__stack">
      <p className="staff-roles__muted">
        Quyền có biểu tượng khoá do vai trò cung cấp, không gỡ được ở đây. Tick thêm quyền khác để làm quyền thêm cho nhân viên này.
      </p>
      {hiddenCodes ? (
        <InlineAlert tone="warning">
          Nhân viên đang có mã quyền ngoài danh mục (không hiện trong cây). Lưu quyền thêm có thể gỡ các mã này.
        </InlineAlert>
      ) : null}
      <div className="role-editor__tree">
        <RightsTree functions={functions} checked={checked} onChange={setChecked} lockedCodes={roleCodes} />
      </div>
      <div className="role-editor__actions">
        <Button type="button" variant="secondary" disabled={saveMutation.isPending} onClick={onClose}>
          Hủy
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={saveMutation.isPending}
          disabled={!dirty}
          title={dirty ? undefined : 'Chưa có thay đổi nào để lưu'}
          onClick={() => saveMutation.mutate()}
        >
          Lưu quyền thêm
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Tách khỏi vai trò
// ---------------------------------------------------------------------------------------------

type DetachDialogProps = {
  staff: StaffRoleRow
  onClose: () => void
}

export function DetachDialog({ staff, onClose }: DetachDialogProps) {
  const invalidate = useInvalidateRoleData()
  const mutation = useMutation({
    mutationFn: () => staffRolesApi.detachRole(staff.staffId),
    onSuccess: () => {
      pushToast(`Đã tách ${staff.username} khỏi vai trò. Quyền hiện có được giữ nguyên.`, 'success')
      void invalidate()
      onClose()
    },
    onError: (error) => reportError(error, invalidate),
  })
  return (
    <ConfirmAction
      open
      title="Tách khỏi vai trò?"
      description={`${staff.username} sẽ chuyển sang Tuỳ chỉnh. Quyền hiện có được giữ nguyên, nhưng sửa vai trò ${staff.roleName ?? ''} sau này sẽ không còn ảnh hưởng đến nhân viên này.`}
      confirmLabel="Tách khỏi vai trò"
      danger
      pending={mutation.isPending}
      onCancel={onClose}
      onConfirm={() => mutation.mutate()}
    />
  )
}

/** Áp lại vai trò (chỉ trạng thái đã chỉnh tay): ghi đè phần chỉnh tay nên hỏi xác nhận một câu. */
export function ReapplyDialog({ staff, onClose }: DetachDialogProps) {
  const invalidate = useInvalidateRoleData()
  const mutation = useMutation({
    mutationFn: () => staffRolesApi.reapplyRole(staff.staffId),
    onSuccess: () => {
      pushToast(`Đã áp lại vai trò cho ${staff.username}.`, 'success')
      void invalidate()
      onClose()
    },
    onError: (error) => reportError(error, invalidate),
  })
  return (
    <ConfirmAction
      open
      title="Áp lại vai trò?"
      description={`Quyền của ${staff.username} sẽ được đặt lại đúng theo vai trò ${staff.roleName ?? ''} (kèm quyền thêm đã gán). Các thay đổi chỉnh tay sẽ bị ghi đè.`}
      confirmLabel="Áp lại vai trò"
      pending={mutation.isPending}
      onCancel={onClose}
      onConfirm={() => mutation.mutate()}
    />
  )
}
