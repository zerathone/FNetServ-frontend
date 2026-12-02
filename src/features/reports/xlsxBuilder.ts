// Tạo file Excel (.xlsx) chuẩn OpenXML (OOXML) + đóng gói ZIP thuần TypeScript — 0 thư viện ngoài.
// Hỗ trợ nhiều sheet, header in đậm/viền bảng, kiểu số (`t="n"`, `#,##0.##` để SUM được) và inlineStr UTF-8.

import { getFnetShell } from '../../shell/fnetShell.ts'
import {
  formatExportCellDisplay,
  type ExportCell,
  type ExportSummaryItem,
  type ExportTable,
  type ReportExportDoc,
} from './reportExportModel.ts'

const encoder = new TextEncoder()

// ─── CRC-32 (IEEE 802.3) ─────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// ─── XML & Sheet helpers ─────────────────────────────────────────────────────
// Loại ký tự điều khiển không hợp lệ trong XML 1.0 (trừ \t, \n, \r).
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g

export function escapeXml(raw: string): string {
  return raw
    .replace(INVALID_XML_CHARS, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** Chuyển chỉ số cột 0-based sang tên cột Excel (`0 -> A`, `26 -> AA`). */
export function colIndexToLetter(index: number): string {
  let n = index + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

function cellRef(colIdx: number, rowNum1Based: number): string {
  return `${colIndexToLetter(colIdx)}${rowNum1Based}`
}

function xmlStringCell(ref: string, styleIdx: number, text: string): string {
  const escaped = escapeXml(text)
  const preserve = /^\s|\s$/.test(escaped) ? ' xml:space="preserve"' : ''
  return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t${preserve}>${escaped}</t></is></c>`
}

function xmlDataCell(ref: string, value: ExportCell, isNumericCol: boolean): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}" s="6" t="n"><v>${value}</v></c>`
  }
  if (isNumericCol) {
    const trimmed = String(value).trim()
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed)
      if (Number.isFinite(n)) return `<c r="${ref}" s="6" t="n"><v>${n}</v></c>`
    }
  }
  return xmlStringCell(ref, 5, String(value ?? ''))
}

/** Chuẩn hoá tên sheet theo chuẩn Excel: tối đa 31 ký tự, bỏ `\ / ? * [ ] :`, tránh trùng lặp. */
export function sanitizeSheetNames(rawNames: string[]): string[] {
  const used = new Set<string>()
  return rawNames.map((raw, idx) => {
    const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim() || `Sheet${idx + 1}`
    let candidate = cleaned.slice(0, 31).trim() || `Sheet${idx + 1}`
    let suffixNum = 2
    while (used.has(candidate.toLocaleLowerCase())) {
      const suffix = ` (${suffixNum++})`
      candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length)).trim()}${suffix}`
    }
    used.add(candidate.toLocaleLowerCase())
    return candidate
  })
}

function computeColWidths(table: ExportTable, summaryItems?: ExportSummaryItem[]): number[] {
  const numericSet = new Set(table.numericCols)
  const widths = table.headers.map((h) => Math.max(8, h.length + 3))
  for (const row of table.rows) {
    for (let c = 0; c < table.headers.length; c++) {
      const display = formatExportCellDisplay(row[c] ?? '', numericSet.has(c))
      const w = display.length + 3
      if (w > widths[c]) widths[c] = w
    }
  }
  if (summaryItems && summaryItems.length > 0 && widths.length >= 2) {
    const labelCol = Math.max(1, widths.length - 2)
    const valueCol = Math.max(2, widths.length - 1)
    for (const item of summaryItems) {
      const lw = item.label.length + 4
      if (labelCol < widths.length && lw > widths[labelCol]) widths[labelCol] = lw
      const vw = formatExportCellDisplay(item.value, true).length + 4
      if (valueCol < widths.length && vw > widths[valueCol]) widths[valueCol] = vw
    }
  }
  return widths.map((w) => Math.min(48, Math.max(10, w)))
}

function summaryLabelStyle(item: ExportSummaryItem): number {
  if (item.dividerBefore) return 9
  return item.bold ? 8 : 7
}

function summaryValueStyle(item: ExportSummaryItem): number {
  if (item.tone === 'info') {
    return item.dividerBefore ? 14 : 13
  }
  if (item.dividerBefore) return 12
  return item.bold ? 11 : 10
}

function buildWorksheetXml(doc: ReportExportDoc, table: ExportTable): string {
  const numericSet = new Set(table.numericCols)
  const summaryItems = doc.summaryItems && doc.summaryItems.length > 0 ? doc.summaryItems : undefined
  const widths = computeColWidths(table, summaryItems)

  const colsXml = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')

  const titleText = table.title ? `${doc.title} — ${table.title}` : doc.title
  const filterParts = [`Khoảng thời gian: ${doc.dateRangeLabel}`]
  for (const item of doc.filterSummary) {
    filterParts.push(`${item.label}: ${item.value}`)
  }
  const exportMeta = doc.exportedBy
    ? `Xuất lúc: ${doc.exportedAtLabel}  |  Người xuất: ${doc.exportedBy}`
    : `Xuất lúc: ${doc.exportedAtLabel}`

  const leftHeaderCells: Record<number, string> = {
    1: xmlStringCell('A1', 1, titleText),
    2: xmlStringCell('A2', 2, filterParts.join('  |  ')),
    3: xmlStringCell('A3', 2, exportMeta),
  }

  const labelCol = Math.max(1, table.headers.length - 2)
  const valueCol = Math.max(2, table.headers.length - 1)
  const topBlockEnd = summaryItems ? Math.max(3, summaryItems.length) : 3
  const rowsXml: string[] = []

  for (let r = 1; r <= topBlockEnd; r++) {
    const leftCell = leftHeaderCells[r] ?? ''
    const summaryItem = summaryItems?.[r - 1]
    const rightCells = summaryItem
      ? xmlStringCell(cellRef(labelCol, r), summaryLabelStyle(summaryItem), `${summaryItem.label}:`) +
        `<c r="${cellRef(valueCol, r)}" s="${summaryValueStyle(summaryItem)}" t="n"><v>${summaryItem.value}</v></c>`
      : ''
    const rowAttrs = r === 1 ? ' ht="24" customHeight="1"' : ''
    if (leftCell || rightCells) {
      rowsXml.push(`<row r="${r}"${rowAttrs}>${leftCell}${rightCells}</row>`)
    }
  }

  // Để trống 1 hàng giữa phần đầu (+ thống kê góc phải) và bảng dữ liệu.
  const headerRowNum = topBlockEnd + 2
  const headerCells = table.headers
    .map((h, colIdx) => xmlStringCell(cellRef(colIdx, headerRowNum), numericSet.has(colIdx) ? 4 : 3, h))
    .join('')
  rowsXml.push(`<row r="${headerRowNum}" ht="22" customHeight="1">${headerCells}</row>`)

  if (table.rows.length === 0) {
    const emptyRowNum = headerRowNum + 1
    rowsXml.push(`<row r="${emptyRowNum}">${xmlStringCell(`A${emptyRowNum}`, 2, 'Chưa có dữ liệu')}</row>`)
  } else {
    table.rows.forEach((row, idx) => {
      const rNum = headerRowNum + 1 + idx
      const cells = table.headers
        .map((_, colIdx) => xmlDataCell(cellRef(colIdx, rNum), row[colIdx] ?? '', numericSet.has(colIdx)))
        .join('')
      rowsXml.push(`<row r="${rNum}">${cells}</row>`)
    })
  }

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    '</worksheet>'
  )
}

function buildStylesXml(): string {
  // Style index `s`:
  // 0: mặc định | 1: tiêu đề | 2: metadata | 3: header chữ | 4: header số | 5: ô chữ | 6: ô số (#,##0.##)
  // 7: nhãn tổng hợp thường | 8: nhãn tổng hợp đậm | 9: nhãn tổng hợp đậm + gạch trên
  // 10: số tổng hợp đỏ thường | 11: số tổng hợp đỏ đậm | 12: số tổng hợp đỏ đậm + gạch trên
  // 13: số tổng hợp xanh dương đậm | 14: số tổng hợp xanh dương đậm + gạch trên
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts>' +
    '<fonts count="7">' +
    '<font><sz val="11"/><name val="Segoe UI"/></font>' +
    '<font><b/><sz val="14"/><name val="Segoe UI"/></font>' +
    '<font><b/><sz val="11"/><name val="Segoe UI"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF475569"/><name val="Segoe UI"/></font>' +
    '<font><sz val="11"/><color rgb="FFC00000"/><name val="Segoe UI"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Segoe UI"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF0000CC"/><name val="Segoe UI"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="3">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border>' +
    '<left style="thin"><color rgb="FFCBD5E1"/></left>' +
    '<right style="thin"><color rgb="FFCBD5E1"/></right>' +
    '<top style="thin"><color rgb="FFCBD5E1"/></top>' +
    '<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>' +
    '<diagonal/>' +
    '</border>' +
    '<border><left/><right/><top style="thin"><color rgb="FF475569"/></top><bottom/><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="15">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="5" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="6" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="6" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  )
}

function buildContentTypesXml(sheetCount: number): string {
  const overrides = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    overrides +
    '</Types>'
  )
}

function buildRootRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'
  )
}

function buildWorkbookXml(sheetNames: string[]): string {
  const sheets = sheetNames
    .map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${sheets}</sheets>` +
    '</workbook>'
  )
}

function buildWorkbookRelsXml(sheetCount: number): string {
  const sheetRels = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheetRels +
    `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>'
  )
}

// ─── ZIP packer (DEFLATE khi có CompressionStream, fallback STORE) ────────────
type ZipEntryInput = { name: string; data: Uint8Array }

async function tryDeflateRaw(data: Uint8Array): Promise<{ method: 0 | 8; payload: Uint8Array }> {
  if (typeof CompressionStream === 'undefined' || data.length < 64) {
    return { method: 0, payload: data }
  }
  try {
    const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
    return compressed.length < data.length ? { method: 8, payload: compressed } : { method: 0, payload: data }
  } catch {
    return { method: 0, payload: data }
  }
}

export async function packZip(entries: ZipEntryInput[]): Promise<Uint8Array> {
  const prepared = await Promise.all(
    entries.map(async (entry) => {
      const nameBytes = encoder.encode(entry.name)
      const crc = crc32(entry.data)
      const { method, payload } = await tryDeflateRaw(entry.data)
      return { nameBytes, crc, uncompressedSize: entry.data.length, method, payload }
    }),
  )

  let localTotal = 0
  let centralTotal = 0
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.payload.length
    centralTotal += 46 + item.nameBytes.length
  }

  const out = new Uint8Array(localTotal + centralTotal + 22)
  const view = new DataView(out.buffer)
  let offset = 0
  const localOffsets: number[] = []

  // Local file headers + payloads
  for (const item of prepared) {
    localOffsets.push(offset)
    view.setUint32(offset, 0x04034b50, true) // PK\x03\x04
    view.setUint16(offset + 4, 20, true) // version needed 2.0
    view.setUint16(offset + 6, 0x0800, true) // UTF-8 filename flag
    view.setUint16(offset + 8, item.method, true)
    view.setUint16(offset + 10, 0, true) // mod time
    view.setUint16(offset + 12, 0x5421, true) // mod date
    view.setUint32(offset + 14, item.crc, true)
    view.setUint32(offset + 18, item.payload.length, true)
    view.setUint32(offset + 22, item.uncompressedSize, true)
    view.setUint16(offset + 26, item.nameBytes.length, true)
    view.setUint16(offset + 28, 0, true)
    out.set(item.nameBytes, offset + 30)
    out.set(item.payload, offset + 30 + item.nameBytes.length)
    offset += 30 + item.nameBytes.length + item.payload.length
  }

  const centralStart = offset
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i]
    view.setUint32(offset, 0x02014b50, true) // PK\x01\x02
    view.setUint16(offset + 4, 20, true) // version made by
    view.setUint16(offset + 6, 20, true) // version needed
    view.setUint16(offset + 8, 0x0800, true) // UTF-8 flag
    view.setUint16(offset + 10, item.method, true)
    view.setUint16(offset + 12, 0, true)
    view.setUint16(offset + 14, 0x5421, true)
    view.setUint32(offset + 16, item.crc, true)
    view.setUint32(offset + 20, item.payload.length, true)
    view.setUint32(offset + 24, item.uncompressedSize, true)
    view.setUint16(offset + 28, item.nameBytes.length, true)
    view.setUint16(offset + 30, 0, true)
    view.setUint16(offset + 32, 0, true)
    view.setUint16(offset + 34, 0, true)
    view.setUint16(offset + 36, 0, true)
    view.setUint32(offset + 38, 0, true)
    view.setUint32(offset + 42, localOffsets[i], true)
    out.set(item.nameBytes, offset + 46)
    offset += 46 + item.nameBytes.length
  }

  // End of central directory record
  view.setUint32(offset, 0x06054b50, true) // PK\x05\x06
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralTotal, true)
  view.setUint32(offset + 16, centralStart, true)
  view.setUint16(offset + 20, 0, true)

  return out
}

export async function buildXlsxBytes(doc: ReportExportDoc): Promise<Uint8Array> {
  if (doc.tables.length === 0) {
    throw new Error('Báo cáo này chưa có bảng số liệu để xuất Excel.')
  }
  const sheetNames = sanitizeSheetNames(doc.tables.map((t, i) => t.title || (doc.tables.length === 1 ? 'Báo cáo' : `Bảng ${i + 1}`)))

  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: encoder.encode(buildContentTypesXml(doc.tables.length)) },
    { name: '_rels/.rels', data: encoder.encode(buildRootRelsXml()) },
    { name: 'xl/workbook.xml', data: encoder.encode(buildWorkbookXml(sheetNames)) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(buildWorkbookRelsXml(doc.tables.length)) },
    { name: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) },
    ...doc.tables.map((table, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: encoder.encode(buildWorksheetXml(doc, table)),
    })),
  ]

  return packZip(entries)
}

export type ExportXlsxOutcome = {
  ok: boolean
  cancelled?: boolean
  path?: string
  error?: string
  via: 'shell' | 'browser'
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export async function downloadReportXlsx(doc: ReportExportDoc): Promise<ExportXlsxOutcome> {
  const bytes = await buildXlsxBytes(doc)
  const filename = `${doc.fileBaseName}.xlsx`
  const shell = getFnetShell()
  if (shell?.exportFile) {
    const res = await shell.exportFile({ filename, base64: uint8ToBase64(bytes) })
    return { ...res, via: 'shell' }
  }

  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    return { ok: true, via: 'browser' }
  } finally {
    // Trì hoãn revoke nhẹ để trình duyệt kịp đọc stream blob khi bắt đầu tải.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
