// task session-lock-fe — màn hình khóa. MainLayout render component này THAY cho toàn bộ sidebar/topbar/trang (gỡ khỏi cây,
// không phải lớp phủ). Chỉ có MỘT lối ra: nhập đúng mật khẩu. Không có Đăng xuất / đổi tài khoản (user chốt 2026-12-23).
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Lock } from '@phosphor-icons/react'
import { unlockSession } from '../../api/session'
import { PasswordInput } from '../../components/PasswordInput'
import { Button, InlineAlert } from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { pushToast } from '../../store/toast'
import { useLicenseInfo } from '../license/useLicenseInfo'
import { isIntakePaused, pauseElapsedMinutes } from '../shifts/shiftModel'
import { useShift } from '../shifts/useShift'
import {
  classifyUnlockError,
  LOCK_WARN_MINUTES,
  lockedAtClock,
  pendingOrderTotal,
  type UnlockFailure,
} from './lockModel'
import './lock.css'

const TICK_MS = 30_000

/**
 * Gọi /session/unlock; gặp UNLOCK_BUSY thì đợi `retryAfter` giây rồi thử lại ĐÚNG MỘT lần. Trả null = mở khóa được.
 * Mật khẩu chỉ là tham số của hàm này: không log, không lưu đâu cả.
 */
async function attemptUnlock(password: string, isAlive: () => boolean): Promise<UnlockFailure | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await unlockSession(password)
      return null
    } catch (error) {
      const failure = classifyUnlockError(error)
      if (failure.kind !== 'busy' || attempt === 1) return failure
      await new Promise<void>((resolve) => window.setTimeout(resolve, failure.retryAfterSec * 1000))
      if (!isAlive()) return { kind: 'session-dead' }
    }
  }
  return { kind: 'network' }
}

export function LockScreen() {
  const staffName = useAuthStore((state) => state.staffName)
  const lockedAt = useAuthStore((state) => state.lockedAt)
  // Cùng queryKey với MainLayout/LicenseButton ⇒ dùng cache, không thêm request.
  const shopName = useLicenseInfo().data?.shopName || ''
  // Chỉ ĐỌC cache của useShift (đang poll sẵn): số đơn chờ duyệt + cờ ngừng nhận đơn. Không gọi API mới.
  const { orderPause, serverTime, dataUpdatedAt } = useShift()

  // Mật khẩu CHỈ ở state cục bộ này.
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // Lần sai thứ 4 (server báo `lastAttempt`): giữ cảnh báo tới khi mở khóa được hoặc bị đá phiên.
  const [lastAttempt, setLastAttempt] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const inputRef = useRef<HTMLInputElement>(null)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  // Tính "đã khóa bao lâu" theo giờ máy chủ: cần một nhịp đồng hồ cục bộ, không cần gọi API.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [])

  const clock = lockedAtClock(lockedAt)
  const pendingTotal = pendingOrderTotal(orderPause?.pendingOrders)
  const elapsedMinutes = lockedAt ? pauseElapsedMinutes(lockedAt, serverTime, dataUpdatedAt, now) : null
  const overdue = elapsedMinutes !== null && elapsedMinutes >= LOCK_WARN_MINUTES
  const intakePaused = isIntakePaused(orderPause)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return
    if (!password) {
      setMessage('Vui lòng nhập mật khẩu')
      inputRef.current?.focus()
      return
    }
    setSubmitting(true)
    setMessage(null)
    const failure = await attemptUnlock(password, () => aliveRef.current)

    if (failure === null) {
      setPassword('')
      useAuthStore.getState().clearLock()
      return
    }

    switch (failure.kind) {
      case 'wrong':
        setPassword('')
        if (failure.lastAttempt) {
          setLastAttempt(true)
          setMessage(null)
        } else {
          setMessage('Mật khẩu không đúng')
        }
        break
      case 'kicked':
        // Phiên đã bị máy chủ xoá: dọn store (AuthGuard đưa về /login). KHÔNG gọi /auth/logout (phiên đã mất).
        setPassword('')
        pushToast(failure.message, 'error')
        useAuthStore.getState().logout()
        return
      case 'busy':
        setMessage('Đang kiểm tra mật khẩu, thử lại')
        break
      case 'empty':
        setMessage('Vui lòng nhập mật khẩu')
        break
      case 'session-dead':
        // 401: client.ts đã logout() ⇒ màn hình này sắp biến mất.
        setPassword('')
        return
      case 'network':
        setMessage('Không kết nối được máy chủ, vẫn đang khóa')
        break
    }
    if (aliveRef.current) {
      setSubmitting(false)
      inputRef.current?.focus()
    }
  }

  return (
    <main className="login-shell lock-shell">
      <form className="login-card login-card-glass lock-card" onSubmit={handleSubmit} aria-labelledby="lock-title" noValidate>
        <div className="login-brand" role="img" aria-label="FNet">
          <img className="login-brand__logo login-brand__logo--color" src="/brand/logo_fnet-web_wordmark_20260813_color.png" alt="" />
          <img
            className="login-brand__logo login-brand__logo--reversed"
            src="/brand/logo_fnet-web_wordmark_20260813_reversed.png"
            alt=""
          />
        </div>
        <p className="eyebrow lock-eyebrow">
          <Lock size={14} weight="bold" aria-hidden="true" />
          <span>{shopName || 'Quản lý phòng máy'}</span>
        </p>
        <h1 className="title" id="lock-title">
          Phiên đang tạm khóa
        </h1>
        <p className="page-description">Nhập mật khẩu để tiếp tục làm việc. Ca làm việc vẫn giữ nguyên.</p>

        <dl className="lock-meta">
          <div>
            <dt>Nhân viên</dt>
            <dd>{staffName || 'Phiên cục bộ'}</dd>
          </div>
          {clock ? (
            <div>
              <dt>Đã khóa lúc</dt>
              <dd>{clock}</dd>
            </div>
          ) : null}
        </dl>

        {pendingTotal > 0 || intakePaused ? (
          <div className="lock-status">
            {pendingTotal > 0 ? (
              <InlineAlert tone={overdue ? 'warning' : 'info'}>
                Có {pendingTotal} đơn chờ duyệt
                {overdue && elapsedMinutes !== null ? ` — đã khóa ${elapsedMinutes} phút` : ''}
              </InlineAlert>
            ) : null}
            {intakePaused ? <InlineAlert tone="info">Đang ngừng nhận đơn</InlineAlert> : null}
          </div>
        ) : null}

        <label className="field">
          <span>Mật khẩu</span>
          <PasswordInput
            ref={inputRef}
            className="text-input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus
            autoComplete="current-password"
            aria-label="Mật khẩu để mở khóa"
            aria-invalid={message !== null || lastAttempt}
            aria-describedby={message !== null || lastAttempt ? 'lock-feedback' : undefined}
            readOnly={submitting}
          />
        </label>

        <div id="lock-feedback" className="lock-feedback" role="alert">
          {lastAttempt ? (
            <InlineAlert tone="warning">
              Mật khẩu không đúng. Sai thêm 1 lần sẽ bị đăng xuất (ca vẫn mở)
            </InlineAlert>
          ) : null}
          {message !== null ? <p className="status-text error-text lock-feedback__text">{message}</p> : null}
        </div>

        <div className="lock-actions">
          <Button type="submit" variant="primary" block loading={submitting}>
            Mở khóa
          </Button>
        </div>
      </form>
    </main>
  )
}
