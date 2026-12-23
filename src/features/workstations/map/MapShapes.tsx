import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import type { MapRectShape } from '../../../api/workstationMapTypes.ts'
import { SHAPE_LINE_LABEL, rectSize } from './mapModel.ts'
import './map.css'

// Lớp khung chữ nhật / vuông (task ws-map-rect) chồng lên lưới sơ đồ. Mỗi khung là một hộp tuyệt đối đặt theo ô
// (`--wsmap-cell` x `--wsmap-cell-h`) nên co giãn theo zoom và đúng ở cả trình chỉnh sửa lẫn màn thu ngân.
// Chế độ chỉnh sửa: lớp nằm TRÊN ô, chỉ bốn cạnh (và bốn góc khi đang chọn) bắt chuột; ruột khung luôn xuyên qua để bấm ô bên dưới.
// Chế độ xem (thu ngân): lớp nằm DƯỚI ô, không bắt chuột.

export type ShapeCorner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: readonly ShapeCorner[] = ['nw', 'ne', 'sw', 'se']
const EDGES = ['n', 'e', 's', 'w'] as const

type MapShapesProps = {
  shapes: readonly MapRectShape[]
  /** Khung đang được kéo vẽ (chưa thuộc bố cục). */
  preview?: MapRectShape | null
  selectedIndex?: number | null
  /** Cạnh / góc có bắt chuột không (chỉ khi công cụ là Chọn hoặc Xóa). */
  interactive?: boolean
  /** Đang kéo vẽ / đổi cỡ: mọi khung xuyên chuột để rê tới ô bên dưới. */
  busy?: boolean
  onShapePointerDown?: (index: number, event: ReactPointerEvent) => void
  onCornerPointerDown?: (index: number, corner: ShapeCorner, event: ReactPointerEvent) => void
}

function boxStyle(shape: MapRectShape): CSSProperties {
  const { w, h } = rectSize(shape)
  return {
    left: `calc(var(--wsmap-cell) * ${shape.c1})`,
    top: `calc(var(--wsmap-cell-h) * ${shape.r1})`,
    width: `calc(var(--wsmap-cell) * ${w})`,
    height: `calc(var(--wsmap-cell-h) * ${h})`,
  }
}

export function MapShapes({
  shapes,
  preview,
  selectedIndex,
  interactive,
  busy,
  onShapePointerDown,
  onCornerPointerDown,
}: MapShapesProps) {
  if (shapes.length === 0 && !preview) return null
  return (
    <div className={`wsmap-shapes${interactive && !busy ? ' is-interactive' : ''}`} aria-hidden={!interactive}>
      {shapes.map((shape, index) => {
        const selected = index === selectedIndex
        const { w, h } = rectSize(shape)
        return (
          <div key={index} className="wsmap-shape" style={boxStyle(shape)}>
            <div
              className={`wsmap-rect wsmap-rect--${shape.line}${selected ? ' is-selected' : ''}`}
              title={interactive ? `Khung ${w} × ${h} ô (${SHAPE_LINE_LABEL[shape.line].toLowerCase()})` : undefined}
            >
              {interactive
                ? EDGES.map((edge) => (
                    <span
                      key={edge}
                      className={`wsmap-rect__edge wsmap-rect__edge--${edge}`}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        onShapePointerDown?.(index, event)
                      }}
                    />
                  ))
                : null}
              {interactive && selected && onCornerPointerDown
                ? CORNERS.map((corner) => (
                    <span
                      key={corner}
                      className={`wsmap-rect__handle wsmap-rect__handle--${corner}`}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return
                        event.stopPropagation()
                        event.preventDefault()
                        onCornerPointerDown(index, corner, event)
                      }}
                    />
                  ))
                : null}
            </div>
          </div>
        )
      })}
      {preview ? (
        <div className="wsmap-shape" style={boxStyle(preview)}>
          <div className="wsmap-rect wsmap-rect--preview" />
        </div>
      ) : null}
    </div>
  )
}
