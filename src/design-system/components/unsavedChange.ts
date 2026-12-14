/**
 * Quy tắc tô nền ô tick/công tắc chưa lưu (cùng quy tắc trang Đặt máy trước):
 * mới bật chưa lưu → `is-added` (nền xanh), đang bật mà bị tắt chưa lưu → `is-removed` (nền đỏ); hết khi lưu.
 * `saved` = giá trị đã lưu (undefined = chưa có mốc, ví dụ đang tải ⇒ không tô). Trả chuỗi có dấu cách đầu để nối vào className.
 */
export function unsavedClass(checked: boolean, saved: boolean | undefined): string {
  if (saved === undefined || saved === checked) return ''
  return checked ? ' is-added' : ' is-removed'
}

/**
 * Ô chữ/số đã sửa mà chưa lưu → `is-changed` (nền xanh nhạt, cùng tông `is-added`); hết khi lưu hoặc sửa lại đúng giá trị cũ.
 * Dùng cho `<input className={`ds-input${changedClass(value, saved)}`}>`; `MoneyInput` và `Select` nhận prop `dirty` làm cùng việc.
 * `saved` undefined = chưa có mốc (đang tải) ⇒ không tô. Trả chuỗi có dấu cách đầu để nối vào className.
 */
export function changedClass(value: string | number | null, saved: string | number | null | undefined): string {
  if (saved === undefined || saved === value) return ''
  return ' is-changed'
}
