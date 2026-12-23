import { useMemo, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { X } from '@phosphor-icons/react'
import type { MapItem, MapLayout, MapPcItem, MapRectShape } from '../../../api/workstationMapTypes.ts'
import { MapDecorGlyph } from './MapDecorGlyph'
import { MapLabelText } from './MapLabelText'
import { MapShapes, type ShapeCorner } from './MapShapes'
import { readDragPayload, writeDragPayload, type MapDragPayload } from './mapDrag.ts'
import { DECOR_LABEL, cellKey, isLabel, isPc, shapesOf } from './mapModel.ts'
import './map.css'

// Khung vẽ lưới sơ đồ, DÙNG CHUNG cho trình chỉnh sửa (mode 'edit': mọi ô là một đích bấm / thả) và màn hình thu ngân
// (mode 'view': chỉ vẽ ô có phần tử, không có tương tác). Phần "máy" do nơi dùng quyết định qua `renderPc`.

type MapCanvasProps = {
  layout: MapLayout
  /** Cỡ ô (CSS length, vd '3.5rem'). */
  cell: string
  /** Chiều cao ô nếu khác chiều rộng (màn hình thu ngân chừa chỗ cho huy hiệu phía trên ô máy). */
  cellHeight?: string
  /** Hệ số phóng to của màn thu ngân (CSS --wsmap-zoom): hình máy, chữ và huy hiệu co giãn theo. */
  zoom?: number
  mode: 'edit' | 'view'
  selected?: { c: number; r: number } | null
  renderPc: (item: MapPcItem) => ReactNode
  onCellPointerDown?: (c: number, r: number, shiftKey: boolean) => void
  onCellPointerEnter?: (c: number, r: number) => void
  onCellDrop?: (c: number, r: number, payload: MapDragPayload) => void
  onRemove?: (c: number, r: number) => void
  /** Khung chữ nhật / vuông đang kéo vẽ (xem trước, chưa thuộc bố cục). */
  previewShape?: MapRectShape | null
  selectedShape?: number | null
  /** Cạnh / góc của khung có bắt chuột không (công cụ Chọn / Xóa). */
  shapesInteractive?: boolean
  /** Đang kéo vẽ / đổi cỡ khung: khung xuyên chuột để rê tới ô bên dưới. */
  shapesBusy?: boolean
  onShapePointerDown?: (index: number, event: ReactPointerEvent) => void
  onShapeCornerPointerDown?: (index: number, corner: ShapeCorner, event: ReactPointerEvent) => void
}

export function MapCanvas({
  layout,
  cell,
  cellHeight,
  zoom,
  mode,
  selected,
  renderPc,
  onCellPointerDown,
  onCellPointerEnter,
  onCellDrop,
  onRemove,
  previewShape,
  selectedShape,
  shapesInteractive,
  shapesBusy,
  onShapePointerDown,
  onShapeCornerPointerDown,
}: MapCanvasProps) {
  const items = useMemo(() => new Map(layout.items.map((item) => [cellKey(item.c, item.r), item])), [layout.items])
  // Lớp khung đứng ĐẦU cây con: ở chế độ xem nó nằm dưới mọi ô (thứ tự vẽ), ở chế độ sửa CSS nâng nó lên trên ô.
  const shapesLayer = (
    <MapShapes
      shapes={shapesOf(layout)}
      preview={previewShape}
      selectedIndex={selectedShape}
      interactive={shapesInteractive}
      busy={shapesBusy}
      onShapePointerDown={onShapePointerDown}
      onCornerPointerDown={onShapeCornerPointerDown}
    />
  )

  const style = {
    '--wsmap-cell': cell,
    '--wsmap-cell-h': cellHeight ?? cell,
    '--wsmap-zoom': zoom ?? 1,
    gridTemplateColumns: `repeat(${layout.cols}, var(--wsmap-cell))`,
    gridTemplateRows: `repeat(${layout.rows}, var(--wsmap-cell-h))`,
  } as CSSProperties

  const renderContent = (item: MapItem) =>
    isPc(item) ? renderPc(item) : isLabel(item) ? <MapLabelText item={item} /> : <MapDecorGlyph type={item.t} />
  const labelOf = (item: MapItem) => (isPc(item) ? item.host : isLabel(item) ? `Nhãn: ${item.text}` : DECOR_LABEL[item.t])
  // Ô chứa nhãn nổi lên trên ô bên cạnh để phần chữ tràn ra không bị nền ô khác che.
  const cellClass = (item: MapItem | undefined) =>
    item && isPc(item) ? ' wsmap__cell--pc' : item && isLabel(item) ? ' wsmap__cell--label' : ''

  if (mode === 'view') {
    return (
      <div className="wsmap wsmap--view" style={style}>
        {shapesLayer}
        {layout.items.map((item) => (
          <div
            key={cellKey(item.c, item.r)}
            className={`wsmap__cell${cellClass(item)}`}
            style={{ gridColumn: item.c + 1, gridRow: item.r + 1 }}
            title={isPc(item) || isLabel(item) ? undefined : labelOf(item)}
          >
            {renderContent(item)}
          </div>
        ))}
      </div>
    )
  }

  const cells: ReactNode[] = []
  for (let r = 0; r < layout.rows; r += 1) {
    for (let c = 0; c < layout.cols; c += 1) {
      const item = items.get(cellKey(c, r))
      const isSelected = Boolean(selected && selected.c === c && selected.r === r && item)
      cells.push(
        <div
          key={cellKey(c, r)}
          className={`wsmap__cell${item && isLabel(item) ? ' wsmap__cell--label' : ''}${isSelected ? ' is-selected' : ''}`}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            onCellPointerDown?.(c, r, event.shiftKey)
          }}
          onPointerEnter={() => onCellPointerEnter?.(c, r)}
          onDragOver={(event) => {
            if (onCellDrop) event.preventDefault()
          }}
          onDrop={(event) => {
            const payload = readDragPayload(event)
            if (!payload || !onCellDrop) return
            event.preventDefault()
            onCellDrop(c, r, payload)
          }}
        >
          {item ? (
            <div
              className="wsmap__item"
              draggable
              title={labelOf(item)}
              onDragStart={(event) => writeDragPayload(event, { kind: 'move', c, r })}
            >
              {renderContent(item)}
            </div>
          ) : null}
          {isSelected && onRemove ? (
            <button
              type="button"
              className="wsmap__remove"
              aria-label={`Xóa ${item ? labelOf(item) : 'phần tử'} khỏi sơ đồ`}
              title="Xóa khỏi sơ đồ"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onRemove(c, r)}
            >
              <X size={12} weight="bold" aria-hidden="true" />
            </button>
          ) : null}
        </div>,
      )
    }
  }

  return (
    <div className="wsmap wsmap--edit" style={style}>
      {shapesLayer}
      {cells}
    </div>
  )
}
