// Chuẩn hoá ngày/giờ cho thanh lọc báo cáo (/analysis/* và /dynamic-reports).
// Tách thuần TypeScript (không phụ thuộc React/DOM) để dùng chung và unit test trực tiếp.

export const REPORT_FROM_TIME_DEFAULT = '00:00'
export const REPORT_TO_TIME_DEFAULT = '23:59'
export const REPORT_CACHE_STALE_MS = 5 * 60 * 1000

/**
 * Các loại /rptv2 truy vấn trạng thái sống hiện tại và bỏ qua khoảng ngày (ServerSide_ai/ReportUtils.cpp):
 * - 15 (AccountDebit / Công nợ hội viên): luôn đọc UserTb.Debit + PaymentTb.ServicePaid = 0 hiện hành.
 * - 40 (Dashboard_account_statistic): luôn đếm TOTAL tài khoản đang hoạt động hiện hành.
 */
const ALWAYS_REALTIME_REPORT_TYPES = new Set([15, 40])

/** Ngày LOCAL dạng YYYY-MM-DD (toISOString lệch múi giờ: trước 7h sáng giờ VN ra ngày hôm trước). */
export function localTodayValue(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/**
 * Khoảng ngày có chạm tới hôm nay/tương lai hoặc thuộc loại báo cáo trạng thái sống:
 * dữ liệu thay đổi realtime ⇒ không dùng lại snapshot cache cũ khi mở lại trang hoặc đổi lọc quay về.
 */
export function isRealtimeReportRange(
  toDate?: string | null,
  reportType?: number,
  now: Date = new Date(),
): boolean {
  if (reportType !== undefined && ALWAYS_REALTIME_REPORT_TYPES.has(reportType)) return true
  if (!toDate || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) return true
  return toDate >= localTodayValue(now)
}

/** Thời gian giữ fresh (ms): 0 nếu khoảng ngày chứa hôm nay (realtime), 5 phút nếu hoàn toàn trong quá khứ. */
export function reportQueryStaleTime(
  toDate?: string | null,
  reportType?: number,
  now: Date = new Date(),
): number {
  return isRealtimeReportRange(toDate, reportType, now) ? 0 : REPORT_CACHE_STALE_MS
}

/** Kiểm tra khoảng ngày giờ hợp lệ; trả về thông báo lỗi hoặc null nếu hợp lệ. */
export function validateDateTimeRange(
  fromDate: string,
  toDate: string,
  fromTime: string = REPORT_FROM_TIME_DEFAULT,
  toTime: string = REPORT_TO_TIME_DEFAULT,
): string | null {
  if (!fromDate || !toDate) return 'Hãy chọn khoảng ngày.'
  if (fromDate > toDate) return 'Ngày bắt đầu không được sau ngày kết thúc.'
  if (fromDate === toDate && fromTime > toTime) return 'Giờ bắt đầu không được sau giờ kết thúc.'
  return null
}

/** Chuyển 'HH:mm' sang 'HH:mm:00' cho tham số `from_time` của /rptv2. */
export function toApiFromTime(hm: string): string {
  return /^\d{2}:\d{2}$/.test(hm) ? `${hm}:00` : `${REPORT_FROM_TIME_DEFAULT}:00`
}

/** Chuyển 'HH:mm' sang 'HH:mm:59' cho tham số `to_time` của /rptv2 (tính trọn phút kết thúc). */
export function toApiToTime(hm: string): string {
  return /^\d{2}:\d{2}$/.test(hm) ? `${hm}:59` : `${REPORT_TO_TIME_DEFAULT}:59`
}
