// task session-lock-fe — hành động KHÓA (nút + Ctrl+L) và phát hiện máy chủ chưa hỗ trợ.
// Quy tắc chống "kẹt khóa": gọi /session/lock và CHỜ; chỉ khi máy chủ xác nhận mới khóa giao diện.
import { useCallback, useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { lockSession } from '../../api/session'
import { useAuthStore } from '../../store/auth'
import { pushToast } from '../../store/toast'
import { useChatOpenStore } from '../chat/chatOpenStore'
import { isLockUnsupported, lockErrorText } from './lockModel'

/**
 * Cờ "máy chủ không hỗ trợ tạm khóa" — chỉ ở RAM (module-level): tải lại trang thì hỏi lại, đúng yêu cầu
 * "ẩn nút cho tới khi tải lại trang". Dùng zustand để nút ẩn ngay khi cờ bật.
 */
const useLockSupportStore = create<{ unsupported: boolean; markUnsupported: () => void }>((set) => ({
  unsupported: false,
  markUnsupported: () => set({ unsupported: true }),
}))

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/**
 * Dùng ở MainLayout (đúng MỘT chỗ). `onLocked` chạy ngay trước khi vào màn hình khóa — nơi gọi đặt lại state mở của
 * dialog/menu của layout.
 */
export function useSessionLock(options: { onLocked?: () => void } = {}) {
  const token = useAuthStore((state) => state.token)
  const staffId = useAuthStore((state) => state.staffId)
  const locked = useAuthStore((state) => state.locked)
  const unsupported = useLockSupportStore((state) => state.unsupported)
  const [locking, setLocking] = useState(false)
  const busyRef = useRef(false)

  // staffId 0 (sysadmin, không có tên đăng nhập hợp lệ trong DB) / chưa đăng nhập ⇒ không khóa được.
  const canLock = Boolean(token) && Boolean(staffId) && !unsupported && !locked

  const onLockedRef = useRef(options.onLocked)
  useEffect(() => {
    onLockedRef.current = options.onLocked
  }, [options.onLocked])

  const requestLock = useCallback(async () => {
    if (!canLock || busyRef.current) return
    busyRef.current = true
    setLocking(true)
    try {
      const result = await lockSession()
      // 401 giữa chừng (phiên chết) ⇒ client.ts đã logout(): không khóa một phiên không còn.
      if (!useAuthStore.getState().token) return
      onLockedRef.current?.()
      // Hội thoại chat đang xem (ChatCenter sắp bị gỡ) ⇒ bỏ cờ, nếu không toast của hội thoại đó bị nuốt suốt lúc khóa.
      useChatOpenStore.getState().setViewing(null)
      useAuthStore.getState().setLocked(result?.lockedAt ?? '')
    } catch (error) {
      if (isLockUnsupported(error)) {
        useLockSupportStore.getState().markUnsupported()
        pushToast('Máy chủ chưa hỗ trợ tạm khóa phiên. Cần cập nhật máy chủ.', 'error')
      } else {
        pushToast(`Không khóa được: ${lockErrorText(error)}`, 'error')
      }
    } finally {
      busyRef.current = false
      setLocking(false)
    }
  }, [canLock])

  // Ctrl+L: chỉ khi KHÔNG đang gõ trong ô nhập và chưa khóa. Gỡ listener khi unmount / khi hết điều kiện.
  useEffect(() => {
    if (!canLock) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
      if (event.key.toLowerCase() !== 'l') return
      if (isTypingTarget(event.target)) return
      event.preventDefault()
      void requestLock()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canLock, requestLock])

  return { canLock, locking, requestLock }
}
