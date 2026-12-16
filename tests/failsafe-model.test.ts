import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clientSupportText,
  failsafeEnableConsequences,
  failsafeErrorCode,
  failsafeErrorMessage,
  FAILSAFE_MAINT_DEFAULT_MINUTES,
  FAILSAFE_MAINT_OPTIONS,
  formatMaintCountdown,
  formatMinutesVi,
  isFailsafeRuleInDomain,
  keyStateInfo,
  maintenanceOutcome,
  normalizeFailsafeStatus,
  parseFailsafeRuleText,
  ruleFromClientRuntime,
  savedRuleOrRequested,
  unsupportedClientCount,
  validateFailsafeRuleText,
} from '../src/features/settings/failsafeModel.ts'

test('luật: miền hợp lệ là 0 hoặc 3..120 (số nguyên)', () => {
  for (const ok of [0, 3, 4, 5, 10, 119, 120]) assert.equal(isFailsafeRuleInDomain(ok), true, `${ok}`)
  for (const bad of [-1, 1, 2, 121, 480, 3.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(isFailsafeRuleInDomain(bad), false, `${bad}`)
  }
})

test('luật: parse chữ chỉ nhận số nguyên thập phân thuần', () => {
  assert.equal(parseFailsafeRuleText('5'), 5)
  assert.equal(parseFailsafeRuleText('  10 '), 10)
  assert.equal(parseFailsafeRuleText('0'), 0)
  assert.equal(parseFailsafeRuleText('007'), 7)
  assert.equal(parseFailsafeRuleText('1234567'), 1234567)
  for (const bad of ['', '   ', '5.5', '5.', '-1', '+5', '1e1', 'abc', '5 phút', '0x10', '５', '１０', '٥', '1'.repeat(16)]) {
    assert.equal(parseFailsafeRuleText(bad), null, JSON.stringify(bad))
  }
})

test('luật: chuỗi toàn chữ số quá lớn báo "quá lớn/ngoài miền", không báo "không phải số nguyên"', () => {
  for (const big of ['121', '1234567', '99999999999', '9'.repeat(40)]) {
    const msg = validateFailsafeRuleText(big) ?? ''
    assert.match(msg, /quá lớn/, big)
    assert.match(msg, /0 \(tắt\) hoặc từ 3 đến 120/, big)
    assert.doesNotMatch(msg, /số nguyên/, big)
  }
  // Ký tự không phải chữ số ASCII vẫn là lỗi định dạng.
  for (const bad of ['+5', '５', '5.', '-5']) assert.match(validateFailsafeRuleText(bad) ?? '', /số nguyên/, bad)
  // 1, 2: nhỏ chứ không "quá lớn".
  assert.doesNotMatch(validateFailsafeRuleText('2') ?? '', /quá lớn/)
})

test('đọc/ghi luật: thiếu trường ⇒ undefined (api ném 404), PUT thiếu trường ⇒ tin giá trị đã gửi', () => {
  assert.equal(ruleFromClientRuntime({ failsafeResetMinutes: 10 }), 10)
  assert.equal(ruleFromClientRuntime({ failsafeResetMinutes: 0 }), 0)
  for (const bad of [undefined, null, {}, { failsafeResetMinutes: '10' }, { failsafeResetMinutes: null }, { failsafeResetMinutes: Number.NaN }]) {
    assert.equal(ruleFromClientRuntime(bad as never), undefined, JSON.stringify(bad))
  }
  assert.equal(savedRuleOrRequested({ failsafeResetMinutes: 5 }, 7), 5)
  assert.equal(savedRuleOrRequested({}, 7), 7)
  assert.equal(savedRuleOrRequested(undefined, 0), 0)
})

test('luật: validate báo lỗi ngay trên ô, hợp lệ trả null', () => {
  for (const ok of ['0', '3', '5', '120', ' 60 ']) assert.equal(validateFailsafeRuleText(ok), null, ok)
  assert.match(validateFailsafeRuleText('') ?? '', /nhập/)
  assert.match(validateFailsafeRuleText('2') ?? '', /0 \(tắt\) hoặc từ 3 đến 120/)
  assert.match(validateFailsafeRuleText('1') ?? '', /từ 3 đến 120/)
  assert.match(validateFailsafeRuleText('121') ?? '', /từ 3 đến 120/)
  assert.match(validateFailsafeRuleText('-5') ?? '', /số nguyên/)
  assert.match(validateFailsafeRuleText('+5') ?? '', /số nguyên/)
  assert.match(validateFailsafeRuleText('5.5') ?? '', /số nguyên/)
})

test('định dạng phút: dưới 1 giờ, tròn giờ, giờ + phút, giá trị xấu', () => {
  assert.equal(formatMinutesVi(0), '0 phút')
  assert.equal(formatMinutesVi(1), '1 phút')
  assert.equal(formatMinutesVi(45), '45 phút')
  assert.equal(formatMinutesVi(59), '59 phút')
  assert.equal(formatMinutesVi(60), '1 giờ')
  assert.equal(formatMinutesVi(75), '1 giờ 15 phút')
  assert.equal(formatMinutesVi(480), '8 giờ')
  assert.equal(formatMinutesVi(-3), '0 phút')
  assert.equal(formatMinutesVi(Number.NaN), '0 phút')
  assert.equal(formatMinutesVi(90.9), '1 giờ 30 phút')
})

test('đếm ngược bảo trì: null khi không bảo trì, có chữ khi còn thời gian', () => {
  assert.equal(formatMaintCountdown(0), null)
  assert.equal(formatMaintCountdown(-1), null)
  assert.equal(formatMaintCountdown(Number.NaN), null)
  assert.equal(formatMaintCountdown(29), 'Đang bảo trì, còn 29 phút')
  assert.equal(formatMaintCountdown(125), 'Đang bảo trì, còn 2 giờ 5 phút')
})

test('mốc bảo trì: 15/30/60/120/240/480, mặc định 30 nằm trong danh sách và không vượt trần 480', () => {
  assert.deepEqual([...FAILSAFE_MAINT_OPTIONS], [15, 30, 60, 120, 240, 480])
  assert.equal(FAILSAFE_MAINT_DEFAULT_MINUTES, 30)
  assert.ok(FAILSAFE_MAINT_OPTIONS.includes(FAILSAFE_MAINT_DEFAULT_MINUTES))
  assert.ok(Math.max(...FAILSAFE_MAINT_OPTIONS) <= 480)
})

test('trạng thái khoá: none/ok có chữ riêng, giá trị lạ (kể cả corrupt cũ) không đoán', () => {
  assert.equal(keyStateInfo('ok').tone, 'success')
  assert.equal(keyStateInfo('ok').label, 'Sẵn sàng')
  assert.equal(keyStateInfo('none').tone, 'neutral')
  assert.equal(keyStateInfo('none').label, 'Chưa sẵn sàng')
  assert.match(keyStateInfo('none').hint, /tự động/)
  for (const odd of ['corrupt', '', 'OK']) {
    const info = keyStateInfo(odd)
    assert.equal(info.tone, 'warning', odd)
    assert.match(info.label, /Không xác định/)
  }
})

test('máy hỗ trợ: chữ N/M và số máy chưa hỗ trợ không âm', () => {
  assert.equal(clientSupportText(3, 10), '3/10 máy hỗ trợ')
  assert.equal(clientSupportText(0, 0), '0/0 máy hỗ trợ')
  assert.equal(unsupportedClientCount(3, 10), 7)
  assert.equal(unsupportedClientCount(10, 10), 0)
  assert.equal(unsupportedClientCount(11, 10), 0)
})

test('chuẩn hoá trạng thái: số dạng chuỗi, thiếu trường, rác', () => {
  assert.deepEqual(
    normalizeFailsafeStatus({
      ruleMin: 10,
      maintRemainingMin: 25,
      keyState: 'ok',
      kid: '39c1b95ed96ff9d6',
      capableClients: 4,
      totalClients: 6,
      minClientVersion: '2.1.7',
    }),
    {
      ruleMin: 10,
      maintRemainingMin: 25,
      keyState: 'ok',
      kid: '39c1b95ed96ff9d6',
      capableClients: 4,
      totalClients: 6,
      minClientVersion: '2.1.7',
    },
  )
  const loose = normalizeFailsafeStatus({ ruleMin: '5', maintRemainingMin: '-2', capableClients: 'x', kid: 7 })
  assert.equal(loose.ruleMin, 5)
  assert.equal(loose.maintRemainingMin, 0)
  assert.equal(loose.capableClients, 0)
  assert.equal(loose.kid, '')
  assert.equal(loose.keyState, '')
  // Số thập phân dạng chuỗi bị cắt phần lẻ; chuỗi rỗng/khoảng trắng ⇒ 0.
  const decimals = normalizeFailsafeStatus({ ruleMin: '5.9', maintRemainingMin: '', capableClients: '  ', totalClients: '7.2' })
  assert.equal(decimals.ruleMin, 5)
  assert.equal(decimals.maintRemainingMin, 0)
  assert.equal(decimals.capableClients, 0)
  assert.equal(decimals.totalClients, 7)
  for (const junk of [null, undefined, 'x', 5, []]) {
    const s = normalizeFailsafeStatus(junk)
    assert.equal(s.ruleMin, 0)
    assert.equal(s.totalClients, 0)
  }
})

test('hộp xác nhận bật: nêu máy đang có phiên, không áp dụng máy chờ/quản trị, phải bấm Bảo trì', () => {
  const text = failsafeEnableConsequences(7).join('\n')
  assert.match(text, /7 phút/)
  assert.match(text, /đang có phiên/)
  assert.match(text, /máy đang chờ/)
  assert.match(text, /quản trị/)
  assert.match(text, /“Bảo trì” trước/)
})

test('kết quả bảo trì: rule_off không phải lỗi, hủy, bật, có máy chưa nhận', () => {
  const base = { applied: true, minutes: 30, ruleMin: 5, maintRemainingMin: 30, note: '', sent: 8, failed: 0 }
  assert.deepEqual(maintenanceOutcome({ ...base, applied: false, note: 'rule_off', maintRemainingMin: 0 }, 30), {
    tone: 'warning',
    message: 'Chưa bật tính năng, bảo trì chưa có tác dụng.',
  })
  assert.equal(maintenanceOutcome({ ...base, applied: false, note: 'khac' }, 30).tone, 'warning')
  assert.deepEqual(maintenanceOutcome(base, 30), { tone: 'success', message: 'Đã bật bảo trì 30 phút.' })
  assert.deepEqual(maintenanceOutcome({ ...base, minutes: 0, maintRemainingMin: 0 }, 0), {
    tone: 'success',
    message: 'Đã hủy bảo trì.',
  })
  const partial = maintenanceOutcome({ ...base, failed: 2 }, 30)
  assert.equal(partial.tone, 'warning')
  assert.match(partial.message, /2 máy chưa nhận/)
  // Hủy bảo trì mà có máy chưa nhận: vẫn là "đã hủy" + cảnh báo, không phải thành công trơn.
  const cancelPartial = maintenanceOutcome({ ...base, minutes: 0, maintRemainingMin: 0, failed: 3 }, 0)
  assert.equal(cancelPartial.tone, 'warning')
  assert.match(cancelPartial.message, /^Đã hủy bảo trì\./)
  assert.match(cancelPartial.message, /3 máy chưa nhận/)
})

test('kết quả bảo trì: server thật khi chưa có khóa trả applied:true + no_key + sent:0 ⇒ cảnh báo, KHÔNG báo thành công', () => {
  const real = { applied: true, minutes: 30, ruleMin: 5, maintRemainingMin: 30, note: 'no_key', sent: 0, failed: 0 }
  for (const requested of [30, 0]) {
    const out = maintenanceOutcome(requested === 0 ? { ...real, minutes: 0, maintRemainingMin: 0 } : real, requested)
    assert.equal(out.tone, 'warning', `requested=${requested}`)
    assert.match(out.message, /chưa có khóa định danh/)
    assert.match(out.message, /chưa gửi được tới máy trạm/)
    assert.doesNotMatch(out.message, /^Đã bật bảo trì/)
  }
  assert.match(maintenanceOutcome(real, 30).message, /^Bảo trì đã được ghi nhận trên máy chủ/)
  assert.match(maintenanceOutcome({ ...real, minutes: 0, maintRemainingMin: 0 }, 0).message, /hủy bảo trì/)
  // no_key đi trước cả khi cờ applied=false.
  assert.equal(maintenanceOutcome({ ...real, applied: false }, 30).tone, 'warning')
  assert.match(maintenanceOutcome({ ...real, applied: false }, 30).message, /chưa có khóa định danh/)
})

test('lỗi API: mã ngắn từ thân phản hồi → câu tiếng Việt; mã lạ giữ thông điệp gốc', () => {
  assert.equal(failsafeErrorCode({ error: 'FAILSAFE_KEY_ERROR' }), 'FAILSAFE_KEY_ERROR')
  assert.equal(failsafeErrorCode({ code: 'X' }), 'X')
  assert.equal(failsafeErrorCode(undefined), undefined)
  assert.equal(failsafeErrorCode('chuỗi'), undefined)
  assert.match(
    failsafeErrorMessage({ message: 'failsafe key unavailable: x', details: { error: 'FAILSAFE_KEY_ERROR' } }),
    /Không lưu được khóa định danh/,
  )
  assert.match(
    failsafeErrorMessage({ message: 'x', details: { error: 'INVALID_FAILSAFE_RESET_MIN' } }),
    /0 \(tắt\) hoặc từ 3 đến 120/,
  )
  assert.match(failsafeErrorMessage({ message: 'x', details: { error: 'INVALID_MINUTES' } }), /0 đến 480/)
  assert.match(failsafeErrorMessage({ message: 'forbidden' }), /quản trị viên/)
  assert.equal(failsafeErrorMessage({ message: 'Lỗi khác', details: undefined }), 'Lỗi khác')
})
