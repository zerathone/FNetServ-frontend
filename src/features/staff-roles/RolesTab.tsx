import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Lock, Plus } from '@phosphor-icons/react'
import { useEffect, useId, useMemo, useState } from 'react'
import { staffRolesApi, type RoleDetail, type RoleSummary, type StaffRoleRow } from '../../api/staffRoles'
import { Button, ConfirmAction, InlineAlert, StateView } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { RightsTree } from './RightsTree'
import { grantedCodes } from './rightsTreeModel'
import {
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  asFlag,
  deleteConfirmText,
  deleteResultMessage,
  describeRolesError,
  fieldErrorFromServer,
  hasDraftErrors,
  isRoleDraftDirty,
  roleEditorFlags,
  roleListMeta,
  saveConfirmText,
  saveFailedWarning,
  saveResultMessage,
  validateRoleDraft,
  type RoleDraftErrors,
} from './staffRolesModel'
import { STAFF_ROLES_KEY, useInvalidateRoleData, useRoleDetailQuery, useRolesQuery } from './useStaffRolesQueries'
import './staff-roles.css'

/** Tab "Vai trò": danh sách bên trái, soạn thảo bên phải (tên, mô tả, cây quyền). `selectedId`: 0 = đang tạo mới. */
export function RolesTab() {
  const rolesQuery = useRolesQuery()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)
  // Bấm vai trò khác khi còn thay đổi chưa lưu ⇒ hỏi trước (id chờ xác nhận; undefined = không có).
  const [pendingId, setPendingId] = useState<number | undefined>(undefined)

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data])
  const selectedSummary = selectedId ? roles.find((r) => r.roleId === selectedId) ?? null : null

  const choose = (id: number) => {
    if (id === selectedId) return
    if (dirty) setPendingId(id)
    else setSelectedId(id)
  }

  return (
    <div className="roles-layout">
      <section className="staff-roles__panel" aria-label="Danh sách vai trò">
        <Button type="button" variant="primary" icon={<Plus size={16} weight="bold" aria-hidden="true" />} onClick={() => choose(0)}>
          Tạo vai trò
        </Button>
        {rolesQuery.isLoading ? (
          <p role="status" className="staff-roles__muted">Đang tải danh sách vai trò…</p>
        ) : rolesQuery.isError ? (
          <StateView
            title="Không tải được danh sách vai trò"
            description={describeRolesError(rolesQuery.error) ?? undefined}
            action={
              <Button type="button" variant="secondary" onClick={() => void rolesQuery.refetch()}>
                Thử lại
              </Button>
            }
          />
        ) : roles.length === 0 ? (
          <StateView title="Chưa có vai trò nào" description="Bấm Tạo vai trò để thêm vai trò đầu tiên." />
        ) : (
          <ul className="role-list">
            {roles.map((role) => (
              <li key={role.roleId}>
                <button
                  type="button"
                  className={`role-list__item${role.roleId === selectedId ? ' is-active' : ''}`}
                  aria-current={role.roleId === selectedId ? 'true' : undefined}
                  onClick={() => choose(role.roleId)}
                >
                  <span className="role-list__name">
                    {role.name}
                    {asFlag(role.isSystem) ? (
                      <Lock size={14} weight="bold" aria-label="Vai trò hệ thống" role="img" />
                    ) : null}
                  </span>
                  <span className="role-list__meta">{roleListMeta(role)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="staff-roles__panel" aria-label="Chi tiết vai trò">
        {selectedId === null ? (
          <StateView
            title="Chọn một vai trò"
            description="Chọn vai trò ở danh sách bên trái để xem và sửa quyền, hoặc bấm Tạo vai trò."
          />
        ) : (
          <RoleEditor
            key={selectedId}
            roleId={selectedId}
            summary={selectedSummary}
            onDirtyChange={setDirty}
            onSaved={(id) => setSelectedId(id)}
            onDeleted={() => {
              setDirty(false)
              setSelectedId(null)
            }}
          />
        )}
      </section>

      <ConfirmAction
        open={pendingId !== undefined}
        title="Bỏ thay đổi chưa lưu?"
        description="Vai trò đang sửa có thay đổi chưa lưu. Chuyển sang vai trò khác sẽ mất các thay đổi này."
        confirmLabel="Bỏ thay đổi"
        cancelLabel="Ở lại"
        danger
        onCancel={() => setPendingId(undefined)}
        onConfirm={() => {
          if (pendingId !== undefined) {
            setDirty(false)
            setSelectedId(pendingId)
          }
          setPendingId(undefined)
        }}
      />
    </div>
  )
}

type RoleEditorProps = {
  roleId: number
  summary: RoleSummary | null
  onDirtyChange: (dirty: boolean) => void
  onSaved: (roleId: number) => void
  onDeleted: () => void
}

function RoleEditor({ roleId, summary, onDirtyChange, onSaved, onDeleted }: RoleEditorProps) {
  const detailQuery = useRoleDetailQuery(roleId)

  if (detailQuery.isLoading) return <p role="status" className="staff-roles__muted">Đang tải chi tiết vai trò…</p>
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <StateView
        title="Không tải được chi tiết vai trò"
        description={describeRolesError(detailQuery.error) ?? undefined}
        action={
          <Button type="button" variant="secondary" onClick={() => void detailQuery.refetch()}>
            Thử lại
          </Button>
        }
      />
    )
  }
  return (
    <RoleEditorForm
      roleId={roleId}
      detail={detailQuery.data}
      staffCount={summary?.staffCount ?? 0}
      onDirtyChange={onDirtyChange}
      onSaved={onSaved}
      onDeleted={onDeleted}
    />
  )
}

type RoleEditorFormProps = {
  roleId: number
  detail: RoleDetail
  staffCount: number
  onDirtyChange: (dirty: boolean) => void
  onSaved: (roleId: number) => void
  onDeleted: () => void
}

function RoleEditorForm({ roleId, detail, staffCount, onDirtyChange, onSaved, onDeleted }: RoleEditorFormProps) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateRoleData()
  const nameId = useId()
  const descId = useId()
  const isNew = roleId === 0
  const flags = roleEditorFlags(isNew ? null : detail)

  // Giữ nguyên danh sách nút lúc mở: làm mới nền sau khi lưu không được làm cây bị dựng lại (mất trạng thái bung/thu).
  const [functions] = useState(detail.functions)
  // `?? ''`: với roleId=0 (tạo mới) hợp đồng không nói rõ `name`/`description` là chuỗi rỗng hay vắng.
  const [name, setName] = useState(detail.name ?? '')
  const [description, setDescription] = useState(detail.description ?? '')
  const [checked, setChecked] = useState<Set<string>>(() => grantedCodes(detail.functions))
  // Mốc "đã lưu" để biết còn thay đổi chưa lưu; cập nhật sau mỗi lần lưu thành công (không đồng bộ lại từ máy chủ khi
  // đang soạn — tránh đè bản nháp).
  const [baseline, setBaseline] = useState(() => ({
    name: detail.name ?? '',
    description: detail.description ?? '',
    codes: grantedCodes(detail.functions) as ReadonlySet<string>,
  }))
  const [showErrors, setShowErrors] = useState(false)
  const [confirmSave, setConfirmSave] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Lỗi do máy chủ trả (INVALID_NAME / INVALID_DESCRIPTION) hiện đúng ô; sửa ô đó là xóa lỗi.
  const [serverErrors, setServerErrors] = useState<RoleDraftErrors>({})
  // Lưu được nhưng áp quyền lỗi cho một số nhân viên (`failed`): cảnh báo vàng, KHÔNG phải lỗi đỏ.
  const [applyWarning, setApplyWarning] = useState<string | null>(null)
  const draftErrors: RoleDraftErrors = showErrors ? validateRoleDraft({ name, description }) : {}
  const errors: RoleDraftErrors = {
    name: draftErrors.name ?? serverErrors.name,
    description: draftErrors.description ?? serverErrors.description,
  }
  const dirty = isRoleDraftDirty(baseline, { name, description, codes: checked })

  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])

  const reportError = (error: unknown) => {
    const message = describeRolesError(error)
    // Tính năng tắt: không toast đỏ. Mọi lỗi ghi đều làm mới dữ liệu (máy chủ có thể đã ghi một phần, vd APPLY_FAILED) để danh sách
    // hiện trạng thái thật — xem StaffRoleDialogs.reportError.
    void invalidate()
    if (message !== null) pushToast(message, 'error')
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      staffRolesApi.saveRole({
        roleId: isNew ? undefined : roleId,
        name: name.trim(),
        description: description.trim(),
        functionCodes: Array.from(checked),
      }),
    onSuccess: (result) => {
      pushToast(saveResultMessage(result), 'success')
      setBaseline({ name, description, codes: new Set(checked) })
      setConfirmSave(false)
      setServerErrors({})
      // Tạo mới: form này unmount ngay khi `onSaved` đổi vai trò chọn nên hiệu ứng báo dirty không kịp chạy ⇒ báo thẳng, nếu
      // không cờ dirty của danh sách kẹt `true` và bấm vai trò khác hiện nhầm hộp "Bỏ thay đổi chưa lưu?".
      onDirtyChange(false)
      void invalidate()
      if (result.failed && result.failed.length > 0) void warnApplyFailed(result.failed)
      else setApplyWarning(null)
      if (isNew) onSaved(result.roleId)
    },
    onError: (error) => {
      setConfirmSave(false)
      const fieldError = fieldErrorFromServer(error)
      if (fieldError) setServerErrors({ [fieldError.field]: fieldError.message })
      else reportError(error)
    },
  })

  // Tên nhân viên lấy từ danh sách đã có trong cache; chưa có thì tải một lần; vẫn không được ⇒ hiện mã.
  const warnApplyFailed = async (failed: number[]) => {
    const names = new Map<number, string>()
    const collect = (rows: StaffRoleRow[] | undefined) => rows?.forEach((r) => names.set(r.staffId, r.username))
    collect(queryClient.getQueryData<StaffRoleRow[]>(STAFF_ROLES_KEY))
    if (failed.some((id) => !names.has(id))) {
      try {
        collect(await queryClient.fetchQuery({ queryKey: STAFF_ROLES_KEY, queryFn: () => staffRolesApi.listStaff(), staleTime: 0 }))
      } catch {
        // Không tra được tên: giữ mã.
      }
    }
    const message = saveFailedWarning(failed, names)
    setApplyWarning(message)
    if (message) pushToast(message, 'info')
  }

  const deleteMutation = useMutation({
    mutationFn: () => staffRolesApi.deleteRole(roleId),
    onSuccess: (result) => {
      pushToast(deleteResultMessage(result.detached), 'success')
      setConfirmDelete(false)
      void invalidate()
      onDeleted()
    },
    onError: (error) => {
      setConfirmDelete(false)
      reportError(error)
    },
  })

  const handleSave = () => {
    setShowErrors(true)
    if (hasDraftErrors(validateRoleDraft({ name, description }))) return
    if (!isNew && staffCount > 0) setConfirmSave(true)
    else saveMutation.mutate()
  }

  return (
    <>
      <div className="role-editor__fields">
        {applyWarning ? <InlineAlert tone="warning">{applyWarning}</InlineAlert> : null}
        {flags.readOnly ? (
          <InlineAlert tone="info">
            <strong>Toàn quyền (thuộc nhóm Quản lý).</strong> Vai trò này luôn có mọi quyền và không sửa hay xóa được.
          </InlineAlert>
        ) : null}
        <label className="field compact-field" htmlFor={nameId}>
          <span>Tên vai trò (bắt buộc)</span>
          <input
            id={nameId}
            type="text"
            value={name}
            maxLength={ROLE_NAME_MAX}
            readOnly={flags.readOnly}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? `${nameId}-error` : undefined}
            onChange={(e) => {
              setName(e.target.value)
              if (serverErrors.name) setServerErrors((cur) => ({ ...cur, name: undefined }))
            }}
          />
          {errors.name ? (
            <span id={`${nameId}-error`} role="alert" className="staff-roles__field-error">
              {errors.name}
            </span>
          ) : null}
        </label>
        <label className="field compact-field" htmlFor={descId}>
          <span>Mô tả</span>
          <input
            id={descId}
            type="text"
            value={description}
            maxLength={ROLE_DESCRIPTION_MAX}
            readOnly={flags.readOnly}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={errors.description ? `${descId}-error` : undefined}
            onChange={(e) => {
              setDescription(e.target.value)
              if (serverErrors.description) setServerErrors((cur) => ({ ...cur, description: undefined }))
            }}
          />
          {errors.description ? (
            <span id={`${descId}-error`} role="alert" className="staff-roles__field-error">
              {errors.description}
            </span>
          ) : null}
        </label>
      </div>

      {flags.readOnly ? null : (
        <>
          <div className="role-editor__tree">
            <RightsTree functions={functions} checked={checked} onChange={setChecked} baseline={baseline.codes} />
          </div>
          <div className="role-editor__actions">
            {flags.canDelete ? (
              <Button type="button" variant="danger-outline" disabled={saveMutation.isPending} onClick={() => setConfirmDelete(true)}>
                Xóa vai trò
              </Button>
            ) : null}
            <Button
              type="button"
              variant="primary"
              loading={saveMutation.isPending}
              disabled={!dirty}
              title={dirty ? undefined : 'Chưa có thay đổi nào để lưu'}
              onClick={handleSave}
            >
              Lưu vai trò
            </Button>
          </div>
        </>
      )}

      <ConfirmAction
        open={confirmSave}
        title="Lưu thay đổi vai trò?"
        description={saveConfirmText(staffCount)}
        confirmLabel="Lưu vai trò"
        pending={saveMutation.isPending}
        onCancel={() => setConfirmSave(false)}
        onConfirm={() => saveMutation.mutate()}
      />
      <ConfirmAction
        open={confirmDelete}
        title="Xóa vai trò?"
        description={deleteConfirmText(detail.name, staffCount)}
        confirmLabel="Xóa vai trò"
        danger
        pending={deleteMutation.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
      />
    </>
  )
}
