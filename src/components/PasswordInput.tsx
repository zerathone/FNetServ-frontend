import { forwardRef, useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeSlash } from '@phosphor-icons/react'

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>

/**
 * Ô mật khẩu có nút con mắt hiện/ẩn. Dùng cho các form đăng nhập / mở khóa phiên (khung .login-card).
 * Nút là `type="button"` nên không submit form; `tabIndex` giữ mặc định để bàn phím vẫn tới được.
 */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { className, ...rest },
  ref,
) {
  const [visible, setVisible] = useState(false)
  const label = visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'

  return (
    <span className="password-field">
      <input {...rest} ref={ref} className={className} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-field__toggle"
        aria-label={label}
        aria-pressed={visible}
        title={label}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <EyeSlash size={18} weight="bold" aria-hidden="true" /> : <Eye size={18} weight="bold" aria-hidden="true" />}
      </button>
    </span>
  )
})
