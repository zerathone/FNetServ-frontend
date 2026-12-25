/**
 * task device-approval-fe — mã thiết bị của trình duyệt này (nhớ thiết bị, KHÔNG nhớ phiên: token vẫn ở sessionStorage).
 * - Sinh 32 ký tự hex bằng `crypto.getRandomValues`. KHÔNG dùng `crypto.randomUUID`: web chạy trên LAN `http://192.168.x.x`
 *   không phải secure context nên hàm đó không tồn tại.
 * - Lưu `localStorage['fnet-device-id']`; thiếu hoặc sai định dạng thì sinh lại. `localStorage` bị chặn ⇒ giữ id trong bộ nhớ
 *   tới khi tải lại trang.
 * - Không bao giờ ghi log / đưa vào URL.
 */
const STORAGE_KEY = 'fnet-device-id'
const VALID_FORMAT = /^[A-Za-z0-9-]{32,64}$/

let memoryFallback: string | null = null

function generateDeviceId(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    // Trình duyệt quá cũ không có getRandomValues: vẫn cho ra id đủ dài (chỉ để nhận diện, không phải bí mật).
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function getDeviceId(): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored && VALID_FORMAT.test(stored)) return stored
    const fresh = generateDeviceId()
    window.localStorage.setItem(STORAGE_KEY, fresh)
    return fresh
  } catch {
    // localStorage bị chặn (chế độ riêng tư, chính sách trình duyệt): dùng id tạm trong bộ nhớ.
    if (!memoryFallback) memoryFallback = generateDeviceId()
    return memoryFallback
  }
}
