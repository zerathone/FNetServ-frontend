// Xuất PDF cho ReportPage:
// - Trong DisplayShell (Phương án B): gọi `window.fnetShell.exportPdf(...)` -> shell mở GetSaveFileNameW + PrintToPdf.
// - Trên trình duyệt thường (hoặc vỏ cũ chưa có exportPdf): fallback `window.print()` dùng chung CSS `@media print`.

import { getFnetShell } from '../../shell/fnetShell'
import type { ReportExportDoc } from './reportExportModel'

export type ExportPdfOutcome = {
  ok: boolean
  cancelled?: boolean
  path?: string
  error?: string
  via: 'shell' | 'browser'
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve())
  })
}

function applyTempPageRule(landscape: boolean): () => void {
  const style = document.createElement('style')
  style.setAttribute('data-report-print-page', '1')
  style.textContent = `@media print { @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; } }`
  document.head.appendChild(style)
  return () => style.remove()
}

export async function exportReportPdf(doc: ReportExportDoc): Promise<ExportPdfOutcome> {
  if (doc.tables.length === 0) {
    return { ok: false, error: 'Báo cáo này chưa có bảng số liệu để xuất PDF.', via: 'browser' }
  }

  const cleanupPageRule = applyTempPageRule(doc.landscape)
  try {
    // Chờ 2 frame để tiêu đề in + @page + bảng đủ dòng (caller đã flushSync) layout xong trước khi chụp PrintToPdf / window.print().
    await nextAnimationFrame()
    await nextAnimationFrame()
    const shell = getFnetShell()
    if (shell?.exportPdf) {
      const result = await shell.exportPdf({
        filename: `${doc.fileBaseName}.pdf`,
        landscape: doc.landscape,
      })
      return { ...result, via: 'shell' }
    }

    window.print()
    return { ok: true, via: 'browser' }
  } finally {
    cleanupPageRule()
  }
}
