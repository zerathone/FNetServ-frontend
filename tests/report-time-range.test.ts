import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isRealtimeReportRange,
  localTodayValue,
  REPORT_CACHE_STALE_MS,
  REPORT_FROM_TIME_DEFAULT,
  REPORT_TO_TIME_DEFAULT,
  reportQueryStaleTime,
  toApiFromTime,
  toApiToTime,
  validateDateTimeRange,
} from '../src/features/reports/reportTimeRange.ts'

test('localTodayValue: định dạng YYYY-MM-DD theo giờ địa phương', () => {
  assert.equal(localTodayValue(new Date(2026, 11, 1, 0, 15)), '2026-12-01')
  assert.equal(localTodayValue(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
})

test('validateDateTimeRange: thiếu ngày, ngày đảo chiều, cùng ngày giờ đảo chiều', () => {
  assert.equal(validateDateTimeRange('', '2026-12-01'), 'Hãy chọn khoảng ngày.')
  assert.equal(validateDateTimeRange('2026-12-01', ''), 'Hãy chọn khoảng ngày.')
  assert.equal(validateDateTimeRange('2026-12-02', '2026-12-01'), 'Ngày bắt đầu không được sau ngày kết thúc.')
  assert.equal(
    validateDateTimeRange('2026-12-01', '2026-12-01', '17:30', '08:00'),
    'Giờ bắt đầu không được sau giờ kết thúc.',
  )
  assert.equal(validateDateTimeRange('2026-12-01', '2026-12-01', '08:00', '08:00'), null)
  assert.equal(validateDateTimeRange('2026-12-01', '2026-12-02', '17:30', '08:00'), null)
})

test('toApiFromTime / toApiToTime: giữ trọn phút đầu (:00) và phút cuối (:59), fallback khi sai định dạng', () => {
  assert.equal(toApiFromTime(REPORT_FROM_TIME_DEFAULT), '00:00:00')
  assert.equal(toApiToTime(REPORT_TO_TIME_DEFAULT), '23:59:59')
  assert.equal(toApiFromTime('08:30'), '08:30:00')
  assert.equal(toApiToTime('17:45'), '17:45:59')
  assert.equal(toApiFromTime('bad'), '00:00:00')
  assert.equal(toApiToTime(''), '23:59:59')
})

test('isRealtimeReportRange / reportQueryStaleTime: ngày hôm nay luôn staleTime=0, quá khứ cache 5 phút', () => {
  const now = new Date(2026, 11, 1, 15, 20)
  assert.equal(isRealtimeReportRange('2026-12-01', 41, now), true)
  assert.equal(reportQueryStaleTime('2026-12-01', 41, now), 0)

  // Khoảng tương lai (vd preset Tháng này 01/12..31/12) vẫn là realtime
  assert.equal(isRealtimeReportRange('2026-12-31', 41, now), true)
  assert.equal(reportQueryStaleTime('2026-12-31', 41, now), 0)

  // Khoảng hoàn toàn trong quá khứ: cache 5 phút
  assert.equal(isRealtimeReportRange('2026-11-30', 41, now), false)
  assert.equal(reportQueryStaleTime('2026-11-30', 41, now), REPORT_CACHE_STALE_MS)
  assert.equal(reportQueryStaleTime('2026-11-01', 1, now), REPORT_CACHE_STALE_MS)

  // Báo cáo trạng thái sống hiện tại (15 = công nợ hội viên, 40 = thống kê tài khoản) bỏ qua ngày ⇒ luôn staleTime=0
  assert.equal(isRealtimeReportRange('2026-11-30', 15, now), true)
  assert.equal(reportQueryStaleTime('2026-11-30', 15, now), 0)
  assert.equal(isRealtimeReportRange('2026-11-30', 40, now), true)
  assert.equal(reportQueryStaleTime('2026-11-30', 40, now), 0)

  // Ngày thiếu/sai định dạng ⇒ fallback an toàn không cache
  assert.equal(isRealtimeReportRange('', 41, now), true)
  assert.equal(reportQueryStaleTime(null, 41, now), 0)
})
