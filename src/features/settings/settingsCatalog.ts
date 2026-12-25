// Danh mục mục con của trang Cài đặt — dữ liệu thuần, dùng chung cho:
//  - SettingsPage (thanh điều hướng bên trái + đọc ?section= / ?focus= từ URL);
//  - thanh tìm kiếm menu (layouts/navSearch) để tìm thẳng tới từng cài đặt con.
// Thêm một cài đặt mới vào trang => thêm 1 dòng vào SETTINGS_SEARCH_ENTRIES (anchor = id phần tử, bỏ tiền tố `setting-`).

export type SettingsSection =
  | 'general'
  | 'workstation'
  | 'payment'
  | 'orders'
  | 'shift'
  | 'wsmap'
  | 'security'

export const SETTINGS_SECTIONS: Array<{
  id: SettingsSection
  label: string
  description: string
}> = [
  { id: 'general', label: 'Thiết lập chung', description: 'Thông tin phòng máy, làm tròn tiền, mức nạp' },
  { id: 'workstation', label: 'Máy trạm', description: 'Đăng nhập lại, khóa và tự tắt' },
  { id: 'payment', label: 'Phương thức thanh toán', description: 'Combo ở máy trạm, nạp tiền ở quầy, menu order' },
  { id: 'orders', label: 'Đơn hàng', description: 'Bán kèm, kho nguyên liệu, cảnh báo hàng đơn chờ' },
  { id: 'shift', label: 'Ca làm việc', description: 'Chế độ mở ca, chốt ca của thu ngân' },
  { id: 'wsmap', label: 'Sơ đồ máy trạm', description: 'Vị trí máy, tường và đồ vật' },
  { id: 'security', label: 'Bảo mật và lưu trữ', description: 'Tài khoản ADMIN và lưu trữ nhật ký' },
]

export function parseSettingsSection(value: string | null): SettingsSection {
  // Link/bookmark cũ: 'cafe' + 'system' đã gộp thành 'general'; 'appearance' (Giao diện) đã bỏ vì theme tự đổi
  // được ở thanh trên. Mọi giá trị lạ rơi về mục đầu.
  return SETTINGS_SECTIONS.find((item) => item.id === value)?.id ?? 'general'
}

export function settingsPath(section: SettingsSection, anchor?: string) {
  const params = new URLSearchParams({ section })
  if (anchor) params.set('focus', anchor)
  return `/settings?${params.toString()}`
}

export type SettingsSearchEntry = {
  /** Mục của trang Cài đặt; `null` = khối nằm ở trang khác (khi đó bắt buộc có `to`). */
  section: SettingsSection | null
  /** id phần tử trong trang (không gồm tiền tố `setting-`) để cuộn tới + nháy sáng. Bỏ trống = đầu mục. */
  anchor?: string
  /** Đường dẫn đầy đủ khi khối không nằm trong trang Cài đặt (vd `/notification-settings?focus=notify-server`). */
  to?: string
  /** Tên trang hiển thị trong đường dẫn chữ khi `section = null`. */
  pageLabel?: string
  label: string
  keywords: string[]
}

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  // Thông tin phòng máy
  { section: 'general', label: 'Thông tin phòng máy', keywords: ['tên phòng máy', 'địa chỉ', 'số điện thoại', 'email', 'website', 'fanpage', 'biên nhận', 'liên hệ'] },

  // Quy tắc hệ thống
  { section: 'general', anchor: 'rounding', label: 'Đơn vị làm tròn tiền', keywords: ['làm tròn', 'tròn tiền', 'bước giá', 'đơn vị tiền'] },
  { section: 'general', anchor: 'rounding-type', label: 'Kiểu làm tròn (trung bình / lên)', keywords: ['làm tròn lên', 'làm tròn trung bình', 'tròn tiền'] },
  { section: 'general', anchor: 'show-min', label: 'Mức nạp tối thiểu', keywords: ['nạp tối thiểu', 'số tiền nạp ít nhất', 'số dư tối thiểu', 'khấu trừ', 'hiển thị mức nạp'] },
  { section: 'general', anchor: 'refund-online', label: 'Hoàn tiền khi ngừng sử dụng', keywords: ['trả lại tiền', 'hoàn tiền', 'kết thúc phiên', 'ngừng chơi'] },
  { section: 'general', anchor: 'refund-offline', label: 'Hoàn tiền khi mất kết nối', keywords: ['trả lại tiền', 'hoàn tiền', 'mất điện', 'mất mạng', 'rớt mạng'] },
  { section: 'general', anchor: 'charge-warning', label: 'Tiếp tục tính tiền khi mất kết nối', keywords: ['tính tiền', 'cảnh báo mất kết nối', 'hội viên', 'mất điện', 'rớt mạng'] },
  // Vai trò nhân viên (task staff-roles SR-3): công tắc bật/tắt tính năng, khối riêng ở tab Thiết lập chung.
  { section: 'general', anchor: 'roles-feature', label: 'Bật / tắt tính năng vai trò nhân viên', keywords: ['vai trò nhân viên', 'vai tro nhan vien', 'vai trò', 'phân quyền', 'phân quyền theo vai trò', 'thu ngân', 'quyền nhân viên', 'quyền thu ngân', 'bật vai trò', 'tắt vai trò', 'role'] },
  // Thời hạn hoàn tiền: đã chuyển sang tab Phương thức thanh toán (anchor + từ khoá giữ nguyên để deep-link cũ vẫn chạy).
  { section: 'payment', anchor: 'refund-timeout', label: 'Thời hạn hoàn tiền (số phút)', keywords: ['hoàn tiền', 'trả lại tiền', 'hết hạn hoàn tiền', 'quá hạn hoàn tiền', 'số phút hoàn tiền', 'phiếu thu', 'refund', 'thoi han hoan tien', 'hoan tien'] },

  // Máy trạm
  { section: 'workstation', anchor: 'sys-functions', label: 'Chức năng hệ thống trên máy trạm', keywords: ['chức năng hệ thống', 'task manager', 'registry', 'cmd', 'chặn chức năng', 'client'] },
  { section: 'workstation', anchor: 'sys-functions', label: 'Lịch tắt máy', keywords: ['hẹn giờ tắt', 'tắt máy theo lịch', 'shutdown', 'đóng cửa', 'tắt tất cả máy'] },
  { section: 'workstation', anchor: 'auto-relogin', label: 'Tự đăng nhập lại', keywords: ['khôi phục phiên', 'rớt mạng', 'mất kết nối', 'đăng nhập lại'] },
  { section: 'workstation', anchor: 'lock-screen', label: 'Khóa màn hình khi không dùng', keywords: ['màn hình khóa', 'máy chờ', 'trạng thái chờ', 'lock'] },
  { section: 'workstation', anchor: 'first-login-pwd', label: 'Đổi mật khẩu lần đầu đăng nhập', keywords: ['mật khẩu', 'khách mới', 'đăng nhập đầu tiên', 'bắt buộc đổi'] },
  { section: 'workstation', anchor: 'chat-history', label: 'Lịch sử giao tiếp các phiên trước', keywords: ['chat', 'tin nhắn', 'xóa lịch sử', 'lưu lịch sử', 'phiên mới'] },
  { section: 'workstation', anchor: 'auto-off', label: 'Tự tắt máy Sẵn sàng sau N phút', keywords: ['tự tắt máy', 'máy rảnh', 'máy sẵn sàng', 'tiết kiệm điện', 'shutdown'] },
  { section: 'workstation', anchor: 'auto-close-app', label: 'Tự đóng ứng dụng trên máy Sẵn sàng', keywords: ['đóng game', 'đóng ứng dụng', 'máy sẵn sàng', 'máy rảnh', 'kill app'] },
  { section: 'workstation', anchor: 'login-config', label: 'Đăng nhập máy trạm (mã QR đăng ký hội viên, vị trí form đăng nhập)', keywords: ['form đăng nhập', 'màn hình đăng nhập', 'đăng nhập máy trạm', 'vị trí form', 'bên trái', 'ở giữa', 'bên phải', 'mã qr đăng ký', 'qr đăng ký hội viên', 'đăng ký hội viên', 'đăng ký tài khoản', 'login', 'dang nhap may tram', 'vi tri form dang nhap', 'ma qr dang ky'] },
  { section: 'workstation', anchor: 'chat-channel', label: 'Kênh chat Messenger', keywords: ['messenger', 'facebook', 'zalo', 'chat khách', 'nhắn tin', 'kênh chat'] },

  { section: 'workstation', anchor: 'client-display', label: 'Hiển thị trên máy trạm (đơn giá, thời gian còn lại)', keywords: ['hiện giá', 'ẩn giá', 'đơn giá', 'giá tiền', 'giá nhóm máy', 'thời gian còn lại', 'giá một giờ', 'client'] },

  { section: 'workstation', anchor: 'client-runtime', label: 'Vận hành máy trạm (tự khởi động lại, giám sát phần cứng, hub web, kiểm tra IP)', keywords: ['tự khởi động lại', 'khởi động lại máy trạm', 'máy treo', 'treo máy', 'paused reset', 'watcher', 'chống gian lận', 'giám sát phần cứng', 'phần cứng', 'nhiệt độ', 'hub web', 'hub máy trạm', 'kiểm tra ip', 'địa chỉ ip', 'ip nghiêm ngặt', 'nat', 'client_ip_mismatch', 'client', 'tu khoi dong lai', 'may tram', 'giam sat phan cung', 'kiem tra ip'] },

  // Chống ngắt kết nối máy chủ (task ws-failsafe B1) — chỉ ADMIN thấy khối này; người khác tìm ra sẽ rơi về đầu mục Máy trạm.
  { section: 'workstation', anchor: 'failsafe', label: 'Chống ngắt kết nối máy chủ (máy trạm tự khởi động lại khi mất kết nối)', keywords: ['chống ngắt kết nối', 'chống cắt mạng', 'cắt mạng', 'rút dây mạng', 'ngắt kết nối máy chủ', 'mất kết nối máy chủ', 'tự khởi động lại', 'tự reset', 'reset máy trạm', 'netcut', 'chống gian lận', 'bảo trì máy chủ', 'bảo trì', 'tắt máy chủ', 'failsafe', 'chong ngat ket noi', 'chong cat mang', 'bao tri may chu', 'bao tri'] },

  // Phương thức thanh toán
  { section: 'payment', anchor: 'combo-payment', label: 'Thanh toán combo tại máy trạm', keywords: ['combo', 'qr', 'chuyển khoản', 'tiền mặt', 'cấn trừ', 'phương thức thanh toán', 'nút thanh toán', 'mua combo'] },
  { section: 'payment', anchor: 'counter-payment', label: 'Nạp tiền tại thu ngân (chuyển khoản)', keywords: ['chuyển khoản', 'nạp tiền', 'thu ngân', 'quầy', 'bật tắt chuyển khoản', 'nút chuyển khoản'] },
  { section: 'payment', anchor: 'service-payment', label: 'Thanh toán menu order (dịch vụ)', keywords: ['menu order', 'dịch vụ', 'gọi món', 'thanh toán dịch vụ', 'icafe', 'qr', 'tiền mặt', 'cấn trừ', 'phương thức thanh toán'] },

  { section: 'payment', anchor: 'qr-flags', label: 'Thanh toán QR: ghi sổ đơn và xác nhận thủ công', keywords: ['qr', 'mã qr', 'chuyển khoản', 'ghi sổ đơn qr', 'đã nhận được tiền', 'xác nhận thủ công', 'xác nhận tay', 'thu ngân xác nhận', 'đơn chờ thanh toán', 'ghi so don qr', 'da nhan duoc tien', 'xac nhan thu cong'] },

  // Đơn hàng
  { section: 'orders', anchor: 'shop-counter', label: 'Bán kèm và kho nguyên liệu', keywords: ['bán kèm', 'topping', 'kho nguyên liệu', 'nguyên liệu', 'công thức', 'trừ kho', 'bán tại quầy', 'ffood', 'icafe', 'tiêu hao', 'ban kem', 'kho nguyen lieu'] },
  { section: 'orders', anchor: 'order-queue', label: 'Cảnh báo hàng đơn chờ', keywords: ['đơn chờ', 'chờ lâu', 'cảnh báo vàng', 'cảnh báo đỏ', 'giữ nguyên liệu', 'số phút', 'đơn hàng', 'gọi món'] },

  // Ca làm việc
  { section: 'shift', anchor: 'shift-mode', label: 'Chế độ ca làm việc', keywords: ['ca làm việc', 'mở ca', 'chốt ca', 'bắt buộc mở ca', 'ghi sổ ca', 'tắt ca', 'chế độ ca', 'thu ngân', 'bàn giao ca', 'dừng nhận đơn', 'dừng nhận đơn', 'tạm dừng nhận đơn', 'kiểm kho giao ca'] },

  // Sơ đồ máy trạm
  { section: 'wsmap', label: 'Sơ đồ máy trạm', keywords: ['bản đồ', 'vị trí máy', 'sắp xếp máy', 'tường', 'đồ vật', 'bố trí phòng'] },

  // Bảo mật
  { section: 'security', anchor: 'admin-account', label: 'Đổi tài khoản / mật khẩu ADMIN phần mềm', keywords: ['mật khẩu admin', 'đổi mật khẩu', 'tên đăng nhập', 'quản trị', 'tài khoản quản trị'] },
  { section: 'security', anchor: 'ws-admin-account', label: 'Đổi tài khoản ADMIN máy trạm', keywords: ['mật khẩu admin máy trạm', 'admin client', 'đổi mật khẩu', 'quyền admin trên máy trạm'] },
  { section: 'security', anchor: 'retention', label: 'Lưu trữ nhật ký (thời gian giữ)', keywords: ['thời gian giữ nhật ký', 'dọn dẹp', 'xóa nhật ký', 'giữ dữ liệu', 'số ngày', 'sao lưu', 'backup', 'log', 'tự động dọn', 'nhật ký hệ thống', 'nhật ký thẻ nạp', 'nhật ký website', 'nhật ký máy chủ', 'nhật ký sử dụng', 'nhật ký cảnh báo', 'bản ghi'] },
  { section: 'security', anchor: 'backup-schedule', label: 'Lịch sao lưu dữ liệu', keywords: ['sao lưu', 'sao luu', 'backup', 'lịch sao lưu', 'lich sao luu', 'sao lưu tự động', 'sao lưu mỗi ngày', 'sao lưu mỗi tuần', 'sao lưu mỗi giờ', 'nén bản sao', 'thư mục sao lưu', 'thư mục lưu', 'datadir', 'mysql', 'cơ sở dữ liệu', 'dữ liệu', 'du lieu'] },
  { section: 'security', anchor: 'webblock-auto', label: 'Tự cập nhật danh sách chặn web', keywords: ['chặn web', 'chan web', 'danh sách chặn', 'cập nhật chặn web', 'tự cập nhật', 'blacklist', 'cấm web', 'website', 'icafe', 'fnet'] },
  { section: 'security', anchor: 'remote-control', label: 'Điều khiển từ xa (WebSocket, điều khiển màn hình máy trạm)', keywords: ['điều khiển từ xa', 'dieu khien tu xa', 'remote', 'vnc', 'novnc', 'websocket', 'ws', 'xem màn hình', 'điều khiển màn hình', 'màn hình máy trạm', 'màn hình máy khách', 'thời gian thực'] },
  { section: 'security', anchor: 'device-approval', label: 'Duyệt thiết bị (chấp nhận, đăng xuất, thu hồi thiết bị web)', keywords: ['duyệt thiết bị', 'duyet thiet bi', 'chấp nhận thiết bị', 'thiết bị web', 'thiết bị lạ', 'máy lạ', 'đăng xuất thiết bị', 'thu hồi thiết bị', 'từ chối thiết bị', 'chờ duyệt', 'mạng lan', 'bảo mật đăng nhập'] },

  // Trang Thiết lập thông báo (khối quản trị viên, cờ của cả máy chủ)
  { section: null, to: '/notification-settings?focus=notify-server', pageLabel: 'Thiết lập thông báo', anchor: 'notify-server', label: 'Thông báo trên máy chủ (khách xin nạp tiền)', keywords: ['thông báo máy chủ', 'thong bao may chu', 'khách xin nạp', 'khach xin nap', 'xin nạp tiền', 'từ khóa xin nạp', 'từ khóa nạp tiền', 'tin nhắn hội viên', 'chuông máy chủ', 'bật tắt thông báo', 'notify'] },
  // task sound-web S7: khối quản trị âm thanh dùng chung (nơi phát + tệp âm thanh riêng từng tín hiệu) nằm trong thẻ Âm thanh.
  { section: null, to: '/notification-settings?focus=sound-shared', pageLabel: 'Thiết lập thông báo', anchor: 'sound-shared', label: 'Âm thanh dùng chung (máy chủ)', keywords: ['âm thanh', 'am thanh', 'tiếng báo', 'tieng bao', 'chuông', 'âm báo', 'nơi phát', 'noi phat', 'loa máy chủ', 'loa may chu', 'tệp âm thanh', 'tep am thanh', 'file âm thanh', 'nhạc chuông', 'tiếng riêng', 'sound', 'audio', 'wav'] },
]
