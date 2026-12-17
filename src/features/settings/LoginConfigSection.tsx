import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../api/client'
import { updateLoginConfig, type LoginConfigPatch, type LoginPosition } from '../../api/settings'
import { NoRightNotice } from '../../components/NoRight'
import { Button, InlineAlert, RadioCards, StateView, Switch } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { OpsErrorState } from './SettingsOpsKit'
import {
  LOGIN_CONFIG_QUERY_KEY,
  LOGIN_POSITION_OPTIONS,
  normalizeLoginPosition,
  useLoginConfigQuery,
} from './useLoginConfig'

type Draft = { qrReg?: boolean; pos?: LoginPosition }

function describeError(err: Error) {
  if (err.message === 'forbidden') return 'Chỉ quản trị viên được thay đổi cài đặt đăng nhập máy trạm.'
  if (err instanceof ApiError && err.code === 'invalid_request') return 'Giá trị cài đặt không hợp lệ. Hãy tải lại trang rồi thử lại.'
  if (err instanceof ApiError && err.code === 'too_long') return 'Cấu hình đăng nhập quá dài nên chưa được lưu. Hãy liên hệ hỗ trợ kỹ thuật.'
  if (err instanceof ApiError && err.code === 'db_error') return 'Máy chủ không ghi được cài đặt vào cơ sở dữ liệu. Hãy thử lại sau.'
  return err.message
}

/**
 * Cài đặt → Máy trạm → "Đăng nhập máy trạm" (GET|PUT /settings/login, PUT chỉ ADMIN). Hai thiết lập của form đăng nhập
 * trên máy trạm: hiện mã QR đăng ký hội viên và vị trí form (trái / giữa / phải). Gửi TỪNG PHẦN — chỉ ô đã đổi.
 * Cờ `web` (form đăng nhập web bật/tắt) chỉ đọc: chỉ dùng để báo hai thiết lập chưa có hiệu lực khi form web đang tắt.
 */
export function LoginConfigSection({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient()
  const query = useLoginConfigQuery()
  const [draft, setDraft] = useState<Draft>({})

  const data = query.data
  const qrReg = draft.qrReg ?? (data ? data.qrReg === 1 : false)
  const pos = draft.pos ?? (data ? normalizeLoginPosition(data.pos) : normalizeLoginPosition(undefined))

  const patch: LoginConfigPatch = {}
  if (data) {
    if (qrReg !== (data.qrReg === 1)) patch.qrReg = qrReg ? 1 : 0
    if (pos !== normalizeLoginPosition(data.pos)) patch.pos = pos
  }
  const dirty = Object.keys(patch).length > 0

  const mutation = useMutation({
    mutationFn: updateLoginConfig,
    onSuccess: (result) => {
      queryClient.setQueryData(LOGIN_CONFIG_QUERY_KEY, result)
      setDraft({})
      pushToast('Đã lưu cài đặt đăng nhập máy trạm.', 'success')
    },
    onError: (err: Error) => pushToast(describeError(err), 'error'),
  })

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!isAdmin || !dirty) return
    mutation.mutate(patch)
  }

  const disabled = !isAdmin || mutation.isPending

  return (
    <form id="setting-login-config" className="settings-section settings-section--compact" onSubmit={save}>
      <header>
        <h2>Đăng nhập máy trạm</h2>
        <p>Cách form đăng nhập hiện trên màn hình máy trạm.</p>
      </header>
      {isAdmin ? null : <NoRightNotice>Chỉ quản trị viên được thay đổi cài đặt đăng nhập máy trạm.</NoRightNotice>}
      {query.isLoading ? (
        <StateView title="Đang tải cấu hình" />
      ) : !data ? (
        <OpsErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {data.web === 0 ? (
            <InlineAlert tone="info">
              Form đăng nhập web đang tắt trên máy chủ này nên hai thiết lập bên dưới chưa có hiệu lực.
            </InlineAlert>
          ) : null}
          <div className="settings-toggle-list">
            <Switch
              checked={qrReg}
              savedChecked={data.qrReg === 1}
              onCheckedChange={(checked) => setDraft((current) => ({ ...current, qrReg: checked }))}
              disabled={disabled}
              label="Hiện mã QR đăng ký hội viên trên form đăng nhập"
              description="Khách quét mã để tự đăng ký hội viên ngay tại máy trạm."
            />
          </div>
          <div>
            <h3 className="settings-group__title">Vị trí form đăng nhập trên màn hình</h3>
            <RadioCards
              ariaLabel="Vị trí form đăng nhập trên màn hình"
              value={String(pos)}
              savedValue={String(normalizeLoginPosition(data.pos))}
              options={LOGIN_POSITION_OPTIONS.map((option) => ({
                value: String(option.position),
                label: option.label,
                description: option.description,
              }))}
              onChange={(value) => {
                const selected = LOGIN_POSITION_OPTIONS.find((option) => String(option.position) === value)
                if (selected) setDraft((current) => ({ ...current, pos: selected.position }))
              }}
              disabled={disabled}
            />
          </div>
          <p className="ops-hint">Áp dụng khi máy trạm kết nối lại / ở lần mở form đăng nhập kế.</p>
          <footer>
            <Button type="submit" variant="primary" disabled={!isAdmin || !dirty} loading={mutation.isPending}>
              Lưu cài đặt đăng nhập
            </Button>
          </footer>
        </>
      )}
    </form>
  )
}
