import type { VoucherLog } from '../../api/logs.ts'

export const PAYMENT_TYPES = {
  GUEST_SERVICE: 1,
  SERVICE_CASH: 2,
  SERVICE_DEDUCT: 3,
  TIME_FEE: 4,
  TRANSFER_SERVICE: 9,
  TRANSFER_FEE: 10,
  SERVICE_DONATE: 18,
  MEMBER_RECHARGE_ONLINE: 20,
  COMBO_ONLINE: 23,
  COMBO_QR: 25,
  MEMBER_RECHARGE_QR: 26,
  SERVICE_ONLINE: 27,
  SERVICE_QR: 28,
  REFUND_CASH: 33,
  REFUND_ONLINE: 34,
  REFUND_SERVICE_CASH: 36,
  REFUND_SERVICE_ONLINE: 37,
} as const

const SERVICE_PAID_CANCELED = 3

/** Quyền "Xóa nhật ký giao dịch" (R_DELETE_PAYMENT, define.h). */
export const R_DELETE_PAYMENT = 41

/**
 * Nút "Xóa nhật ký" cần route `POST /logs/voucher/truncate` ở server. BE đã có
 * (ServerSide_ai f887247 + 0d6f626, harness test_voucher_truncate.ps1 49/49) →
 * bật. Đặt `false` để ẩn nút nếu phải rollback FE trước BE.
 */
export const VOUCHER_TRUNCATE_ENABLED = true

export function paymentTypeLabel(type: number) {
  switch (type) {
    case PAYMENT_TYPES.GUEST_SERVICE:
      return 'Dịch vụ khách tại quầy'
    case PAYMENT_TYPES.SERVICE_CASH:
      return 'Dịch vụ tiền mặt'
    case PAYMENT_TYPES.SERVICE_DEDUCT:
      return 'Cấn trừ dịch vụ'
    case PAYMENT_TYPES.TIME_FEE:
      return 'Thời gian sử dụng'
    case PAYMENT_TYPES.TRANSFER_SERVICE:
      return 'Chuyển phí dịch vụ'
    case PAYMENT_TYPES.TRANSFER_FEE:
      return 'Chuyển phí thời gian'
    case PAYMENT_TYPES.SERVICE_DONATE:
      return 'Dịch vụ tặng kèm'
    case PAYMENT_TYPES.MEMBER_RECHARGE_ONLINE:
      return 'Nạp hội viên online'
    case PAYMENT_TYPES.COMBO_ONLINE:
      return 'Bán combo online'
    case PAYMENT_TYPES.COMBO_QR:
      return 'Bán combo QR'
    case PAYMENT_TYPES.MEMBER_RECHARGE_QR:
      return 'Nạp hội viên QR'
    case PAYMENT_TYPES.SERVICE_ONLINE:
      return 'Dịch vụ online'
    case PAYMENT_TYPES.SERVICE_QR:
      return 'Dịch vụ QR'
    case PAYMENT_TYPES.REFUND_CASH:
    case PAYMENT_TYPES.REFUND_SERVICE_CASH:
      return 'Hoàn tiền mặt'
    case PAYMENT_TYPES.REFUND_ONLINE:
    case PAYMENT_TYPES.REFUND_SERVICE_ONLINE:
      return 'Hoàn online'
    default:
      return `Loại giao dịch ${type}`
  }
}

/** ServicePaid = 1 (define.h SERVICE_PAID): đã thanh toán. MFC chỉ hiện ngày/giờ thanh toán khi giá trị này. */
export const SERVICE_PAID = 1

const MANUAL_NOTE_PREFIX = '[XN TAY] '

/**
 * Ghi chú hiển thị — parity cột "Ghi chú" của MFC nhật ký giao dịch (VoucherLogList.cpp):
 * - Tiền tố kỹ thuật "[XN TAY] #<staffId> " đổi thành "[XÁC NHẬN] " (chỉ lúc hiển thị, DB giữ nguyên).
 * - Có ghi chú người dùng thì nối "note. (userNote)"; riêng phiếu tặng giờ KM (type 16) bỏ userNote.
 */
export function voucherNoteText(voucher: VoucherLog) {
  let note = voucher.note ?? ''
  if (note.startsWith(MANUAL_NOTE_PREFIX)) {
    const rest = note.slice(MANUAL_NOTE_PREFIX.length).replace(/^#\d+ ?/, '')
    note = `[XÁC NHẬN] ${rest}`
  }
  const userNote = voucher.userNote ?? ''
  if (userNote === '' || voucher.paymentType === 16) return note
  return `${note}. (${userNote})`
}

export function hasServiceDetails(type: number) {
  return [
    PAYMENT_TYPES.GUEST_SERVICE,
    PAYMENT_TYPES.SERVICE_CASH,
    PAYMENT_TYPES.SERVICE_DEDUCT,
    PAYMENT_TYPES.TRANSFER_SERVICE,
    PAYMENT_TYPES.SERVICE_DONATE,
  ].includes(type as never)
}

export function hasTransferDetails(type: number) {
  return type === PAYMENT_TYPES.TRANSFER_SERVICE || type === PAYMENT_TYPES.TRANSFER_FEE
}

export function mayHaveChangePCDetails(type: number) {
  return type === PAYMENT_TYPES.TIME_FEE || type === PAYMENT_TYPES.TRANSFER_FEE
}

// Phiếu nạp tiền hội viên (tiền mặt / chuyển khoản / QR) mới tra soát được — khớp DAOPaymentAudit::isAuditableType.
export function isVoucherAuditable(voucher: VoucherLog) {
  // 'recall' = phiếu đã hoàn tiền: tra soát sẽ cộng lần hai → không cho.
  return (
    voucher.amount > 0 &&
    voucher.voucherNo !== 'recall' &&
    (voucher.paymentType === PAYMENT_TYPES.TIME_FEE ||
      voucher.paymentType === PAYMENT_TYPES.MEMBER_RECHARGE_ONLINE ||
      voucher.paymentType === PAYMENT_TYPES.MEMBER_RECHARGE_QR)
  )
}

export function isVoucherRefundable(voucher: VoucherLog) {
  if (voucher.amount <= 0 || voucher.voucherNo === 'recall') return false
  return (
    voucher.paymentType === PAYMENT_TYPES.TIME_FEE ||
    voucher.paymentType === PAYMENT_TYPES.MEMBER_RECHARGE_ONLINE ||
    voucher.paymentType === PAYMENT_TYPES.MEMBER_RECHARGE_QR ||
    (voucher.paymentType === PAYMENT_TYPES.SERVICE_QR &&
      voucher.servicePaid === SERVICE_PAID_CANCELED)
  )
}
