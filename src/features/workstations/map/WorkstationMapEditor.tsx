import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  CaretRight,
  DotsSixVertical,
  DownloadSimple,
  Eraser,
  FloppyDisk,
  Rectangle,
  RectangleDashed,
  TextT,
  Trash,
  UploadSimple,
  Wall,
} from '@phosphor-icons/react'
import {
  WORKSTATION_MAP_QUERY_KEY,
  getWorkstationMap,
  saveWorkstationMap,
} from '../../../api/workstationMap'
import {
  MAP_SHAPE_LIMITS,
  type MapDecorType,
  type MapLabelFont,
  type MapLayout,
  type MapShapeLine,
} from '../../../api/workstationMapTypes.ts'
import type { ShapeCorner } from './MapShapes'
import { getMachineGroups } from '../../../api/machine-groups'
import { getRegisteredWorkstations } from '../../../api/workstations'
import { Button, Dialog, InlineAlert, StateView, Switch } from '../../../design-system/components'
import { pushToast } from '../../../store/toast'
import { MapCanvas } from './MapCanvas'
import { ARRANGE_SHAPE_LABEL, arrangeByGroup, type ArrangeShape } from './mapAutoArrange.ts'
import { writeDragPayload, type MapDragPayload } from './mapDrag.ts'
import { MapDecorGlyph } from './MapDecorGlyph'
import { MapPcTile } from './MapPcTile'
import { MapZoomSlider } from './MapZoomSlider'
import { EDITOR_ZOOM_DEFAULT_INDEX, EDITOR_ZOOM_PX, EDITOR_ZOOM_STORAGE_KEY } from './mapZoom.ts'
import { useMapZoom } from './useMapZoom'
import {
  DECOR_DEFS,
  DECOR_GROUP_LABEL,
  LABEL_COLOR_PRESETS,
  LABEL_FONT_OPTIONS,
  LABEL_SIZE_PRESETS,
  MAP_LIMITS,
  SHAPE_LINE_LABEL,
  addRect,
  describeMapError,
  emptyLayout,
  finalizeLabels,
  groupUnplaced,
  hostKey,
  isLabel,
  isPc,
  isWallPiece,
  newLabel,
  normalizeLabelFont,
  normalizeLabelRotation,
  normalizeLabelSize,
  updateLabelAt,
  type LabelPatch,
  itemAt,
  layoutsEqual,
  MAP_FILE_MAX_BYTES,
  minimumSize,
  moveItem,
  parseLayout,
  parseLayoutFile,
  placeHosts,
  placeItem,
  rectFromCorners,
  rectSize,
  removeAt,
  removeRectAt,
  resizeLayout,
  resizeRectAt,
  serializeLayout,
  setRectLine,
  settingsOf,
  shapesOf,
  unplacedHosts,
  updateSettings,
  type CellPos,
  type DecorGroup,
} from './mapModel.ts'
import './map.css'

// Settings → "Sơ đồ máy trạm" (task ws-map): ADMIN vẽ sơ đồ phòng máy (xếp máy + tường + đồ vật làm mốc).
// Một sơ đồ cho cả quán; lưu server (GET/PUT /workstations/map) có số phiên bản `rev` để hai người không ghi đè nhau.
// Thu ngân thấy kết quả ở trang Máy trạm → chế độ Biểu tượng. Chỉ web: MFC không đọc sơ đồ này.

type Tool =
  | { kind: 'select' }
  | { kind: 'erase' }
  | { kind: 'pc'; host: string }
  | { kind: 'group'; groupId: number }
  | { kind: 'decor'; type: MapDecorType }
  | { kind: 'label' }
  | { kind: 'rect'; line: MapShapeLine }

/**
 * Cử chỉ kéo khung đang diễn ra: `anchor` đứng yên, `end` chạy theo chuột. `index` null = đang VẼ khung mới,
 * số = đang kéo góc để ĐỔI CỠ khung thứ `index` (anchor là góc đối diện).
 */
type ShapeGesture = { anchor: CellPos; end: CellPos; index: number | null; line: MapShapeLine }

const SELECT_TOOL: Tool = { kind: 'select' }
const ZOOM_LABELS = EDITOR_ZOOM_PX.map((px) => `${Math.round((px / EDITOR_ZOOM_PX[EDITOR_ZOOM_DEFAULT_INDEX]) * 100)}%`)
const DECOR_GROUP_ORDER: DecorGroup[] = ['structure', 'furniture', 'game']

function naturalSort(values: string[]) {
  return [...values].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' }))
}

export function WorkstationMapEditor({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient()
  const mapQuery = useQuery({
    queryKey: WORKSTATION_MAP_QUERY_KEY,
    queryFn: getWorkstationMap,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const registeredQuery = useQuery({
    queryKey: ['workstations-registered'],
    queryFn: getRegisteredWorkstations,
    staleTime: 60_000,
  })
  // Chỉ để lấy TÊN nhóm máy; lỗi / chưa tải ⇒ các nhóm hiện là "Nhóm <id>", sơ đồ vẫn dùng được.
  const machineGroupsQuery = useQuery({
    queryKey: ['machine-groups'],
    queryFn: getMachineGroups,
    staleTime: 60_000,
  })

  // `draft` = bản đang sửa; `draftRef` luôn là bản mới nhất ĐỒNG BỘ — kéo-thả / tô liên tiếp bắn nhiều sự kiện
  // trước khi React kịp vẽ lại, đọc state sẽ bị cũ và mất ô.
  const [draft, setDraft] = useState<MapLayout | null>(null)
  const draftRef = useRef<MapLayout | null>(null)
  const savedRef = useRef<MapLayout | null>(null)
  const [baseRev, setBaseRev] = useState(0)
  const [tool, setToolState] = useState<Tool>(SELECT_TOOL)
  const toolRef = useRef<Tool>(SELECT_TOOL)
  const [selected, setSelected] = useState<{ c: number; r: number } | null>(null)
  // Khung chữ nhật đang chọn (chỉ số trong layout.shapes) — loại trừ với `selected` (phần tử trong ô).
  const [selectedShape, setSelectedShape] = useState<number | null>(null)
  const gestureRef = useRef<ShapeGesture | null>(null)
  const [gesture, setGestureState] = useState<ShapeGesture | null>(null)
  const setGesture = useCallback((next: ShapeGesture | null) => {
    gestureRef.current = next
    setGestureState(next)
  }, [])
  const [zoomIndex, setZoomIndex] = useMapZoom(EDITOR_ZOOM_STORAGE_KEY, EDITOR_ZOOM_PX.length, EDITOR_ZOOM_DEFAULT_INDEX)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  // Nhóm đang MỞ trong khung "Máy trạm chưa xếp" (mặc định thu gọn hết khi mới vào trang).
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set())
  const toggleGroupExpanded = useCallback((key: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  // Kết quả xếp tự động đang CHỜ người dùng xác nhận (sơ đồ hiện tại sẽ bị xóa). null = không có hộp thoại.
  const [arrangeConfirm, setArrangeConfirm] = useState<{
    shape: ArrangeShape
    layout: MapLayout
    groups: number
    pcs: number
    pcCount: number
    otherCount: number
  } | null>(null)
  // Đang hỏi xác nhận "Xóa tất cả" (kèm số lượng sẽ xóa). null = không có hộp thoại.
  const [clearAllConfirm, setClearAllConfirm] = useState<{ pcCount: number; otherCount: number } | null>(null)
  const painting = useRef(false)
  const importInputRef = useRef<HTMLInputElement>(null)
  // Vừa đặt nhãn mới ⇒ đưa con trỏ vào ô "Nội dung" để gõ ngay (xem effect bên dưới).
  const labelInputRef = useRef<HTMLInputElement>(null)
  const focusLabelInput = useRef(false)

  useEffect(() => {
    if (!focusLabelInput.current || !labelInputRef.current) return
    focusLabelInput.current = false
    labelInputRef.current.focus()
    labelInputRef.current.select()
  })

  // Điểm đầu của đoạn tường đang vẽ bằng Shift+bấm (chỉ có nghĩa với công cụ tường ngang / dọc).
  const wallAnchorRef = useRef<{ c: number; r: number } | null>(null)
  const [wallAnchor, setWallAnchorState] = useState<{ c: number; r: number } | null>(null)
  const setWallAnchor = useCallback((next: { c: number; r: number } | null) => {
    wallAnchorRef.current = next
    setWallAnchorState(next)
  }, [])

  const setTool = useCallback(
    (next: Tool) => {
      toolRef.current = next
      setToolState(next)
      setWallAnchor(null)
    },
    [setWallAnchor],
  )

  const commit = useCallback((change: (layout: MapLayout) => MapLayout) => {
    const current = draftRef.current
    if (!current) return false
    const next = change(current)
    if (next === current) return false
    draftRef.current = next
    setDraft(next)
    return true
  }, [])

  const hosts = useMemo(
    () => naturalSort((registeredQuery.data?.items ?? []).map((item) => item.hostName)),
    [registeredQuery.data],
  )
  const hostsRef = useRef<string[]>([])
  hostsRef.current = hosts
  // Bản mới nhất cho thao tác bấm-ô (đọc ngoài vòng vẽ lại, giống hostsRef).
  const registeredRef = useRef<{ hostName: string; machineGroupId: number }[]>([])
  registeredRef.current = registeredQuery.data?.items ?? []
  const machineGroupsRef = useRef<{ id: number; name: string }[]>([])
  machineGroupsRef.current = machineGroupsQuery.data ?? []

  // Nạp bản server vào `draft` MỘT lần (và mỗi lần bấm "Tải lại"). Server cũ chưa có route ⇒ lỗi ⇒ báo ở dưới.
  const loadFromServer = useCallback(
    (response: { exists: boolean; rev: number; layout: unknown }) => {
      const parsed = response.exists ? parseLayout(response.layout) : null
      const layout = parsed ?? emptyLayout()
      draftRef.current = layout
      savedRef.current = layout
      setDraft(layout)
      setBaseRev(response.exists ? response.rev : 0)
      setSelected(null)
      setSelectedShape(null)
      setGesture(null)
      setTool(SELECT_TOOL)
      setConflict(false)
      setError('')
    },
    [setTool, setGesture],
  )

  useEffect(() => {
    if (mapQuery.data && draftRef.current === null) loadFromServer(mapQuery.data)
  }, [mapQuery.data, loadFromServer])

  const dirty = Boolean(draft && savedRef.current && !layoutsEqual(draft, savedRef.current))

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Thả chuột ở ĐÂU CŨNG kết thúc cử chỉ (kể cả thả ngoài lưới) — hàm kết thúc đọc bản mới nhất qua ref.
  const finishGestureRef = useRef<() => void>(() => {})
  useEffect(() => {
    const stop = () => {
      painting.current = false
      finishGestureRef.current()
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  const saveMutation = useMutation({
    mutationFn: (payload: { rev: number; layout: MapLayout }) => saveWorkstationMap(payload),
    onSuccess: (result, payload) => {
      savedRef.current = payload.layout
      setBaseRev(result.rev)
      setError('')
      setConflict(false)
      pushToast('Đã lưu sơ đồ máy trạm', 'success')
      void queryClient.invalidateQueries({ queryKey: WORKSTATION_MAP_QUERY_KEY })
    },
    onError: (err) => {
      setConflict((err as { code?: string } | null)?.code === 'MAP_CONFLICT')
      setError(describeMapError(err))
    },
  })

  const reload = async () => {
    const result = await mapQuery.refetch()
    if (result.data) loadFromServer(result.data)
  }

  // ---- thao tác trên lưới ----

  /** Sau khi đặt xong một máy: tự chọn tiếp máy chưa xếp kế tiếp để xếp liền tay; hết máy thì về chế độ chọn. */
  const advancePcTool = (layout: MapLayout) => {
    const next = unplacedHosts(layout, hostsRef.current)[0]
    setTool(next ? { kind: 'pc', host: next } : SELECT_TOOL)
  }

  /** Đặt cả một nhóm máy liền nhau từ ô (c,r) (phải là ô trống). Báo nếu hết ô trống giữa chừng. */
  const placeGroupAt = (c: number, r: number, groupHosts: readonly string[]) => {
    const layout = draftRef.current
    if (!layout || itemAt(layout, c, r)) return
    const result = placeHosts(layout, groupHosts, { c, r })
    if (result.placed === 0) {
      if (result.left > 0) pushToast('Hết ô trống — hãy tăng số cột / hàng', 'info')
      return
    }
    draftRef.current = result.layout
    setDraft(result.layout)
    setSelected(null)
    setTool(SELECT_TOOL)
    if (result.left > 0) pushToast(`Đã đặt ${result.placed} máy, còn ${result.left} máy hết ô — hãy tăng số cột / hàng`, 'info')
  }

  /** Đặt một nhãn mới vào ô trống (c,r), chọn nó và mở bảng thuộc tính để gõ chữ ngay. */
  const placeLabelAt = (c: number, r: number) => {
    if (!commit((l) => placeItem(l, newLabel(c, r)))) return
    setSelected({ c, r })
    setTool(SELECT_TOOL)
    focusLabelInput.current = true
  }

  const applyTool = (c: number, r: number, fromPaint: boolean) => {
    const current = toolRef.current
    const layout = draftRef.current
    if (!layout) return
    const existing = itemAt(layout, c, r)

    if (current.kind === 'erase') {
      if (existing && commit((l) => removeAt(l, c, r))) setSelected(null)
      return
    }
    if (current.kind === 'pc') {
      if (existing) return
      if (commit((l) => placeItem(l, { t: 'pc', host: current.host, c, r }))) {
        advancePcTool(draftRef.current ?? layout)
      }
      return
    }
    if (current.kind === 'group') {
      // Lấy máy chưa xếp của nhóm TẠI THỜI ĐIỂM bấm (bản đang sửa có thể đã đổi từ lúc chọn nhóm).
      const group = groupUnplaced(layout, registeredRef.current, machineGroupsRef.current).find((g) => g.id === current.groupId)
      if (!existing && group) placeGroupAt(c, r, group.hosts)
      else if (!group) setTool(SELECT_TOOL)
      return
    }
    if (current.kind === 'decor') {
      if (!existing) commit((l) => placeItem(l, { t: current.type, c, r }))
      return
    }
    if (current.kind === 'label') {
      // Mỗi lần bấm một nhãn (không kéo-tô ra hàng loạt nhãn giống nhau).
      if (!existing && !fromPaint) placeLabelAt(c, r)
      return
    }
    // select: kéo-tô không có nghĩa ở chế độ chọn
    if (fromPaint) return
    if (existing) {
      setSelected({ c, r })
      setSelectedShape(null)
      return
    }
    if (selected && commit((l) => moveItem(l, selected, { c, r }))) setSelected({ c, r })
    else if (!selected) setSelectedShape(null) // bấm ô trống khi chưa chọn phần tử nào ⇒ bỏ chọn khung
  }

  /**
   * Shift+bấm với công cụ tường ngang / dọc: lần 1 chọn ô đầu (đặt luôn tường ở ô đó), lần 2 chọn ô cuối ⇒ lấp mọi ô TRỐNG
   * từ đầu tới cuối, gồm cả hai đầu. Tường ngang giữ nguyên HÀNG của ô đầu, tường dọc giữ nguyên CỘT của ô đầu.
   * Ô đã có phần tử khác thì bỏ qua (không ghi đè). Trả về true nếu sự kiện đã được xử lý ở đây.
   */
  const applyWallRange = (c: number, r: number) => {
    const current = toolRef.current
    if (current.kind !== 'decor' || (current.type !== 'wall_h' && current.type !== 'wall_v')) return false
    const anchor = wallAnchorRef.current
    if (!anchor) {
      commit((l) => placeItem(l, { t: current.type, c, r }))
      setWallAnchor({ c, r })
      return true
    }
    const horizontal = current.type === 'wall_h'
    const from = horizontal ? Math.min(anchor.c, c) : Math.min(anchor.r, r)
    const to = horizontal ? Math.max(anchor.c, c) : Math.max(anchor.r, r)
    let placed = 0
    commit((l) => {
      let next = l
      for (let i = from; i <= to; i += 1) {
        const after = placeItem(next, { t: current.type, c: horizontal ? i : anchor.c, r: horizontal ? anchor.r : i })
        if (after !== next) placed += 1
        next = after
      }
      return next
    })
    if (placed === 0) pushToast('Không có ô trống nào trên đoạn này để đặt tường', 'info')
    setWallAnchor(null)
    return true
  }

  // ---- khung chữ nhật / vuông: kéo từ ô đầu tới ô cuối (vẽ mới) hoặc kéo góc của khung đang chọn (đổi cỡ) ----

  /** Công cụ Khung: nhấn giữ ở ô góc thứ nhất; rê chuột để xem trước; thả ở ô góc đối diện. */
  const startRectDraw = (c: number, r: number, line: MapShapeLine) => {
    setSelected(null)
    setSelectedShape(null)
    setGesture({ anchor: { c, r }, end: { c, r }, index: null, line })
  }

  /** Kéo một góc của khung đang chọn: góc ĐỐI DIỆN đứng yên, góc kia chạy theo chuột. */
  const startRectResize = (index: number, corner: ShapeCorner) => {
    const shape = shapesOf(draftRef.current ?? emptyLayout())[index]
    if (!shape) return
    const west = corner === 'nw' || corner === 'sw'
    const north = corner === 'nw' || corner === 'ne'
    setGesture({
      anchor: { c: west ? shape.c2 : shape.c1, r: north ? shape.r2 : shape.r1 },
      end: { c: west ? shape.c1 : shape.c2, r: north ? shape.r1 : shape.r2 },
      index,
      line: shape.line,
    })
  }

  const moveGesture = (c: number, r: number) => {
    const current = gestureRef.current
    if (!current || (current.end.c === c && current.end.r === r)) return
    setGesture({ ...current, end: { c, r } })
  }

  const finishGesture = () => {
    const current = gestureRef.current
    if (!current) return
    setGesture(null)
    if (current.index !== null) {
      commit((l) => resizeRectAt(l, current.index as number, current.anchor, current.end))
      return
    }
    const layout = draftRef.current
    if (!layout) return
    const newIndex = shapesOf(layout).length
    if (commit((l) => addRect(l, rectFromCorners(current.anchor, current.end, current.line)))) {
      // Vẽ xong: về chế độ Chọn và chọn luôn khung mới để kéo góc chỉnh / đổi nét ngay.
      setSelectedShape(newIndex)
      setTool(SELECT_TOOL)
    } else if (newIndex >= MAP_SHAPE_LIMITS.max) {
      pushToast(`Đã đủ ${MAP_SHAPE_LIMITS.max} khung — hãy xóa bớt trước khi vẽ thêm`, 'info')
    }
  }
  finishGestureRef.current = finishGesture

  /** Bấm vào cạnh của một khung: công cụ Xóa ⇒ xóa khung; công cụ Chọn ⇒ chọn khung (hiện 4 góc + bảng thuộc tính). */
  const handleShapePointerDown = (index: number, _event: ReactPointerEvent) => {
    void _event
    const current = toolRef.current
    if (current.kind === 'erase') {
      if (commit((l) => removeRectAt(l, index))) setSelectedShape(null)
      return
    }
    if (current.kind === 'select') {
      setSelected(null)
      setSelectedShape(index)
    }
  }

  const handleCellDrop = (c: number, r: number, payload: MapDragPayload) => {
    if (payload.kind === 'move') {
      if (commit((l) => moveItem(l, { c: payload.c, r: payload.r }, { c, r }))) setSelected({ c, r })
      return
    }
    // KÉO-THẢ từ bảng phần tử là một thao tác trọn vẹn: thả xong coi như đã thoát chọn phần tử đó (không cần Esc), kể cả khi
    // ô thả không đặt được. Khác với BẤM chọn phần tử rồi bấm ô — cách đó giữ phần tử đang chọn để đặt liên tiếp
    // (tự chọn máy kế tiếp, kéo tô tường...). Cũng gỡ phần tử từng bấm chọn trước đó, tránh lần bấm ô kế tiếp đặt nhầm.
    setTool(SELECT_TOOL)
    if (payload.kind === 'pc') {
      commit((l) => placeItem(l, { t: 'pc', host: payload.host, c, r }))
    } else if (payload.kind === 'group') {
      placeGroupAt(c, r, payload.hosts)
    } else if (payload.kind === 'label') {
      placeLabelAt(c, r)
    } else {
      commit((l) => placeItem(l, { t: payload.type, c, r }))
    }
  }

  const handleRemove = (c: number, r: number) => {
    if (commit((l) => removeAt(l, c, r))) setSelected(null)
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    // Hộp thoại xác nhận render qua portal nhưng phím vẫn nổi bọt lên đây — đừng xóa / bỏ chọn phần tử phía sau nó.
    if (arrangeConfirm || clearAllConfirm) return
    // Đang gõ / chọn trong ô nhập (vd bảng thuộc tính nhãn): Delete/Backspace thuộc về ô đó, không xóa phần tử.
    // RIÊNG Esc vẫn bỏ chọn (đóng bảng thuộc tính nhãn) — bảng có ghi chú "Esc để thoát".
    if (
      event.key !== 'Escape' &&
      (event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement)
    )
      return
    if (event.key === 'Escape') {
      setGesture(null) // hủy cả cử chỉ kéo khung đang dở (chưa thả chuột)
      setTool(SELECT_TOOL)
      setSelected(null)
      setSelectedShape(null)
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
      event.preventDefault()
      handleRemove(selected.c, selected.r)
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedShape !== null) {
      event.preventDefault()
      if (commit((l) => removeRectAt(l, selectedShape))) setSelectedShape(null)
    }
  }

  /**
   * Xếp tự động theo nhóm (mapAutoArrange.ts): XÓA toàn bộ sơ đồ đang sửa rồi xếp lại mọi máy theo nhóm, số cột / hàng tự tính.
   * Chỉ đổi bản đang sửa (`draft`) — chưa lưu lên server cho tới khi bấm "Lưu sơ đồ"; "Hoàn tác thay đổi" quay về bản đã lưu.
   */
  const handleArrange = (shape: ArrangeShape) => {
    const layout = draftRef.current
    if (!layout) return
    // Chưa có TÊN nhóm thì nhãn sẽ ghi "Nhóm <id>" — thà chờ còn hơn ghi nhãn sai lên sơ đồ.
    if (!machineGroupsQuery.data) {
      setConflict(false)
      setError('Chưa tải được danh sách nhóm máy nên chưa có tên nhóm để ghi nhãn. Hãy thử lại sau ít giây.')
      return
    }
    const groups = groupUnplaced(emptyLayout(), registeredRef.current, machineGroupsRef.current)
    const result = arrangeByGroup(groups, shape, settingsOf(layout))
    if (!result.ok) {
      setConflict(false)
      setError(result.error)
      return
    }
    const next = { shape, layout: result.layout, groups: result.groups, pcs: result.pcs }
    if (layout.items.length > 0 || shapesOf(layout).length > 0) {
      // Sơ đồ đang có nội dung ⇒ hỏi trong hộp thoại (xem <Dialog> cuối component) rồi mới áp dụng.
      const pcCount = layout.items.filter(isPc).length
      setArrangeConfirm({ ...next, pcCount, otherCount: layout.items.length - pcCount + shapesOf(layout).length })
      return
    }
    applyArrange(next)
  }

  /** "Xóa tất cả": bỏ mọi phần tử, GIỮ số cột / hàng và thiết lập. Chỉ đổi bản đang sửa — "Hoàn tác thay đổi" quay về bản đã lưu. */
  const askClearAll = () => {
    const layout = draftRef.current
    if (!layout || (layout.items.length === 0 && shapesOf(layout).length === 0)) return
    const pcCount = layout.items.filter(isPc).length
    setClearAllConfirm({ pcCount, otherCount: layout.items.length - pcCount + shapesOf(layout).length })
  }

  const applyClearAll = () => {
    commit((l) => {
      if (l.items.length === 0 && shapesOf(l).length === 0) return l
      const cleared = { ...l, items: [] }
      delete cleared.shapes
      return cleared
    })
    setSelected(null)
    setSelectedShape(null)
    setTool(SELECT_TOOL)
    setClearAllConfirm(null)
    pushToast('Đã xóa mọi phần tử trên sơ đồ. Bấm "Lưu sơ đồ" để áp dụng, hoặc "Hoàn tác thay đổi" để lấy lại.', 'info')
  }

  const applyArrange = (next: { shape: ArrangeShape; layout: MapLayout; groups: number; pcs: number }) => {
    draftRef.current = next.layout
    setDraft(next.layout)
    setSelected(null)
    setSelectedShape(null)
    setTool(SELECT_TOOL)
    setError('')
    setConflict(false)
    setArrangeConfirm(null)
    pushToast(
      `Đã xếp ${next.pcs} máy theo ${next.groups} nhóm (${next.layout.cols} cột × ${next.layout.rows} hàng). Bấm "Lưu sơ đồ" để áp dụng.`,
      'success',
    )
  }

  // ---- xuất / nhập file (vẫn MỘT sơ đồ duy nhất trên server; nhập chỉ nạp vào bản đang sửa, bấm "Lưu sơ đồ" mới ghi) ----

  const handleExport = () => {
    const layout = draftRef.current
    if (!layout) return
    const blob = new Blob([serializeLayout(layout)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    link.href = url
    link.download = `so-do-may-tram-${stamp}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // cho phép chọn lại cùng một file
    if (!file) return
    if (file.size > MAP_FILE_MAX_BYTES) {
      setError('File quá lớn so với một sơ đồ máy trạm.')
      return
    }
    if (dirty && !window.confirm('Bản đang sửa có thay đổi chưa lưu. Nhập file sẽ thay toàn bộ bản đang sửa. Tiếp tục?')) return
    const result = parseLayoutFile(await file.text())
    if (!result.ok) {
      setError(result.error)
      setConflict(false)
      return
    }
    commit(() => result.layout)
    setSelected(null)
    setSelectedShape(null)
    setTool(SELECT_TOOL)
    setError('')
    setConflict(false)
    pushToast(
      result.skipped > 0
        ? `Đã nhập sơ đồ từ file (bỏ ${result.skipped} phần tử không hợp lệ). Bấm "Lưu sơ đồ" để áp dụng.`
        : 'Đã nhập sơ đồ từ file. Bấm "Lưu sơ đồ" để áp dụng.',
      'info',
    )
  }

  // ---- hiển thị ----

  if (mapQuery.isLoading) {
    return (
      <section className="settings-section">
        <StateView title="Đang tải sơ đồ máy trạm" />
      </section>
    )
  }
  if (mapQuery.isError || !draft) {
    return (
      <section className="settings-section">
        <header>
          <h2>Sơ đồ máy trạm</h2>
        </header>
        <InlineAlert tone="warning">
          Không tải được sơ đồ máy trạm. Máy chủ có thể là bản cũ chưa hỗ trợ sơ đồ — hãy cập nhật Server rồi thử lại.
        </InlineAlert>
        <footer>
          <Button type="button" variant="secondary" onClick={() => void mapQuery.refetch()}>
            Thử lại
          </Button>
        </footer>
      </section>
    )
  }

  const unplaced = unplacedHosts(draft, hosts)
  const unplacedGroups = groupUnplaced(draft, registeredQuery.data?.items ?? [], machineGroupsQuery.data ?? [])
  const knownHosts = new Set(hosts.map(hostKey))
  const orphans = draft.items.filter((item) => isPc(item) && !knownHosts.has(hostKey(item.host)))
  const minSize = minimumSize(draft)
  const cellPx = EDITOR_ZOOM_PX[zoomIndex]
  const editable = isAdmin
  const settings = settingsOf(draft)
  const activeKey =
    tool.kind === 'pc'
      ? `pc:${tool.host}`
      : tool.kind === 'group'
        ? `group:${tool.groupId}`
        : tool.kind === 'decor'
          ? `decor:${tool.type}`
          : tool.kind === 'rect'
            ? `rect:${tool.line}`
            : tool.kind

  const pickTool = (next: Tool, key: string) => {
    setTool(activeKey === key ? SELECT_TOOL : next)
    setSelected(null)
    setSelectedShape(null)
  }

  // Đang kéo góc đổi cỡ ⇒ vẽ khung theo cỡ MỚI ngay khi rê chuột (chỉ commit lúc thả); đang vẽ khung mới ⇒ khung xem trước.
  const canvasLayout = gesture && gesture.index !== null ? resizeRectAt(draft, gesture.index, gesture.anchor, gesture.end) : draft
  const previewShape =
    gesture && gesture.index === null ? rectFromCorners(gesture.anchor, gesture.end, gesture.line) : null
  const shapes = shapesOf(canvasLayout)
  const selectedRect = selectedShape !== null ? (shapes[selectedShape] ?? null) : null
  const shapesInteractive = editable && (tool.kind === 'select' || tool.kind === 'erase')

  const selectedItem = selected ? itemAt(draft, selected.c, selected.r) : undefined
  const selectedLabel = selectedItem && isLabel(selectedItem) ? selectedItem : null
  const patchSelectedLabel = (patch: LabelPatch) => {
    if (selected) commit((l) => updateLabelAt(l, selected.c, selected.r, patch))
  }
  const labelSize = selectedLabel ? normalizeLabelSize(selectedLabel.size) : 0
  const labelRot = selectedLabel ? normalizeLabelRotation(selectedLabel.rot) : 0
  const labelSizeOptions = (LABEL_SIZE_PRESETS as readonly number[]).includes(labelSize)
    ? LABEL_SIZE_PRESETS
    : [...LABEL_SIZE_PRESETS, labelSize].sort((a, b) => a - b)

  /** Lưu: chuẩn hóa nhãn (cắt khoảng trắng, nhãn trống về chữ mặc định) NGAY trong bản đang sửa để khỏi báo "chưa lưu". */
  const handleSave = () => {
    const current = draftRef.current
    if (!current) return
    const layout = finalizeLabels(current)
    if (layout !== current) {
      draftRef.current = layout
      setDraft(layout)
    }
    saveMutation.mutate({ rev: baseRev, layout })
  }

  /** Hướng dẫn thao tác theo công cụ / phần tử đang chọn — hiện ở dòng trạng thái dưới thanh công cụ. */
  const selectedName = !selectedItem
    ? ''
    : isPc(selectedItem)
      ? `máy ${selectedItem.host}`
      : isLabel(selectedItem)
        ? 'nhãn'
        : (DECOR_DEFS.find((def) => def.type === selectedItem.t)?.label ?? 'phần tử').toLowerCase()
  const toolHint = (() => {
    switch (tool.kind) {
      case 'pc':
        return `Đang đặt máy ${tool.host}: bấm một ô trống trên sơ đồ để đặt vào. Đặt xong sẽ tự chọn máy chưa xếp kế tiếp để bấm ô khác đặt tiếp. Esc để dừng.`
      case 'group': {
        const group = unplacedGroups.find((g) => g.id === tool.groupId)
        return `Đang đặt nhóm ${group?.name ?? ''}${group ? ` (${group.hosts.length} máy)` : ''}: bấm ô trống đầu tiên, các máy sẽ xếp liền nhau từ ô đó. Esc để hủy.`
      }
      case 'decor': {
        const name = (DECOR_DEFS.find((def) => def.type === tool.type)?.label ?? 'phần tử').toLowerCase()
        if (tool.type === 'wall_h' || tool.type === 'wall_v') {
          const axis = tool.type === 'wall_h' ? 'hàng' : 'cột'
          if (wallAnchor) {
            return `Đã chọn ô đầu (cột ${wallAnchor.c + 1}, hàng ${wallAnchor.r + 1}): Shift+bấm ô kết thúc để đặt cả đoạn (giữ nguyên ${axis} của ô đầu, ô đã có phần tử khác sẽ bỏ qua). Esc để hủy.`
          }
          return `Đang đặt ${name}: bấm ô trống để đặt, giữ chuột rê qua nhiều ô để vẽ liền, hoặc Shift+bấm ô đầu rồi Shift+bấm ô cuối để đặt cả đoạn. Esc để dừng.`
        }
        return `Đang đặt ${name}: bấm ô trống để đặt vào, giữ chuột và rê qua nhiều ô để đặt liên tiếp, hoặc bấm tiếp ô khác. Esc để dừng.`
      }
      case 'label':
        return 'Đang đặt nhãn: bấm một ô trống để đặt, sau đó gõ nội dung ở bảng thuộc tính bên phải. Esc để hủy.'
      case 'rect': {
        if (gesture && gesture.index === null) {
          const { w, h } = rectSize(rectFromCorners(gesture.anchor, gesture.end))
          return `Khung ${w} × ${h} ô${w === h ? ' (vuông)' : ''}: thả chuột ở ô góc đối diện để tạo khung. Esc để hủy.`
        }
        return `Đang vẽ khung ${SHAPE_LINE_LABEL[tool.line].toLowerCase()}: nhấn giữ ở ô góc thứ nhất, kéo tới ô góc đối diện rồi thả chuột (kéo cho số ô rộng bằng số ô cao thì được khung vuông). Esc để dừng.`
      }
      case 'erase':
        return 'Đang xóa: bấm vào phần tử trên sơ đồ để xóa, hoặc giữ chuột và rê qua nhiều phần tử để xóa liên tiếp. Esc để dừng xóa.'
      default:
        if (selectedRect) {
          return gesture
            ? `Khung ${rectSize(selectedRect).w} × ${rectSize(selectedRect).h} ô: thả chuột để áp dụng cỡ mới. Esc để hủy.`
            : 'Đang chọn khung: kéo một trong 4 góc để đổi cỡ, đổi kiểu nét ở bảng bên phải, Delete để xóa, Esc để bỏ chọn.'
        }
        return selectedItem
          ? `Đang chọn ${selectedName}: bấm ô trống để dời tới đó, Delete để xóa, Esc để bỏ chọn.`
          : 'Chọn máy, nhóm hoặc đồ vật ở bảng bên phải rồi bấm ô để đặt vào; hoặc bấm một phần tử trên sơ đồ để dời / xóa.'
    }
  })()

  const removeOrphans = () => {
    commit((layout) => ({
      ...layout,
      items: layout.items.filter((item) => !(isPc(item) && !knownHosts.has(hostKey(item.host)))),
    }))
  }

  return (
    <section className="settings-section" onKeyDown={handleKeyDown}>
      <header>
        <h2>Sơ đồ máy trạm</h2>
      </header>

      {!editable ? <InlineAlert tone="info">Chỉ quản trị viên được sửa sơ đồ máy trạm. Bạn đang xem ở chế độ chỉ đọc.</InlineAlert> : null}
      {error ? (
        <InlineAlert tone="danger">
          {error}
          {conflict ? (
            <>
              {' '}
              <Button type="button" variant="secondary" onClick={() => void reload()}>
                Tải lại sơ đồ mới nhất
              </Button>
            </>
          ) : null}
        </InlineAlert>
      ) : null}

      <div className="wsmap-editor__settings">
        <Switch
          label="Dùng sơ đồ tại thu ngân"
          description="Tắt: trang Máy trạm của thu ngân chỉ hiện lưới phẳng, không có nút chuyển sang sơ đồ. Sơ đồ đã vẽ vẫn được giữ lại, bật lên là dùng được ngay."
          checked={settings.cashier.enabled}
          disabled={!editable}
          onCheckedChange={(enabled) => commit((l) => updateSettings(l, (s) => ({ ...s, cashier: { ...s.cashier, enabled } })))}
        />
      </div>

      <div className="wsmap-editor__bar">
        <label>
          Số cột
          <input
            className="ds-input"
            type="number"
            min={minSize.cols}
            max={MAP_LIMITS.maxCols}
            value={draft.cols}
            disabled={!editable}
            onChange={(event) => commit((l) => resizeLayout(l, Number(event.target.value), l.rows))}
          />
        </label>
        <label>
          Số hàng
          <input
            className="ds-input"
            type="number"
            min={minSize.rows}
            max={MAP_LIMITS.maxRows}
            value={draft.rows}
            disabled={!editable}
            onChange={(event) => commit((l) => resizeLayout(l, l.cols, Number(event.target.value)))}
          />
        </label>
        {editable ? <span className="wsmap-editor__divider" role="separator" aria-orientation="vertical" /> : null}
        {editable ? (
          <div
            className="wsmap-editor__arrange"
            role="group"
            aria-label="Xếp tự động theo nhóm"
            title="Xóa sơ đồ hiện tại và xếp lại mọi máy: cùng nhóm sát nhau, các nhóm cách 2 ô, tên nhóm ở ô đầu, tường bao quanh sơ đồ và cách nhóm 1 ô. Số cột / hàng tự tính theo kiểu chọn."
          >
            <span>Xếp tự động theo nhóm</span>
            {(['landscape', 'portrait', 'square'] as const).map((shape) => (
              <Button
                key={shape}
                type="button"
                variant="secondary"
                disabled={saveMutation.isPending}
                icon={<span className="wsmap-shape" data-shape={shape} aria-hidden="true" />}
                onClick={() => handleArrange(shape)}
              >
                {ARRANGE_SHAPE_LABEL[shape]}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="wsmap-editor__bar-end">
          <MapZoomSlider value={zoomIndex} labels={ZOOM_LABELS} onChange={setZoomIndex} ariaLabel="Phóng to / thu nhỏ sơ đồ" />
          <Button
            type="button"
            variant="secondary"
            icon={<DownloadSimple size={18} weight="bold" aria-hidden="true" />}
            onClick={handleExport}
          >
            Xuất file
          </Button>
          {editable ? (
            <>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(event) => void handleImportFile(event)}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={saveMutation.isPending}
                icon={<UploadSimple size={18} weight="bold" aria-hidden="true" />}
                onClick={() => importInputRef.current?.click()}
              >
                Nhập từ file
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!dirty || saveMutation.isPending}
                onClick={() => void reload()}
              >
                Hoàn tác thay đổi
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={saveMutation.isPending}
                disabled={!dirty}
                icon={<FloppyDisk size={18} weight="bold" aria-hidden="true" />}
                onClick={handleSave}
              >
                Lưu sơ đồ
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {editable || dirty ? (
        <small className="wsmap-palette__hint wsmap-editor__status" role="status" aria-live="polite">
          {editable ? <span className={`wsmap-editor__tool-hint${tool.kind === 'select' ? '' : ' is-active'}`}>{toolHint}</span> : null}
          {dirty ? <span className="wsmap-editor__dirty">Có thay đổi chưa lưu.</span> : null}
        </small>
      ) : null}

      <div className="wsmap-editor">
        <div className="wsmap-editor__canvas" tabIndex={0} aria-label="Lưới sơ đồ máy trạm">
          <MapCanvas
            layout={canvasLayout}
            mode="edit"
            cell={`${cellPx}px`}
            selected={selected}
            previewShape={previewShape}
            selectedShape={selectedShape}
            shapesInteractive={shapesInteractive}
            shapesBusy={gesture !== null}
            onShapePointerDown={editable ? handleShapePointerDown : undefined}
            onShapeCornerPointerDown={editable ? (index, corner) => startRectResize(index, corner) : undefined}
            renderPc={(item) => <MapPcTile host={item.host} orphan={!knownHosts.has(hostKey(item.host))} />}
            onCellPointerDown={
              editable
                ? (c, r, shiftKey) => {
                    const activeTool = toolRef.current
                    if (activeTool.kind === 'rect') {
                      startRectDraw(c, r, activeTool.line)
                      return
                    }
                    if (shiftKey && applyWallRange(c, r)) return
                    setWallAnchor(null)
                    painting.current = true
                    applyTool(c, r, false)
                  }
                : undefined
            }
            onCellPointerEnter={
              editable
                ? (c, r) => {
                    if (gestureRef.current) {
                      moveGesture(c, r)
                      return
                    }
                    if (painting.current) applyTool(c, r, true)
                  }
                : undefined
            }
            onCellDrop={editable ? handleCellDrop : undefined}
            onRemove={editable ? handleRemove : undefined}
          />
        </div>

        {editable ? (
          <aside className="wsmap-editor__side" aria-label="Phần tử sơ đồ">
            {selectedRect && selectedShape !== null ? (
              <div className="wsmap-palette wsmap-shapeprops" aria-label="Thuộc tính khung">
                <h3>
                  Khung đang chọn <small className="wsmap-labelprops__hint">Esc để thoát</small>
                </h3>
                <p className="wsmap-shapeprops__size">
                  {rectSize(selectedRect).w} × {rectSize(selectedRect).h} ô
                  {rectSize(selectedRect).w === rectSize(selectedRect).h ? ' — khung vuông' : ''}
                </p>
                <div className="wsmap-shapeprops__lines" role="group" aria-label="Kiểu nét">
                  {(['solid', 'dashed'] as const).map((line) => (
                    <button
                      key={line}
                      type="button"
                      className={`wsmap-palette__item${selectedRect.line === line ? ' is-active' : ''}`}
                      aria-pressed={selectedRect.line === line}
                      onClick={() => commit((l) => setRectLine(l, selectedShape, line))}
                    >
                      <span className={`wsmap-rect-swatch wsmap-rect-swatch--${line}`} aria-hidden="true" />
                      {SHAPE_LINE_LABEL[line]}
                    </button>
                  ))}
                </div>
                <p className="wsmap-palette__hint">Kéo một trong 4 góc của khung để đổi cỡ.</p>
                <Button
                  type="button"
                  variant="secondary"
                  icon={<Trash size={16} weight="bold" aria-hidden="true" />}
                  onClick={() => {
                    if (commit((l) => removeRectAt(l, selectedShape))) setSelectedShape(null)
                  }}
                >
                  Xóa khung
                </Button>
              </div>
            ) : null}

            {selectedLabel ? (
              <div className="wsmap-palette wsmap-labelprops" aria-label="Thuộc tính nhãn">
                <h3>
                  Nhãn đang chọn <small className="wsmap-labelprops__hint">Esc để thoát</small>
                </h3>
                <label>
                  Nội dung
                  <input
                    ref={labelInputRef}
                    className="ds-input"
                    type="text"
                    value={selectedLabel.text}
                    placeholder="Gõ nội dung nhãn"
                    onChange={(event) => patchSelectedLabel({ text: event.target.value })}
                  />
                </label>
                <div className="wsmap-labelprops__row">
                  <label>
                    Phông chữ
                    <select
                      className="ds-select"
                      value={normalizeLabelFont(selectedLabel.font)}
                      onChange={(event) => patchSelectedLabel({ font: event.target.value as MapLabelFont })}
                    >
                      {LABEL_FONT_OPTIONS.map((option) => (
                        <option key={option.key} value={option.key} style={{ fontFamily: option.css }}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Cỡ chữ
                    <select
                      className="ds-select"
                      value={labelSize}
                      onChange={(event) => patchSelectedLabel({ size: Number(event.target.value) })}
                    >
                      {labelSizeOptions.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="wsmap-labelprops__rot">
                  <button
                    type="button"
                    className="wsmap-palette__item"
                    title="Xoay ngược chiều kim đồng hồ 90°"
                    aria-label="Xoay trái 90 độ"
                    onClick={() => patchSelectedLabel({ rot: labelRot - 90 })}
                  >
                    <ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" />
                    90°
                  </button>
                  <button
                    type="button"
                    className="wsmap-palette__item"
                    title="Xoay theo chiều kim đồng hồ 90°"
                    aria-label="Xoay phải 90 độ"
                    onClick={() => patchSelectedLabel({ rot: labelRot + 90 })}
                  >
                    <ArrowClockwise size={16} weight="bold" aria-hidden="true" />
                    90°
                  </button>
                </div>
                <div className="wsmap-labelprops__colors" role="group" aria-label="Màu chữ">
                  <button
                    type="button"
                    className={`wsmap-swatch wsmap-swatch--auto${selectedLabel.color ? '' : ' is-active'}`}
                    title="Theo giao diện (sáng / tối)"
                    aria-label="Màu theo giao diện"
                    aria-pressed={!selectedLabel.color}
                    onClick={() => patchSelectedLabel({ color: null })}
                  />
                  {LABEL_COLOR_PRESETS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`wsmap-swatch${selectedLabel.color === color ? ' is-active' : ''}`}
                      style={{ ['--wsmap-swatch' as string]: color }}
                      title={color}
                      aria-label={`Màu ${color}`}
                      aria-pressed={selectedLabel.color === color}
                      onClick={() => patchSelectedLabel({ color })}
                    />
                  ))}
                  <input
                    type="color"
                    className="wsmap-swatch-input"
                    title="Chọn màu khác"
                    aria-label="Chọn màu khác"
                    value={selectedLabel.color ?? '#111827'}
                    onChange={(event) => patchSelectedLabel({ color: event.target.value })}
                  />
                </div>
              </div>
            ) : null}

            <div className="wsmap-palette">
              <h3>Máy trạm chưa xếp ({unplaced.length})</h3>
              {unplaced.length === 0 ? (
                <p className="wsmap-palette__hint">Mọi máy trạm đã có trên sơ đồ.</p>
              ) : (
                <>
                  <p className="wsmap-palette__hint">
                    Chọn máy hoặc nhóm rồi bấm kéo thả vào ô
                  </p>
                  {unplacedGroups.map((group) => {
                    const groupKey = `group:${group.id}`
                    const collapsed = !expandedGroups.has(groupKey)
                    const gridId = `wsmap-palette-group-${group.id}`
                    return (
                      <div key={group.id} className="wsmap-palette__group">
                        <div className="wsmap-palette__group-row">
                          <button
                            type="button"
                            draggable
                            className={`wsmap-palette__group-head${activeKey === groupKey ? ' is-active' : ''}`}
                            title={`Đặt cả ${group.hosts.length} máy của nhóm — bấm rồi chọn ô, hoặc kéo thả vào ô`}
                            onClick={() => pickTool({ kind: 'group', groupId: group.id }, groupKey)}
                            onDragStart={(event) => writeDragPayload(event, { kind: 'group', hosts: group.hosts })}
                          >
                            <DotsSixVertical size={14} weight="bold" aria-hidden="true" />
                            <span>{group.name}</span>
                            <small>{group.hosts.length} máy</small>
                          </button>
                          <button
                            type="button"
                            className="wsmap-palette__group-toggle"
                            aria-expanded={!collapsed}
                            aria-controls={gridId}
                            aria-label={`${collapsed ? 'Mở rộng' : 'Thu gọn'} nhóm ${group.name}`}
                            title={collapsed ? 'Mở rộng' : 'Thu gọn'}
                            onClick={() => toggleGroupExpanded(groupKey)}
                          >
                            {collapsed ? (
                              <CaretRight size={14} weight="bold" aria-hidden="true" />
                            ) : (
                              <CaretDown size={14} weight="bold" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        {collapsed ? null : (
                          <div id={gridId} className="wsmap-palette__grid">
                            {group.hosts.map((host) => (
                              <button
                                key={host}
                                type="button"
                                draggable
                                className={`wsmap-palette__item${activeKey === `pc:${host}` ? ' is-active' : ''}`}
                                onClick={() => pickTool({ kind: 'pc', host }, `pc:${host}`)}
                                onDragStart={(event) => writeDragPayload(event, { kind: 'pc', host })}
                              >
                                {host}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </>
              )}
              {orphans.length > 0 ? (
                <>
                  <InlineAlert tone="warning">
                    {orphans.length} máy trên sơ đồ không còn trong danh sách máy trạm (viền đỏ nét đứt).
                  </InlineAlert>
                  <Button type="button" variant="secondary" onClick={removeOrphans}>
                    Gỡ khỏi sơ đồ
                  </Button>
                </>
              ) : null}
            </div>

            {DECOR_GROUP_ORDER.map((group) => (
              <div key={group} className="wsmap-palette">
                <h3>{DECOR_GROUP_LABEL[group]}</h3>
                <div className="wsmap-palette__grid">
                  {DECOR_DEFS.filter((def) => def.group === group).map((def) => (
                    <button
                      key={def.type}
                      type="button"
                      draggable
                      className={`wsmap-palette__item${activeKey === `decor:${def.type}` ? ' is-active' : ''}`}
                      title={
                        def.type === 'wall_h' || def.type === 'wall_v'
                          ? `${def.label} — giữ chuột và rê qua nhiều ô để vẽ liền một đoạn, hoặc Shift+bấm ô đầu rồi Shift+bấm ô cuối để đặt cả đoạn`
                          : isWallPiece(def.type)
                            ? def.label
                            : undefined
                      }
                      aria-label={isWallPiece(def.type) || def.type === 'wall_h' || def.type === 'wall_v' ? def.label : undefined}
                      onClick={() => pickTool({ kind: 'decor', type: def.type }, `decor:${def.type}`)}
                      onDragStart={(event) => writeDragPayload(event, { kind: 'decor', type: def.type })}
                    >
                      {isWallPiece(def.type) ? (
                        <span style={{ display: 'inline-flex', width: 24, height: 24, ['--wsmap-cell' as string]: '34px' }}>
                          <MapDecorGlyph type={def.type} />
                        </span>
                      ) : def.type === 'wall_h' ? (
                        <span className="wsmap-wall-swatch" aria-hidden="true" />
                      ) : def.type === 'wall_v' ? (
                        <span className="wsmap-wall-swatch wsmap-wall-swatch--v" aria-hidden="true" />
                      ) : (
                        <span style={{ display: 'inline-flex', width: 18, height: 18, ['--wsmap-cell' as string]: '30px' }}>
                          <MapDecorGlyph type={def.type} />
                        </span>
                      )}
                      {/* Tường (thẳng, L, T) chỉ hiện hình — tên nằm ở tooltip / aria-label */}
                      {isWallPiece(def.type) || def.type === 'wall_h' || def.type === 'wall_v' ? null : def.label}
                    </button>
                  ))}
                  {group === 'structure' ? (
                    <button
                      type="button"
                      draggable
                      className={`wsmap-palette__item${activeKey === 'label' ? ' is-active' : ''}`}
                      title="Chữ tự gõ: bấm rồi chọn ô (hoặc kéo thả vào ô), sau đó đổi nội dung, phông, cỡ và màu ở bảng thuộc tính"
                      onClick={() => pickTool({ kind: 'label' }, 'label')}
                      onDragStart={(event) => writeDragPayload(event, { kind: 'label' })}
                    >
                      <TextT size={16} weight="bold" aria-hidden="true" />
                      Nhãn
                    </button>
                  ) : null}
                  {group === 'structure'
                    ? (['solid', 'dashed'] as const).map((line) => (
                        <button
                          key={line}
                          type="button"
                          className={`wsmap-palette__item${activeKey === `rect:${line}` ? ' is-active' : ''}`}
                          title={`Khung chữ nhật / vuông ${SHAPE_LINE_LABEL[line].toLowerCase()}: bấm rồi nhấn giữ ở ô góc thứ nhất, kéo tới ô góc đối diện và thả chuột. Sau đó kéo 4 góc để đổi cỡ.`}
                          onClick={() => pickTool({ kind: 'rect', line }, `rect:${line}`)}
                        >
                          {line === 'solid' ? (
                            <Rectangle size={16} weight="bold" aria-hidden="true" />
                          ) : (
                            <RectangleDashed size={16} weight="bold" aria-hidden="true" />
                          )}
                          Khung {SHAPE_LINE_LABEL[line].toLowerCase()}
                        </button>
                      ))
                    : null}
                </div>
              </div>
            ))}

            <div className="wsmap-palette">
              <h3>Công cụ</h3>
              <div className="wsmap-palette__grid">
                <button
                  type="button"
                  className={`wsmap-palette__item wsmap-palette__item--danger${tool.kind === 'erase' ? ' is-active' : ''}`}
                  onClick={() => pickTool({ kind: 'erase' }, 'erase')}
                >
                  <Eraser size={16} weight="bold" aria-hidden="true" />
                  Xóa
                </button>
                <button
                  type="button"
                  className="wsmap-palette__item wsmap-palette__item--danger"
                  disabled={draft.items.length === 0 && shapes.length === 0}
                  title="Xóa mọi máy, tường, đồ vật, nhãn và khung trên sơ đồ (giữ số cột / hàng). Chưa lưu cho tới khi bấm Lưu sơ đồ."
                  onClick={askClearAll}
                >
                  <Trash size={16} weight="bold" aria-hidden="true" />
                  Xóa tất cả
                </button>
              </div>
              <p className="wsmap-palette__hint">
                <Wall size={12} aria-hidden="true" /> Không chọn gì: bấm một phần tử để chọn (hiện nút ✕), bấm ô trống để dời nó tới
                đó, hoặc kéo-thả. Phím Esc bỏ chọn, Delete xóa phần tử đang chọn. Đồ vật chỉ là dấu mốc, không có trạng thái.
              </p>
            </div>
          </aside>
        ) : null}
      </div>

      <Dialog
        open={arrangeConfirm !== null}
        title={arrangeConfirm ? `Xếp tự động kiểu ${ARRANGE_SHAPE_LABEL[arrangeConfirm.shape]}` : 'Xếp tự động'}
        description="Sơ đồ hiện tại sẽ bị xóa toàn bộ và xếp lại từ đầu."
        size="sm"
        onClose={() => setArrangeConfirm(null)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setArrangeConfirm(null)}>
              Hủy
            </Button>
            <Button type="button" variant="danger" onClick={() => arrangeConfirm && applyArrange(arrangeConfirm)}>
              Xóa và xếp lại
            </Button>
          </>
        }
      >
        {arrangeConfirm ? (
          <div className="wsmap-confirm">
            <p>Sẽ xóa:</p>
            <ul>
              <li>
                <strong>{arrangeConfirm.pcCount}</strong> máy trên sơ đồ
              </li>
              <li>
                <strong>{arrangeConfirm.otherCount}</strong> tường / đồ vật / nhãn / khung
              </li>
            </ul>
            <p>Sau đó xếp lại:</p>
            <ul>
              <li>
                <strong>{arrangeConfirm.pcs}</strong> máy theo <strong>{arrangeConfirm.groups}</strong> nhóm
              </li>
              <li>
                Lưới <strong>{arrangeConfirm.layout.cols}</strong> cột × <strong>{arrangeConfirm.layout.rows}</strong> hàng
              </li>
            </ul>
            <InlineAlert tone="warning">
              Chưa lưu lên máy chủ cho tới khi bấm "Lưu sơ đồ". Bấm "Hoàn tác thay đổi" để quay về bản đã lưu.
            </InlineAlert>
          </div>
        ) : null}
      </Dialog>
      <Dialog
        open={clearAllConfirm !== null}
        title="Xóa tất cả trên sơ đồ"
        description="Sơ đồ đang sửa sẽ được làm trống hoàn toàn."
        size="sm"
        onClose={() => setClearAllConfirm(null)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setClearAllConfirm(null)}>
              Hủy
            </Button>
            <Button type="button" variant="danger" onClick={applyClearAll}>
              Xóa tất cả
            </Button>
          </>
        }
      >
        {clearAllConfirm ? (
          <div className="wsmap-confirm">
            <p>Sẽ xóa:</p>
            <ul>
              <li>
                <strong>{clearAllConfirm.pcCount}</strong> máy trên sơ đồ
              </li>
              <li>
                <strong>{clearAllConfirm.otherCount}</strong> tường / đồ vật / nhãn / khung
              </li>
            </ul>
            <InlineAlert tone="warning">
              Chưa lưu lên máy chủ cho tới khi bấm "Lưu sơ đồ". Bấm "Hoàn tác thay đổi" để quay về bản đã lưu.
            </InlineAlert>
          </div>
        ) : null}
      </Dialog>
    </section>
  )
}
