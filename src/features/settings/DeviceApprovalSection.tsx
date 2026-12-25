import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  renameDevice,
  runDeviceAction,
  setDeviceApprovalFlag,
  type DeviceAction,
  type DeviceApprovalFlag,
  type WebDevice,
} from '../../api/devices'
import { Button, Dialog, InlineAlert, RefreshButton, StateView, StatusBadge, Switch } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { SettingsConfirmDialog } from './SettingsConfirmDialog'
import { OpsErrorState } from './SettingsOpsKit'
import {
  DEVICE_NAME_MAX,
  confirmConsequences,
  confirmLabel,
  confirmTitle,
  describeDeviceError,
  limitReachedText,
  sortDevices,
  validateDeviceName,
  SIGNOUT_CURRENT_HINT,
  type ConfirmableAction,
} from './deviceApprovalModel'
import { DEVICE_FLAG_KEY, DEVICE_LIST_KEY, useDeviceFlag, useDeviceList } from './useDevices'
import './device-approval.css'

type PendingConfirm = { action: ConfirmableAction; device: WebDevice }

const STATUS_VIEW = {
  0: { tone: 'warning', label: 'Chờ duyệt' },
  1: { tone: 'success', label: 'Đã duyệt' },
  2: { tone: 'danger', label: 'Bị chặn' },
} as const

const ACTION_DONE_TEXT: Record<DeviceAction, string> = {
  approve: 'Đã chấp nhận thiết bị.',
  reject: 'Đã từ chối thiết bị.',
  signout: 'Đã đăng xuất thiết bị.',
  revoke: 'Đã thu hồi thiết bị.',
}

/**
 * Cài đặt → Bảo mật và lưu trữ → "Duyệt thiết bị" (task device-approval-fe; thiết kế ARCHITECT/DESIGN_DEVICE_APPROVAL.md).
 * Công tắc có hiệu lực NGAY sau hộp xác nhận (không có nút Lưu) vì bật là đăng xuất các máy LAN chưa duyệt. Bảng thiết bị làm mới
 * mỗi 10 giây khi khối đang hiển thị. Giới hạn số thiết bị luôn đọc từ máy chủ (`maxApproved`), không hardcode.
 * Chỉ dùng cho quản trị viên (nơi gọi đã chặn; máy chủ cũng trả `forbidden`).
 */
export function DeviceApprovalSection({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient()
  const flagQuery = useDeviceFlag()
  const listQuery = useDeviceList()
  const [flagConfirm, setFlagConfirm] = useState<'enable' | 'disable' | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const [renaming, setRenaming] = useState<WebDevice | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renameError, setRenameError] = useState('')

  const list = listQuery.data
  const maxApproved = list?.maxApproved
  const rows = useMemo(() => sortDevices(list?.devices ?? []), [list?.devices])
  const limitReached = list ? list.approvedCount >= list.maxApproved : false
  const refreshList = () => void queryClient.invalidateQueries({ queryKey: DEVICE_LIST_KEY })

  const flagMutation = useMutation({
    mutationFn: (enabled: boolean) => setDeviceApprovalFlag(enabled),
    onSuccess: (result: DeviceApprovalFlag, enabled) => {
      queryClient.setQueryData<DeviceApprovalFlag>(DEVICE_FLAG_KEY, { enabled: result?.enabled ?? enabled })
      setFlagConfirm(null)
      if (enabled) {
        pushToast('Đã bật duyệt thiết bị.', 'success')
        const kicked = result?.kickedSessions ?? 0
        if (kicked > 0) pushToast(`Đã đăng xuất ${kicked} phiên chưa được duyệt.`, 'info')
      } else {
        pushToast('Đã tắt duyệt thiết bị. Mọi máy trong mạng LAN đăng nhập như cũ.', 'success')
      }
      refreshList()
    },
    onError: (err: Error, enabled) => {
      setFlagConfirm(null)
      pushToast(describeDeviceError(err.message, maxApproved, enabled ? 'enable' : undefined), 'error')
      void queryClient.invalidateQueries({ queryKey: DEVICE_FLAG_KEY })
      refreshList()
    },
  })

  const actionMutation = useMutation({
    mutationFn: ({ action, id }: { action: DeviceAction; id: number }) => runDeviceAction(action, id),
    onSuccess: (_result, { action }) => {
      setPendingConfirm(null)
      pushToast(ACTION_DONE_TEXT[action], 'success')
      refreshList()
    },
    onError: (err: Error) => {
      setPendingConfirm(null)
      pushToast(describeDeviceError(err.message, maxApproved), 'error')
      refreshList() // vd invalid_state / not_found: xem lại trạng thái thật
    },
  })

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => renameDevice(id, name),
    onSuccess: () => {
      setRenaming(null)
      pushToast('Đã đổi tên thiết bị.', 'success')
      refreshList()
    },
    onError: (err: Error) => {
      const text = describeDeviceError(err.message, maxApproved)
      if (err.message.trim() === 'invalid_name') setRenameError(text)
      else {
        setRenaming(null)
        pushToast(text, 'error')
        refreshList()
      }
    },
  })

  const busy = actionMutation.isPending ? actionMutation.variables : null
  const busyAny = actionMutation.isPending || flagMutation.isPending

  const openRename = (device: WebDevice) => {
    setRenameText(device.name)
    setRenameError('')
    setRenaming(device)
  }

  const submitRename = () => {
    if (!renaming || renameMutation.isPending) return
    const problem = validateDeviceName(renameText)
    if (problem) {
      setRenameError(problem)
      return
    }
    setRenameError('')
    renameMutation.mutate({ id: renaming.id, name: renameText.trim() })
  }

  const flagEnabled = flagQuery.data?.enabled ?? false

  return (
    <section id="setting-device-approval" className="settings-section settings-section--compact" aria-labelledby="device-approval-title">
      <header>
        <h2 id="device-approval-title">Duyệt thiết bị</h2>
        <p>
          Chỉ cho các máy đã được quản trị viên chấp nhận đăng nhập web từ mạng LAN. Máy chạy trực tiếp trên máy chủ không cần
          duyệt.
        </p>
      </header>
      {isAdmin ? null : <InlineAlert tone="warning">Chỉ quản trị viên được quản lý thiết bị.</InlineAlert>}

      {flagQuery.isLoading ? (
        <StateView title="Đang tải cấu hình" />
      ) : flagQuery.isError || !flagQuery.data ? (
        <OpsErrorState error={flagQuery.error} onRetry={() => void flagQuery.refetch()} />
      ) : (
        <>
          <div className="settings-toggle-list">
            <Switch
              checked={flagEnabled}
              onCheckedChange={(checked) => setFlagConfirm(checked ? 'enable' : 'disable')}
              disabled={!isAdmin || busyAny}
              label="Bật duyệt thiết bị"
              description="Bật = máy trong mạng LAN phải được quản trị viên chấp nhận mới đăng nhập được; máy lạ hiện ở danh sách chờ bên dưới. Tắt = mọi máy trong mạng LAN đăng nhập như cũ, danh sách thiết bị vẫn được giữ."
            />
          </div>
          {flagEnabled ? null : (
            <InlineAlert tone="info">
              Tính năng đang tắt: mọi máy trong mạng LAN đăng nhập như bình thường. Thiết bị chỉ được ghi nhận khi tính năng bật.
            </InlineAlert>
          )}

          <div className="device-approval__summary">
            <div className="device-approval__counts" aria-live="polite">
              {list ? (
                <>
                  <strong>
                    Đã duyệt {list.approvedCount}/{list.maxApproved} thiết bị
                  </strong>
                  <span className={list.pendingCount > 0 ? 'device-approval__pending' : undefined}>
                    {list.pendingCount > 0 ? `${list.pendingCount} thiết bị chờ duyệt` : 'Không có thiết bị chờ duyệt'}
                  </span>
                </>
              ) : (
                <span>Đang tải danh sách thiết bị…</span>
              )}
            </div>
            <RefreshButton onClick={refreshList} loading={listQuery.isFetching && !listQuery.isLoading} />
          </div>

          {limitReached && list ? <InlineAlert tone="warning">{limitReachedText(list.maxApproved)}</InlineAlert> : null}

          {listQuery.isLoading ? (
            <StateView title="Đang tải danh sách thiết bị" />
          ) : !list ? (
            <OpsErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
          ) : (
            <>
              {listQuery.isError ? (
                <InlineAlert tone="warning">
                  Không cập nhật được danh sách thiết bị ({listQuery.error instanceof Error ? describeDeviceError(listQuery.error.message, maxApproved) : 'lỗi mạng'}
                  ). Đang hiển thị dữ liệu lần tải trước.
                </InlineAlert>
              ) : null}
              {rows.length === 0 ? (
                <StateView
                  title="Chưa có thiết bị nào"
                  description="Khi tính năng bật, máy trong mạng LAN đăng nhập đúng mật khẩu sẽ hiện ở đây để bạn chấp nhận hoặc từ chối."
                />
              ) : (
                <div className="table-card device-approval__table-card">
                  <table className="data-table device-approval__table" aria-label="Danh sách thiết bị web">
                    <thead>
                      <tr>
                        <th scope="col">Thiết bị</th>
                        <th scope="col">Trạng thái</th>
                        <th scope="col">Địa chỉ IP</th>
                        <th scope="col">Lần đăng nhập gần nhất</th>
                        <th scope="col">Được duyệt</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((device) => {
                        const view = STATUS_VIEW[device.status] ?? STATUS_VIEW[2]
                        const rowBusy = busy?.id === device.id
                        const disabled = !isAdmin || busyAny
                        const approveBlocked = limitReached
                        return (
                          <tr key={device.id} className={device.isCurrent ? 'device-approval__row--current' : undefined}>
                            <td>
                              <div className="device-approval__name">
                                <span className="device-approval__name-text" title={device.userAgent || undefined}>
                                  {device.name || `Thiết bị #${device.id}`}
                                </span>
                                {device.isCurrent ? <StatusBadge tone="info" dot={false}>Thiết bị này</StatusBadge> : null}
                              </div>
                              <button
                                type="button"
                                className="device-approval__link"
                                disabled={disabled}
                                onClick={() => openRename(device)}
                              >
                                Đổi tên
                              </button>
                            </td>
                            <td>
                              <div className="device-approval__chips">
                                <StatusBadge tone={view.tone}>{view.label}</StatusBadge>
                                {device.sessionCount > 0 ? (
                                  <StatusBadge tone="info" title={`${device.sessionCount} phiên đang đăng nhập`}>
                                    Đang trực tuyến
                                  </StatusBadge>
                                ) : null}
                              </div>
                            </td>
                            <td className="device-approval__mono">{device.ip || '—'}</td>
                            <td>
                              <div>{device.lastSeenAt ?? '—'}</div>
                              {device.lastStaffName ? <div className="device-approval__sub">{device.lastStaffName}</div> : null}
                            </td>
                            <td>
                              {device.status === 1 ? (
                                <>
                                  <div>{device.approvedAt ?? '—'}</div>
                                  {device.approvedBy ? <div className="device-approval__sub">{device.approvedBy}</div> : null}
                                </>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              <div className="device-approval__actions">
                                {device.status !== 1 ? (
                                  <span title={approveBlocked && list ? limitReachedText(list.maxApproved) : undefined}>
                                    <Button
                                      type="button"
                                      variant="primary"
                                      disabled={disabled || approveBlocked}
                                      loading={rowBusy && busy?.action === 'approve'}
                                      onClick={() => actionMutation.mutate({ action: 'approve', id: device.id })}
                                    >
                                      Chấp nhận
                                    </Button>
                                  </span>
                                ) : null}
                                {device.status === 0 ? (
                                  <Button
                                    type="button"
                                    variant="danger-outline"
                                    disabled={disabled}
                                    loading={rowBusy && busy?.action === 'reject'}
                                    onClick={() => setPendingConfirm({ action: 'reject', device })}
                                  >
                                    Từ chối
                                  </Button>
                                ) : null}
                                {device.status === 1 && device.sessionCount > 0 ? (
                                  <span title={device.isCurrent ? SIGNOUT_CURRENT_HINT : undefined}>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      disabled={disabled || device.isCurrent}
                                      loading={rowBusy && busy?.action === 'signout'}
                                      onClick={() => setPendingConfirm({ action: 'signout', device })}
                                    >
                                      Đăng xuất
                                    </Button>
                                  </span>
                                ) : null}
                                {device.status !== 0 ? (
                                  <span title={device.isCurrent ? SIGNOUT_CURRENT_HINT : undefined}>
                                    <Button
                                      type="button"
                                      variant="danger-outline"
                                      disabled={disabled || device.isCurrent}
                                      loading={rowBusy && busy?.action === 'revoke'}
                                      onClick={() => setPendingConfirm({ action: 'revoke', device })}
                                    >
                                      {device.status === 2 ? 'Xóa' : 'Thu hồi'}
                                    </Button>
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="ops-hint">
                Danh sách tự làm mới mỗi 10 giây khi mục này đang mở. Thiết bị bị thu hồi hoặc đăng xuất sẽ bị đưa về trang đăng nhập
                ở thao tác kế tiếp của họ.
              </p>
            </>
          )}
        </>
      )}

      <SettingsConfirmDialog
        open={flagConfirm === 'enable'}
        title="Bật duyệt thiết bị?"
        consequences={[
          'Bật duyệt thiết bị sẽ đăng xuất ngay mọi máy trong mạng LAN chưa được duyệt.',
          'Máy chạy trực tiếp trên máy chủ không bị ảnh hưởng.',
          maxApproved
            ? `Nếu bạn đang dùng máy trong mạng LAN, máy này được tự động duyệt (tối đa ${maxApproved} thiết bị được duyệt).`
            : 'Nếu bạn đang dùng máy trong mạng LAN, máy này được tự động duyệt (nếu còn chỗ).',
        ]}
        confirmLabel="Bật duyệt thiết bị"
        danger
        pending={flagMutation.isPending}
        onCancel={() => setFlagConfirm(null)}
        onConfirm={() => flagMutation.mutate(true)}
      />
      <SettingsConfirmDialog
        open={flagConfirm === 'disable'}
        title="Tắt duyệt thiết bị?"
        consequences={[
          'Mọi máy trong mạng LAN đăng nhập như cũ, không cần được duyệt.',
          'Danh sách thiết bị được giữ lại; bật lại sau này không mất thiết bị đã duyệt.',
        ]}
        confirmLabel="Tắt duyệt thiết bị"
        pending={flagMutation.isPending}
        onCancel={() => setFlagConfirm(null)}
        onConfirm={() => flagMutation.mutate(false)}
      />
      {pendingConfirm ? (
        <SettingsConfirmDialog
          open
          title={confirmTitle(pendingConfirm.action, pendingConfirm.device.name || `#${pendingConfirm.device.id}`)}
          consequences={confirmConsequences(pendingConfirm.action, pendingConfirm.device)}
          confirmLabel={confirmLabel(pendingConfirm.action, pendingConfirm.device)}
          danger
          pending={actionMutation.isPending}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => actionMutation.mutate({ action: pendingConfirm.action, id: pendingConfirm.device.id })}
        />
      ) : null}

      <Dialog
        open={renaming !== null}
        title="Đổi tên thiết bị"
        description="Tên chỉ để quản trị viên dễ nhận ra máy (ví dụ: Quầy 1, Máy tính bảng tầng 2)."
        size="sm"
        onClose={renameMutation.isPending ? () => undefined : () => setRenaming(null)}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={renameMutation.isPending} onClick={() => setRenaming(null)}>
              Hủy
            </Button>
            <Button type="button" variant="primary" loading={renameMutation.isPending} onClick={submitRename}>
              Lưu tên
            </Button>
          </>
        }
      >
        <form
          className="device-approval__rename"
          onSubmit={(event) => {
            event.preventDefault()
            submitRename()
          }}
        >
          <label className="ds-field">
            <span className="ds-field__label">Tên thiết bị</span>
            <input
              className="ds-input"
              value={renameText}
              maxLength={DEVICE_NAME_MAX}
              autoFocus
              aria-invalid={renameError ? true : undefined}
              onChange={(event) => {
                setRenameText(event.target.value)
                if (renameError) setRenameError('')
              }}
            />
          </label>
          {renameError ? (
            <p className="device-approval__field-error" role="alert">
              {renameError}
            </p>
          ) : null}
        </form>
      </Dialog>
    </section>
  )
}
