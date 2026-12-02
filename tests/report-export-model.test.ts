import assert from 'node:assert/strict'
import test from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { buildReportExportDoc, splitExportPathParts } from '../src/features/reports/reportExportModel.ts'
import { computeDailyCashSummary } from '../src/features/reports/revenueStatsModel.ts'
import { buildXlsxBytes, colIndexToLetter, crc32, sanitizeSheetNames, uint8ToBase64 } from '../src/features/reports/xlsxBuilder.ts'

function parseZipEntries(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const decoder = new TextDecoder()
  const entries = new Map<string, Uint8Array>()
  let offset = 0

  while (offset + 4 <= zip.length) {
    const sig = view.getUint32(offset, true)
    if (sig !== 0x04034b50) break
    const method = view.getUint16(offset + 8, true)
    const expectedCrc = view.getUint32(offset + 14, true)
    const compSize = view.getUint32(offset + 18, true)
    const uncompSize = view.getUint32(offset + 22, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const name = decoder.decode(zip.subarray(offset + 30, offset + 30 + nameLen))
    const dataStart = offset + 30 + nameLen + extraLen
    const payload = zip.subarray(dataStart, dataStart + compSize)
    const raw = method === 8 ? new Uint8Array(inflateRawSync(payload)) : payload
    assert.equal(raw.length, uncompSize, `kích thước giải nén sai cho ${name}`)
    assert.equal(crc32(raw), expectedCrc, `CRC32 sai cho ${name}`)
    entries.set(name, raw)
    offset = dataStart + compSize
  }

  return entries
}

test('type 41 hằng ngày: bỏ cột ẩn idx 7, giữ số tiền là number và bật landscape', () => {
  const doc = buildReportExportDoc({
    def: { id: 'income-summary', slug: 'income-summary', title: 'Doanh thu tổng hợp' },
    type: 41,
    timeDisplay: 0,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [
      { label: 'Nhân viên', value: 'Tất cả' },
      { label: 'Hiển thị', value: 'Hằng ngày' },
    ],
    exportedBy: 'admin',
    exportedAt: new Date(2026, 11, 1, 9, 30),
    data: [['khach01', '01/12/2026', '08:15:00', 'Combo', '150000', 'Tiền mặt', 'nv1', '3', 'VCH-01']],
  })

  assert.equal(doc.fileBaseName, 'income-summary_2026-12-01_2026-12-01')
  assert.equal(doc.dateRangeLabel, '01/12/2026')
  assert.equal(doc.landscape, true)
  assert.equal(doc.tables.length, 1)
  assert.deepEqual(doc.tables[0].headers, [
    'Tên đăng nhập',
    'Ngày',
    'Thời điểm',
    'Nguồn thu',
    'Số tiền',
    'Phương thức',
    'Nhân viên',
    'Giao dịch',
  ])
  assert.deepEqual(doc.tables[0].numericCols, [4])
  assert.deepEqual(doc.tables[0].rows, [
    ['khach01', '01/12/2026', '08:15:00', 'Combo', 150000, 'Tiền mặt', 'nv1', 'VCH-01'],
  ])
})

test('type 41 tuần (pivot): tự tính cột Tổng theo dòng', () => {
  const doc = buildReportExportDoc({
    def: { id: 'income-summary', slug: 'income-summary', title: 'Doanh thu tổng hợp' },
    type: 41,
    timeDisplay: 1,
    fromDate: '2026-11-24',
    toDate: '2026-11-30',
    filterSummary: [{ label: 'Hiển thị', value: 'Hằng tuần' }],
    data: [['Combo', '10000', '20000', '0', '0', '0', '0', '5000.5']],
  })

  assert.equal(doc.tables[0].headers.at(-1), 'Tổng')
  assert.equal(doc.tables[0].rows[0].at(-1), 35000.5)
  assert.deepEqual(doc.tables[0].numericCols, [1, 2, 3, 4, 5, 6, 7, 8])
})

test('type 3 (ROW_LABELED_REPORTS): ghép đủ 6 nhãn dòng cố định', () => {
  const doc = buildReportExportDoc({
    def: { id: 'revenue-stats', slug: 'revenue-stats', title: 'Thống kê doanh thu' },
    type: 3,
    fromDate: '2026-12-01',
    toDate: '2026-12-07',
    filterSummary: [],
    data: [['1000', '2000', '0', '0', '0', '0', '3000']],
  })

  assert.equal(doc.tables[0].rows.length, 6)
  assert.equal(doc.tables[0].rows[0][0], 'Phí thời gian')
  assert.equal(doc.tables[0].rows[0][1], 1000)
  assert.equal(doc.tables[0].rows[5][0], 'Doanh thu')
  assert.equal(doc.summaryItems, undefined)
})

test('type 1 & 2 (revenue-stats hằng ngày): bỏ cột Giao dịch (idx 8) và tính khối thống kê góc trên phải', async () => {
  const sampleRows = [
    ['khach01', '01-Dec-2026', '08:15:00', 60, 0, 41500, 41066, 'ADMIN', 998877],
    ['khach02', '01-Dec-2026', '09:00:00', 0, 12000, 0, 0, 'ADMIN', 998878],
  ]
  assert.deepEqual(computeDailyCashSummary(sampleRows), {
    timeFee: 41500,
    serviceFee: 12000,
    actualRevenue: 53500,
    machineMoney: 41066,
  })

  for (const type of [1, 2]) {
    const doc = buildReportExportDoc({
      def: { id: 'revenue-stats', slug: 'revenue-stats', title: 'Thống kê doanh thu' },
      type,
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
      filterSummary: [],
      data: sampleRows,
    })

    assert.deepEqual(doc.tables[0].headers, [
      'Tên đăng nhập',
      'Ngày',
      'Thời điểm',
      'Thời gian mua',
      'Phí giao dịch',
      'Phí thời gian',
      'Tiền máy trạm',
      'Nhân viên',
    ])
    assert.deepEqual(doc.tables[0].numericCols, [3, 4, 5, 6])
    assert.deepEqual(doc.tables[0].rows, [
      ['khach01', '01-Dec-2026', '08:15:00', 60, 0, 41500, 41066, 'ADMIN'],
      ['khach02', '01-Dec-2026', '09:00:00', 0, 12000, 0, 0, 'ADMIN'],
    ])
    assert.deepEqual(doc.summaryItems, [
      { label: 'Phí thời gian', value: 41500, tone: 'danger' },
      { label: 'Phí dịch vụ', value: 12000, tone: 'danger' },
      { label: 'Số tiền thực thu', value: 53500, tone: 'danger', bold: true, dividerBefore: true },
      { label: 'Số tiền máy tính', value: 41066, tone: 'info', bold: true },
    ])
  }

  const dailyDoc = buildReportExportDoc({
    def: { id: 'revenue-stats', slug: 'revenue-stats', title: 'Thống kê doanh thu' },
    type: 2,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [{ label: 'Hiển thị', value: 'Hằng ngày' }],
    data: sampleRows,
  })
  const entries = parseZipEntries(await buildXlsxBytes(dailyDoc))
  const sheetXml = new TextDecoder().decode(entries.get('xl/worksheets/sheet1.xml'))
  const stylesXml = new TextDecoder().decode(entries.get('xl/styles.xml'))

  assert.doesNotMatch(sheetXml, /<c r="[GH][123]"/)
  assert.match(sheetXml, /<row r="1" ht="24" customHeight="1"><c r="A1" s="1"/)
  assert.match(sheetXml, /<row r="2"><c r="A2" s="2"/)
  assert.match(sheetXml, /<row r="3"><c r="A3" s="2"/)
  assert.match(sheetXml, /<c r="G5" s="7" t="inlineStr"><is><t>Phí thời gian:<\/t><\/is><\/c><c r="H5" s="10" t="n"><v>41500<\/v><\/c>/)
  assert.match(sheetXml, /<c r="G6" s="7" t="inlineStr"><is><t>Phí dịch vụ:<\/t><\/is><\/c><c r="H6" s="10" t="n"><v>12000<\/v><\/c>/)
  assert.match(sheetXml, /<c r="G7" s="9" t="inlineStr"><is><t>Số tiền thực thu:<\/t><\/is><\/c><c r="H7" s="12" t="n"><v>53500<\/v><\/c>/)
  assert.match(sheetXml, /<c r="G8" s="8" t="inlineStr"><is><t>Số tiền máy tính:<\/t><\/is><\/c><c r="H8" s="13" t="n"><v>41066<\/v><\/c>/)
  assert.match(sheetXml, /<row r="10" ht="22" customHeight="1"><c r="A10"/)
  assert.match(stylesXml, /FFC00000/)
  assert.match(stylesXml, /FF0000CC/)
  assert.match(stylesXml, /FF475569/)
})

test('type 7 & 8 (service-revenue Theo ca): có cột Giao dịch ở cuối, không format dấu nghìn', () => {
  const doc7 = buildReportExportDoc({
    def: { id: 'service-revenue', slug: 'service-revenue', title: 'Doanh thu dịch vụ' },
    type: 7,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    data: [['Sting dâu', '01-Dec-2026', '10:00:00', 2, 30000, 1025]],
  })
  assert.deepEqual(doc7.tables[0].headers, [
    'Tên dịch vụ',
    'Ngày thanh toán',
    'Thời điểm',
    'Số lượng',
    'Số tiền',
    'Giao dịch',
  ])
  assert.deepEqual(doc7.tables[0].numericCols, [3, 4])
  assert.deepEqual(doc7.tables[0].rows, [['Sting dâu', '01-Dec-2026', '10:00:00', 2, 30000, '1025']])

  const doc8 = buildReportExportDoc({
    def: { id: 'service-revenue', slug: 'service-revenue', title: 'Doanh thu dịch vụ' },
    type: 8,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    data: [['Sting dâu', '01-Dec-2026', '10:00:00', 2, 30000, 'nv1', '1025']],
  })
  assert.deepEqual(doc8.tables[0].headers, [
    'Tên dịch vụ',
    'Ngày thanh toán',
    'Thời điểm',
    'Số lượng',
    'Số tiền',
    'Nhân viên',
    'Giao dịch',
  ])
  assert.deepEqual(doc8.tables[0].numericCols, [3, 4])
  assert.deepEqual(doc8.tables[0].rows, [['Sting dâu', '01-Dec-2026', '10:00:00', 2, 30000, 'nv1', '1025']])
})

test('type 15 (công nợ): giữ nguyên số 0 đầu của điện thoại, số tiền là number', () => {
  const doc = buildReportExportDoc({
    def: { id: 'member-debt', slug: 'member-debt', title: 'Công nợ hội viên' },
    type: 15,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    data: [['user_a', 'An', 'Nguyễn', '0901234567', '50000', '25000', '75000']],
  })

  assert.equal(doc.tables[0].rows[0][3], '0901234567')
  assert.equal(typeof doc.tables[0].rows[0][3], 'string')
  assert.equal(doc.tables[0].rows[0][4], 50000)
  assert.equal(doc.tables[0].rows[0][6], 75000)
})

test('dashboard: customers-detail xuất 3 bảng, card-only trả về mảng bảng rỗng', () => {
  const detailDoc = buildReportExportDoc({
    def: { id: 'dashboard-customers-detail', slug: 'customers-detail', title: 'DASHBOARD Khách hàng chi tiết', dashboard: true },
    type: 37,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    data: {
      '1': [{ name: 'VIP', session: 12, time: 135, recharge: 8, new: 2 }],
      '2': [],
      '0': [],
    },
  })
  assert.equal(detailDoc.tables.length, 3)
  assert.equal(detailDoc.tables[0].title, 'Hội viên')
  assert.deepEqual(detailDoc.tables[0].rows[0], ['VIP', 12, '2g 15p', 8, 2])

  const cardOnlyDoc = buildReportExportDoc({
    def: { id: 'dashboard-income', slug: 'income', title: 'DASHBOARD Doanh thu', dashboard: true },
    type: 34,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    data: { total: 100000 },
  })
  assert.equal(cardOnlyDoc.tables.length, 0)
})

test('xlsxBuilder: tên cột, tên sheet và file .xlsx hợp lệ chuẩn ZIP/OOXML', async () => {
  assert.equal(colIndexToLetter(0), 'A')
  assert.equal(colIndexToLetter(25), 'Z')
  assert.equal(colIndexToLetter(26), 'AA')

  const names = sanitizeSheetNames(['A:B/C?D*E[F]G', 'Chi tiết dài quá 31 ký tự cho Excel kiểm tra', 'Chi tiết dài quá 31 ký tự cho Excel kiểm tra'])
  assert.equal(names[0], 'A B C D E F G')
  assert.ok(names[1].length <= 31)
  assert.ok(names[2].length <= 31)
  assert.notEqual(names[1], names[2])

  const doc = buildReportExportDoc({
    def: { id: 'member-debt', slug: 'member-debt', title: 'Công nợ & <test>' },
    type: 15,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    filterSummary: [],
    exportedBy: 'Thu Ngân',
    exportedAt: new Date(2026, 11, 1, 9, 0),
    data: [['khach<1>', 'An & Bình', 'Lê', '0987654321', '120000', '0', '120000']],
  })

  const bytes = await buildXlsxBytes(doc)
  const entries = parseZipEntries(bytes)

  for (const required of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
  ]) {
    assert.ok(entries.has(required), `Thiếu entry ${required}`)
  }

  const sheetXml = new TextDecoder().decode(entries.get('xl/worksheets/sheet1.xml'))
  assert.match(sheetXml, /Công nợ &amp; &lt;test&gt;/)
  assert.match(sheetXml, /<t>0987654321<\/t>/)
  assert.match(sheetXml, /t="n"><v>120000<\/v>/)

  const large = new Uint8Array(70_000)
  for (let i = 0; i < large.length; i++) large[i] = i & 0xff
  const roundTrip = Buffer.from(uint8ToBase64(large), 'base64')
  assert.equal(roundTrip.length, large.length)
  assert.deepEqual(new Uint8Array(roundTrip), large)
})

test('buildReportExportDoc: khi truyền fromTime/toTime thì dateRangeLabel hiển thị đủ ngày giờ:phút', () => {
  const doc = buildReportExportDoc({
    def: { id: 'income-summary', slug: 'income-summary', title: 'Doanh thu tổng hợp' },
    type: 41,
    timeDisplay: 0,
    fromDate: '2026-12-01',
    toDate: '2026-12-01',
    fromTime: '08:15',
    toTime: '17:45',
    filterSummary: [],
    data: [],
  })

  assert.equal(doc.fileBaseName, 'income-summary_2026-12-01_2026-12-01')
  assert.equal(doc.dateRangeLabel, '01/12/2026 08:15 - 01/12/2026 17:45')
})

test('splitExportPathParts: tách đúng tên tệp và thư mục cha cho đường dẫn Windows/POSIX', () => {
  assert.deepEqual(splitExportPathParts('D:\\Reports\\revenue-stats_2026-12-02.pdf'), {
    fileName: 'revenue-stats_2026-12-02.pdf',
    dirName: 'D:\\Reports',
  })
  assert.deepEqual(splitExportPathParts('/tmp/out/bao-cao.xlsx'), {
    fileName: 'bao-cao.xlsx',
    dirName: '/tmp/out',
  })
  assert.deepEqual(splitExportPathParts('bao-cao.pdf'), {
    fileName: 'bao-cao.pdf',
    dirName: '',
  })
})
