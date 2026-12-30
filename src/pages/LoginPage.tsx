import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { login } from '../api/auth'
import { getServerInfo } from '../api/system'
import { PasswordInput } from '../components/PasswordInput'
import { useAuthStore } from '../store/auth'
import { describeLoginDeviceError, isDevicePendingMessage } from '../features/settings/deviceApprovalModel'

// Chỉ `npm run dev`: bỏ trống mật khẩu thì tự dùng VITE_DEV_PASSWORD (đặt trong .env.development.local,
// file *.local không commit). Bản build PROD: Vite thay import.meta.env.DEV = false nên nhánh này bị loại,
// ô mật khẩu vẫn bắt buộc. Server vẫn từ chối mật khẩu rỗng — nên không thể gửi rỗng thật.
const DEV_PASSWORD: string = import.meta.env.DEV ? ((import.meta.env.VITE_DEV_PASSWORD as string | undefined) ?? '') : ''
const ALLOW_EMPTY_PASSWORD = import.meta.env.DEV

export function LoginPage() {
  const token = useAuthStore((state) => state.token)
  const setCredentials = useAuthStore((state) => state.setCredentials)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const serverInfoQuery = useQuery({
    queryKey: ['server-info'],
    queryFn: getServerInfo,
    staleTime: Infinity,
    retry: false,
  })

  const loginMutation = useMutation({
    mutationFn: () => login(username, password || DEV_PASSWORD),
    onSuccess: (data) => {
      setCredentials({
        token: data.token,
        sessionId: data.sessionId,
        staffId: data.staffId,
        staffName: username,
        isAdmin: data.isAdmin,
        rights: data.rights ?? [],
      })
    },
  })

  if (token) {
    return <Navigate to="/workstations" replace />
  }

  const loginErrorMessage = loginMutation.isError ? (loginMutation.error as Error).message : ''
  const loginDeviceText = loginErrorMessage ? describeLoginDeviceError(loginErrorMessage) : null

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!username || (!password && !ALLOW_EMPTY_PASSWORD) || loginMutation.isPending) return
    loginMutation.mutate()
  }

  return (
    <main className="login-shell">
      <form className="login-card login-card-glass" onSubmit={handleSubmit}>
        <div className="login-brand" role="img" aria-label="FNet">
          <img
            className="login-brand__logo login-brand__logo--color"
            src="/brand/logo_fnet-web_wordmark_20260813_color.png"
            alt=""
          />
          <img
            className="login-brand__logo login-brand__logo--reversed"
            src="/brand/logo_fnet-web_wordmark_20260813_reversed.png"
            alt=""
          />
        </div>
        <p className="eyebrow">Quản lý phòng máy</p>
        <h1 className="title">Đăng nhập</h1>
        <p className="page-description">Đăng nhập bằng tài khoản thu ngân/quản trị để tiếp tục.</p>

        <label className="field">
          <span>Tên đăng nhập</span>
          <input
            className="text-input"
            value={username}
            onChange={(event) => setUsername(event.target.value.toUpperCase())}
            autoFocus
            autoComplete="username"
          />
        </label>

        <label className="field">
          <span>Mật khẩu</span>
          <PasswordInput
            className="text-input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
          />
        </label>

        {loginMutation.isError ? (
          // task device-approval-fe: 5 mã duyệt thiết bị ⇒ câu tiếng Việt riêng; "chờ duyệt" là chờ đợi (không đỏ lỗi).
          // Form giữ nguyên để bấm "Đăng nhập" lại sau khi được duyệt (không lưu mật khẩu ở đâu ngoài state của form).
          loginDeviceText ? (
            <p
              className={isDevicePendingMessage(loginErrorMessage) ? 'status-text' : 'status-text error-text'}
              role={isDevicePendingMessage(loginErrorMessage) ? 'status' : 'alert'}
            >
              {loginDeviceText}
            </p>
          ) : (
            <p className="status-text error-text">{loginErrorMessage}</p>
          )
        ) : null}

        <div className="login-actions">
          <button
            type="submit"
            className="primary-button"
            disabled={!username || (!password && !ALLOW_EMPTY_PASSWORD) || loginMutation.isPending}
          >
            {loginMutation.isPending ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </button>

          {serverInfoQuery.data?.ver ? (
            <span className="login-version">
              <span className="login-version__num">v{serverInfoQuery.data.ver}</span>
              {serverInfoQuery.data.rd ? (
                <span className="login-version__date">{serverInfoQuery.data.rd}</span>
              ) : null}
            </span>
          ) : null}
        </div>
      </form>
    </main>
  )
}
