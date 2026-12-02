import { useEffect, useState } from 'react'
import { ArrowSquareOut, FilePdf, FileXls, FolderOpen, X } from '@phosphor-icons/react'
import { splitExportPathParts } from './reportExportModel'

export type SavedExportEntry = {
  id: number
  kind: 'pdf' | 'xlsx'
  path: string
  fileName: string
}

const AUTO_HIDE_MS = 12_000

export function ExportSavedPopup({
  items,
  onDismiss,
  onDismissAll,
  onOpenFile,
  onShowInFolder,
}: {
  items: SavedExportEntry[]
  onDismiss: (id: number) => void
  onDismissAll: () => void
  onOpenFile: (path: string) => void
  onShowInFolder: (path: string) => void
}) {
  const [hovered, setHovered] = useState(false)
  const latestId = items[0]?.id ?? 0

  useEffect(() => {
    if (items.length === 0 || hovered) return
    const timer = window.setTimeout(onDismissAll, AUTO_HIDE_MS)
    return () => window.clearTimeout(timer)
  }, [items.length, latestId, hovered, onDismissAll])

  if (items.length === 0) return null

  return (
    <aside
      className="export-saved-popup report-print-hide"
      aria-label="Tệp đã lưu"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="export-saved-popup__header">
        <span className="export-saved-popup__title">Đã lưu tệp</span>
        <button
          type="button"
          className="export-saved-popup__close"
          onClick={onDismissAll}
          aria-label="Đóng"
          title="Đóng"
        >
          <X size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <div className="export-saved-popup__list">
        {items.map((item) => {
          const { dirName } = splitExportPathParts(item.path)
          return (
            <div key={item.id} className="export-saved-popup__item">
              <div
                className={`export-saved-popup__icon export-saved-popup__icon--${item.kind}`}
                aria-hidden="true"
              >
                {item.kind === 'pdf' ? <FilePdf size={22} weight="duotone" /> : <FileXls size={22} weight="duotone" />}
              </div>

              <div className="export-saved-popup__body">
                <div className="export-saved-popup__name" title={item.path}>
                  {item.fileName}
                </div>
                {dirName ? (
                  <div className="export-saved-popup__dir" title={dirName}>
                    {dirName}
                  </div>
                ) : null}
                <div className="export-saved-popup__actions">
                  <button
                    type="button"
                    className="export-saved-popup__open-btn"
                    onClick={() => onOpenFile(item.path)}
                  >
                    <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
                    <span>Mở tệp</span>
                  </button>
                </div>
              </div>

              <div className="export-saved-popup__item-tools">
                <button
                  type="button"
                  className="export-saved-popup__tool-btn"
                  onClick={() => onShowInFolder(item.path)}
                  aria-label="Mở thư mục chứa tệp"
                  title="Mở thư mục chứa tệp"
                >
                  <FolderOpen size={17} weight="duotone" aria-hidden="true" />
                </button>
                {items.length > 1 ? (
                  <button
                    type="button"
                    className="export-saved-popup__tool-btn"
                    onClick={() => onDismiss(item.id)}
                    aria-label="Bỏ khỏi danh sách"
                    title="Bỏ khỏi danh sách"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </aside>
  )
}
