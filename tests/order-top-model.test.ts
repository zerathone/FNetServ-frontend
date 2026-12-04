import assert from 'node:assert/strict'
import test from 'node:test'
import type { PendingOrder } from '../src/api/orders.ts'
import { completedLinesInWindow, topServicesByQuantity } from '../src/features/orders/orderTopModel.ts'

function line(partial: Partial<PendingOrder>): PendingOrder {
  return {
    serviceDetailId: 1,
    userId: 3,
    userName: 'an',
    serviceName: 'Cafe',
    quantity: 1,
    price: 1000,
    amount: 1000,
    servicePaid: 1,
    ...partial,
  }
}

test('gom theo món, xếp số lượng giảm dần, bằng nhau thì theo tiền', () => {
  const top = topServicesByQuantity([
    line({ serviceId: 1, serviceName: 'Cafe', quantity: 2, amount: 2000 }),
    line({ serviceId: 2, serviceName: 'Mì', quantity: 5, amount: 5000 }),
    line({ serviceId: 1, serviceName: 'Cafe', quantity: 4, amount: 4000 }),
    line({ serviceId: 3, serviceName: 'Nước', quantity: 6, amount: 9000 }),
  ])
  assert.deepEqual(
    top.map((t) => [t.name, t.quantity]),
    [
      ['Nước', 6], // cùng 6 với Cafe nhưng nhiều tiền hơn (9000 > 6000)
      ['Cafe', 6],
      ['Mì', 5],
    ],
  )
})

test('số lượng bằng nhau: tiền nhiều hơn đứng trước', () => {
  const top = topServicesByQuantity([
    line({ serviceId: 1, serviceName: 'A', quantity: 3, amount: 3000 }),
    line({ serviceId: 2, serviceName: 'B', quantity: 3, amount: 9000 }),
  ])
  assert.deepEqual(top.map((t) => t.name), ['B', 'A'])
})

test('server cũ thiếu serviceId: gom theo tên không phân biệt hoa thường; cắt theo limit; bỏ dòng thiếu tên', () => {
  const top = topServicesByQuantity(
    [
      line({ serviceName: 'Cafe', quantity: 1 }),
      line({ serviceName: 'cafe', quantity: 2 }),
      line({ serviceName: '  ', quantity: 9 }),
      line({ serviceName: 'Mì', quantity: 1 }),
    ],
    1,
  )
  assert.equal(top.length, 1)
  assert.equal(top[0].quantity, 3)
})

test('chỉ món đạt số lượng tối thiểu (mặc định 2) mới vào danh sách; không món nào đạt ⇒ rỗng', () => {
  const lines = [
    line({ serviceId: 1, serviceName: 'A', quantity: 1 }),
    line({ serviceId: 2, serviceName: 'B', quantity: 1 }),
    line({ serviceId: 2, serviceName: 'B', quantity: 1 }), // cộng dồn 2 dòng ⇒ B = 2 đạt ngưỡng
    line({ serviceId: 3, serviceName: 'C', quantity: 1 }),
  ]
  assert.deepEqual(topServicesByQuantity(lines).map((t) => t.name), ['B'])
  assert.deepEqual(topServicesByQuantity(lines.slice(0, 1)), [])
  assert.equal(topServicesByQuantity(lines, 5, 1).length, 3)
})

test('đơn đã thu: lọc theo mốc mở ca và bỏ cấn trừ khi ô doanh thu không tính', () => {
  const lines = [
    line({ serviceName: 'Cũ', paidDate: '2026-12-03', paidTime: '23:00:00', paymentMethod: 'cash' }),
    line({ serviceName: 'Mới', paidDate: '2026-12-04', paidTime: '11:00:00', paymentMethod: 'cash' }),
    line({ serviceName: 'Trừ', paidDate: '2026-12-04', paidTime: '11:30:00', paymentMethod: 'deduct' }),
    line({ serviceName: 'ThiếuGiờ', paymentMethod: 'cash' }),
  ]
  const inShift = completedLinesInWindow(lines, { shiftStart: '2026-12-04 10:44:00', deductInRevenue: false })
  assert.deepEqual(inShift.map((l) => l.serviceName), ['Mới', 'ThiếuGiờ'])
  const withDeduct = completedLinesInWindow(lines, { shiftStart: '2026-12-04 10:44:00', deductInRevenue: true })
  assert.deepEqual(withDeduct.map((l) => l.serviceName), ['Mới', 'Trừ', 'ThiếuGiờ'])
  // Không có ca ⇒ giữ cả 24 giờ.
  assert.equal(completedLinesInWindow(lines, { deductInRevenue: true }).length, 4)
  // shiftStart hỏng ⇒ không loại gì.
  assert.equal(completedLinesInWindow(lines, { shiftStart: 'abc', deductInRevenue: true }).length, 4)
})
