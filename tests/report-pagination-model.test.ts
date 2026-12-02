import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampReportPage,
  computeReportPageCount,
  DEFAULT_REPORT_PAGE_SIZE,
  REPORT_PAGE_SIZE_OPTIONS,
  sliceReportRows,
} from '../src/features/reports/reportPaginationModel.ts'

test('mặc định phân trang báo cáo là 50 dòng/trang', () => {
  assert.equal(DEFAULT_REPORT_PAGE_SIZE, 50)
  assert.equal(REPORT_PAGE_SIZE_OPTIONS[0], 50)
})

test('computeReportPageCount & clampReportPage: tính số trang và kẹp chỉ số hợp lệ', () => {
  assert.equal(computeReportPageCount(0, 50), 1)
  assert.equal(computeReportPageCount(50, 50), 1)
  assert.equal(computeReportPageCount(51, 50), 2)
  assert.equal(computeReportPageCount(125, 50), 3)
  assert.equal(computeReportPageCount(125, 0), 1)

  assert.equal(clampReportPage(-2, 125, 50), 0)
  assert.equal(clampReportPage(1, 125, 50), 1)
  assert.equal(clampReportPage(99, 125, 50), 2)
  assert.equal(clampReportPage(5, 0, 50), 0)
})

test('sliceReportRows: cắt đúng 50 dòng mặc định, trang cuối và chế độ Tất cả (0)', () => {
  const rows = Array.from({ length: 123 }, (_, i) => i + 1)

  const page0 = sliceReportRows(rows, 0, DEFAULT_REPORT_PAGE_SIZE)
  assert.equal(page0.length, 50)
  assert.equal(page0[0], 1)
  assert.equal(page0[49], 50)

  const page1 = sliceReportRows(rows, 1, DEFAULT_REPORT_PAGE_SIZE)
  assert.equal(page1.length, 50)
  assert.equal(page1[0], 51)
  assert.equal(page1[49], 100)

  const page2 = sliceReportRows(rows, 2, DEFAULT_REPORT_PAGE_SIZE)
  assert.equal(page2.length, 23)
  assert.equal(page2[0], 101)
  assert.equal(page2[22], 123)

  // Vượt quá trang cuối -> kẹp về trang 2
  assert.deepEqual(sliceReportRows(rows, 10, DEFAULT_REPORT_PAGE_SIZE), page2)

  // pageSize = 0 ("Tất cả") -> giữ nguyên toàn bộ 123 dòng
  assert.equal(sliceReportRows(rows, 0, 0).length, 123)
})
