import { Lock } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Button, InlineAlert, ListPagination, StateView, StatusBadge } from '../../design-system/components'
import type { StaffRoleRow } from '../../api/staffRoles'
import { useAuthStore } from '../../store/auth'
import { AssignRoleDialog, DetachDialog, ExtrasDialog, ReapplyDialog } from './StaffRoleDialogs'
import {
  STAFF_PAGE_SIZE,
  assignableRoles,
  describeRolesError,
  describeStaffState,
  filterStaffRows,
  hasNextPage,
  pageSlice,
  staffRowActions,
} from './staffRolesModel'
import { useRolesQuery, useStaffRoleListQuery } from './useStaffRolesQueries'
import './staff-roles.css'

type Action =
  | { kind: 'assign'; staff: StaffRoleRow; roleId?: number }
  | { kind: 'extras'; staff: StaffRoleRow }
  | { kind: 'reapply'; staff: StaffRoleRow }
  | { kind: 'detach'; staff: StaffRoleRow }

/** Tab "Nhân viên": bảng trạng thái vai trò + hành động theo dòng (spec §4.3). */
export function StaffTab() {
  const staffQuery = useStaffRoleListQuery()
  const rolesQuery = useRolesQuery()
  const selfStaffId = useAuthStore((s) => s.staffId)
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(0)
  const [action, setAction] = useState<Action | null>(null)

  const roles = useMemo(() => assignableRoles(rolesQuery.data ?? []), [rolesQuery.data])
  const filtered = useMemo(() => filterStaffRows(staffQuery.data ?? [], term), [staffQuery.data, term])
  const rows = pageSlice(filtered, page)

  if (staffQuery.isLoading) return <p role="status" className="staff-roles__muted">Đang tải danh sách nhân viên…</p>
  if (staffQuery.isError) {
    return (
      <StateView
        title="Không tải được danh sách nhân viên"
        description={describeRolesError(staffQuery.error) ?? undefined}
        action={
          <Button type="button" variant="secondary" onClick={() => void staffQuery.refetch()}>
            Thử lại
          </Button>
        }
      />
    )
  }

  return (
    <div className="staff-tab" aria-label="Nhân viên và vai trò">
      <div className="log-toolbar" role="search">
        <label className="field compact-field">
          <span>Tìm theo tên đăng nhập</span>
          <input
            type="search"
            value={term}
            placeholder="Nhập tên đăng nhập…"
            onChange={(e) => {
              setTerm(e.target.value)
              setPage(0)
            }}
          />
        </label>

        {filtered.length > STAFF_PAGE_SIZE ? (
          <ListPagination
            page={page}
            totalPages={Math.ceil(filtered.length / STAFF_PAGE_SIZE)}
            canNext={hasNextPage(filtered.length, page)}
            onPrevious={() => setPage((p) => Math.max(0, p - 1))}
            onNext={() => setPage((p) => p + 1)}
          />
        ) : null}
      </div>

      {rolesQuery.isError ? (
        <InlineAlert tone="warning">
          Không tải được danh sách vai trò nên chưa chuyển vai trò được. {describeRolesError(rolesQuery.error)}
        </InlineAlert>
      ) : null}

      <div className="log-table-card staff-tab__list">
        <div className="log-table-card__scroll">
      {filtered.length === 0 ? (
        <StateView
          title={term.trim() ? 'Không có nhân viên khớp' : 'Chưa có nhân viên'}
          description={term.trim() ? 'Thử gõ tên đăng nhập khác.' : undefined}
        />
      ) : (
          <table className="staff-table">
            <thead>
              <tr>
                <th scope="col">Tên đăng nhập</th>
                <th scope="col">Vai trò</th>
                <th scope="col" className="is-number">Quyền thêm</th>
                <th scope="col" className="is-number">Tổng số quyền</th>
                <th scope="col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const chip = describeStaffState(row)
                const acts = staffRowActions(row, selfStaffId)
                const suggestRole = chip.suggestion ? roles.find((r) => r.roleId === chip.suggestion?.roleId) : undefined
                return (
                  <tr key={row.staffId}>
                    <th scope="row">{row.username}</th>
                    <td>
                      <span className="staff-table__chip">
                        <StatusBadge tone={chip.tone}>
                          {chip.locked ? <Lock size={12} weight="bold" aria-label="Khoá" role="img" /> : null}
                          {chip.locked ? ' ' : null}
                          {chip.label}
                        </StatusBadge>
                        {chip.suggestion ? (
                          suggestRole ? (
                            <button
                              type="button"
                              className="staff-table__suggest"
                              disabled={acts.disabledReason !== null}
                              title="Mở hộp chuyển vai trò với vai trò này đã chọn sẵn"
                              onClick={() => setAction({ kind: 'assign', staff: row, roleId: suggestRole.roleId })}
                            >
                              {chip.suggestion.label}
                            </button>
                          ) : (
                            <span className="staff-roles__muted">{chip.suggestion.label}</span>
                          )
                        ) : null}
                      </span>
                    </td>
                    <td className="is-number">{row.state === 'manager' ? '—' : row.extraCount}</td>
                    <td className="is-number">{row.state === 'manager' ? 'Toàn quyền' : row.rightCount}</td>
                    <td>
                      {acts.hidden ? (
                        <span className="staff-roles__muted">Không có thao tác</span>
                      ) : (
                        <div className="staff-table__actions">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!acts.canAssign || roles.length === 0}
                            title={acts.disabledReason ?? (roles.length === 0 ? 'Chưa có vai trò nào để chuyển sang' : undefined)}
                            onClick={() => setAction({ kind: 'assign', staff: row })}
                          >
                            Chuyển sang vai trò…
                          </Button>
                          {row.state === 'role' || row.state === 'drift' ? (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={!acts.canExtras}
                              title={acts.disabledReason ?? undefined}
                              onClick={() => setAction({ kind: 'extras', staff: row })}
                            >
                              Quyền thêm…
                            </Button>
                          ) : null}
                          {row.state === 'drift' ? (
                            <Button
                              type="button"
                              variant="warning-outline"
                              disabled={!acts.canReapply}
                              title={acts.disabledReason ?? undefined}
                              onClick={() => setAction({ kind: 'reapply', staff: row })}
                            >
                              Áp lại vai trò
                            </Button>
                          ) : null}
                          {row.state === 'role' || row.state === 'drift' ? (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={!acts.canDetach}
                              title={acts.disabledReason ?? undefined}
                              onClick={() => setAction({ kind: 'detach', staff: row })}
                            >
                              Tách khỏi vai trò
                            </Button>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
      )}
        </div>
      </div>

      <p className="staff-roles__muted">
        Quyền mới áp dụng cho máy chủ ngay; menu Web và giao diện cơ bản của nhân viên cập nhật sau khi họ đăng nhập lại.
      </p>

      {action?.kind === 'assign' ? (
        <AssignRoleDialog staff={action.staff} roles={roles} initialRoleId={action.roleId} onClose={() => setAction(null)} />
      ) : null}
      {action?.kind === 'extras' ? (
        <ExtrasDialog
          staff={action.staff}
          onClose={() => setAction(null)}
          onReapply={() => setAction({ kind: 'reapply', staff: action.staff })}
          onAssign={() => setAction({ kind: 'assign', staff: action.staff, roleId: action.staff.roleId ?? undefined })}
        />
      ) : null}
      {action?.kind === 'reapply' ? <ReapplyDialog staff={action.staff} onClose={() => setAction(null)} /> : null}
      {action?.kind === 'detach' ? <DetachDialog staff={action.staff} onClose={() => setAction(null)} /> : null}
    </div>
  )
}
