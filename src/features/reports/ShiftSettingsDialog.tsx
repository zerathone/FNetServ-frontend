import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowCounterClockwise, Plus, TrashSimple } from '@phosphor-icons/react'
import { ApiError, isForbiddenError } from '../../api/client'
import { REPORT_SHIFTS_QUERY_KEY, updateReportShifts } from '../../api/hourlyHeatmap'
import { Button, Dialog, IconButton, InlineAlert, Select } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import {
  DEFAULT_SHIFTS,
  MAX_SHIFTS,
  MAX_SHIFT_NAME,
  describeShiftSaveError,
  shiftIndexOfHour,
  validateShiftConfig,
  type ShiftConfig,
  type ShiftSaveErrorInfo,
} from './hourlyHeatmapModel'

type Row = { id: number; name: string; start: number }

const HOURS = Array.from({ length: 24 }, (_, h) => h)

const toRows = (cfg: ShiftConfig, nextId: { current: number }): Row[] =>
  cfg.s.map((start, i) => ({ id: nextId.current++, name: cfg.n[i] ?? '', start }))

const toCfg = (rows: Row[]): ShiftConfig => ({ s: rows.map((r) => r.start), n: rows.map((r) => r.name.trim()) })

const sameCfg = (a: ShiftConfig, b: ShiftConfig) =>
  a.s.length === b.s.length && a.s.every((v, i) => v === b.s[i]) && a.n.every((v, i) => v.trim() === (b.n[i] ?? '').trim())

function errorInfo(err: unknown): ShiftSaveErrorInfo {
  // Thiếu quyền (RbacDeniedError / 403 / "forbidden" của ensureAdminOrLoopback) KHÔNG phải mất kết nối.
  if (isForbiddenError(err)) return { fromServer: true, forbidden: true, message: err instanceof Error ? err.message : undefined }
  if (err instanceof ApiError) {
    return { fromServer: true, message: err.message, code: err.code, httpStatus: err.httpStatus, details: err.details }
  }
  return { fromServer: false }
}

type Props = {
  open: boolean
  /** Khung ca đang lưu trên server (nguồn để khởi tạo bản nháp mỗi lần mở). */
  current: ShiftConfig
  onClose: () => void
}

/**
 * Hộp "Thiết lập ca" (admin): chỉnh tối đa 5 ca rồi `PUT /settings/report-shifts`. Bản nháp sống trong component con chỉ
 * được dựng khi mở ⇒ mỗi lần mở bắt đầu từ khung ca đang lưu; lưu lỗi thì giữ nguyên bản nháp + hộp thoại.
 * Focus trap / Esc / trả focus về nút bánh răng do `Dialog` của design-system đảm nhiệm.
 */
export function ShiftSettingsDialog({ open, current, onClose }: Props) {
  if (!open) return null
  return <ShiftSettingsForm current={current} onClose={onClose} />
}

function ShiftSettingsForm({ current, onClose }: Omit<Props, 'open'>) {
  const queryClient = useQueryClient()
  const nextId = useRef(0)
  const [rows, setRows] = useState<Row[]>(() => toRows(current, nextId))
  const [serverError, setServerError] = useState('')
  const uid = useId()
  const firstNameRef = useRef<HTMLInputElement>(null)

  // Dialog dùng chung không đặt focus ban đầu (Tab sẽ đi ra trang phía sau) ⇒ tự đưa focus vào ô tên ca đầu khi mở.
  // Effect của Dialog (con) chạy trước nên nó đã ghi nhớ nút bánh răng để trả focus khi đóng.
  useEffect(() => {
    firstNameRef.current?.focus()
  }, [])

  const mutation = useMutation({
    mutationFn: updateReportShifts,
    onSuccess: (data) => {
      // Đọc lại sau ghi: dùng đúng kết quả server trả về làm cache ⇒ bảng tính lại ngay, không gọi /rptv2.
      queryClient.setQueryData(REPORT_SHIFTS_QUERY_KEY, data)
      pushToast('Đã lưu khung ca báo cáo.', 'success')
      onClose()
    },
    onError: (err: unknown) => setServerError(describeShiftSaveError(errorInfo(err))),
  })
  const saving = mutation.isPending

  const cfg = useMemo(() => toCfg(rows), [rows])
  const error = useMemo(() => validateShiftConfig(cfg), [cfg])
  const dirty = !sameCfg(cfg, current)

  // Lỗi từng dòng: tên (cùng luật server, kiểm trên cấu hình 1 ca giả) và mốc giờ sai thứ tự/trùng.
  const nameErrors = useMemo(() => rows.map((r) => validateShiftConfig({ s: [0], n: [r.name] })), [rows])
  const orderBad = useMemo(() => {
    const first = rows[0]?.start ?? 0
    let prev = 0
    return rows.map((r, i) => {
      if (i === 0) return false
      const d = (((r.start - first) % 24) + 24) % 24
      const bad = d <= prev
      if (!bad) prev = d
      return bad
    })
  }, [rows])

  const edit = (fn: (prev: Row[]) => Row[]) => {
    setServerError('')
    setRows(fn)
  }

  const save = () => {
    if (saving || error !== null || !dirty) return
    setServerError('')
    mutation.mutate(cfg)
  }

  const requestClose = () => {
    if (saving) return // đang gửi: không đóng giữa chừng
    onClose()
  }

  const k = rows.length
  const endLabel = (i: number) => (k === 1 ? 'Cả ngày' : `${rows[(i + 1) % k].start}h`)

  // Thanh xem trước 24 giờ: chỉ vẽ khi cấu hình hợp lệ (chỉ số ca chỉ có nghĩa khi đã hợp lệ).
  const preview = useMemo(() => {
    if (error !== null) return null
    const first = cfg.s[0]
    const hours = Array.from({ length: 24 }, (_, i) => (first + i) % 24)
    const idx = hours.map((h) => shiftIndexOfHour(cfg, h))
    const segs: { si: number; len: number }[] = []
    idx.forEach((si) => {
      const last = segs[segs.length - 1]
      if (last && last.si === si) last.len += 1
      else segs.push({ si, len: 1 })
    })
    return { hours, idx, segs }
  }, [cfg, error])

  return (
    <Dialog
      open
      size="lg"
      title="Thiết lập ca"
      description="Khung ca dùng chung cho mọi quản lý và mọi máy; áp dụng cho Bản đồ nhiệt theo giờ."
      onClose={requestClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => edit(() => toRows(DEFAULT_SHIFTS, nextId))} disabled={saving} icon={<ArrowCounterClockwise size={18} weight="bold" aria-hidden="true" />}>
            Khôi phục mặc định
          </Button>
          <span className="hmap-shifts__spacer" />
          <Button variant="outline" onClick={requestClose} disabled={saving}>
            Hủy
          </Button>
          <Button variant="primary" onClick={save} loading={saving} disabled={error !== null || !dirty}>
            Lưu
          </Button>
        </>
      }
    >
      <div className="hmap-shifts">
        <ol className="hmap-shifts__list" aria-label="Danh sách ca">
          {rows.map((row, i) => {
            const nameId = `${uid}-n${i}`
            const startId = `${uid}-s${i}`
            const nameErr = nameErrors[i]
            const len = [...row.name.trim()].length
            return (
              <li key={row.id} className="hmap-shifts__row">
                <span className={`hmap-shifts__badge hmap-swatch-${i % 5}`} aria-hidden="true">
                  {i + 1}
                </span>
                <div className="hmap-shifts__field hmap-shifts__field--name">
                  <label className="ds-field__label" htmlFor={nameId}>
                    Tên ca {i + 1}
                  </label>
                  <input
                    id={nameId}
                    ref={i === 0 ? firstNameRef : undefined}
                    className="ds-input"
                    value={row.name}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={nameErr !== null}
                    aria-describedby={`${nameId}-hint`}
                    onChange={(event) => edit((prev) => prev.map((r) => (r.id === row.id ? { ...r, name: event.target.value } : r)))}
                    onKeyDown={(event) => {
                      // Enter ở ô tên = Lưu (chỉ khi hợp lệ và đã đổi; save() tự chặn các trường hợp còn lại).
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        save()
                      }
                    }}
                  />
                  <div id={`${nameId}-hint`} className="hmap-shifts__hint">
                    <span className={nameErr ? 'is-error' : undefined}>{nameErr ?? ' '}</span>
                    <span className={len > MAX_SHIFT_NAME ? 'is-error' : undefined}>
                      {len}/{MAX_SHIFT_NAME}
                    </span>
                  </div>
                </div>
                <div className="hmap-shifts__field hmap-shifts__field--time">
                  <label className="ds-field__label" id={`${startId}-l`} htmlFor={startId}>
                    Bắt đầu
                  </label>
                  <Select
                    id={startId}
                    value={row.start}
                    aria-labelledby={`${startId}-l`}
                    aria-invalid={orderBad[i]}
                    onChange={(event) => edit((prev) => prev.map((r) => (r.id === row.id ? { ...r, start: Number(event.target.value) } : r)))}
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {h}h
                      </option>
                    ))}
                  </Select>
                  {orderBad[i] ? <span className="hmap-shifts__hint is-error">Sai thứ tự hoặc trùng giờ</span> : <span className="hmap-shifts__hint"> </span>}
                </div>
                <div className="hmap-shifts__field hmap-shifts__field--end">
                  <span className="ds-field__label">Kết thúc</span>
                  <span className="hmap-shifts__end" title="Tự suy ra từ giờ bắt đầu của ca kế tiếp (ca cuối nối vòng về ca đầu)">
                    {endLabel(i)}
                  </span>
                </div>
                <IconButton
                  label={`Xóa ca ${i + 1}`}
                  icon={<TrashSimple size={18} weight="bold" />}
                  variant="ghost"
                  disabled={k <= 1 || saving}
                  onClick={() => edit((prev) => prev.filter((r) => r.id !== row.id))}
                />
              </li>
            )
          })}
        </ol>

        <div className="hmap-shifts__add">
          <Button
            variant="outline"
            disabled={k >= MAX_SHIFTS || saving}
            icon={<Plus size={18} weight="bold" aria-hidden="true" />}
            onClick={() =>
              edit((prev) => {
                // Gợi ý giờ bắt đầu = 1 giờ sau ca cuối để bản nháp mới thường đã hợp lệ.
                const last = prev[prev.length - 1]
                return [...prev, { id: nextId.current++, name: `Ca ${prev.length + 1}`, start: ((last?.start ?? 0) + 1) % 24 }]
              })
            }
          >
            Thêm ca
          </Button>
          <span className="hmap-shifts__hint">
            Tối đa {MAX_SHIFTS} ca · Ca đầu quyết định điểm bắt đầu của 24 giờ · tên không chứa dấu " hoặc \ và không có biểu tượng cảm xúc
          </span>
        </div>

        <div className="hmap-shifts__preview" aria-label="Xem trước 24 giờ">
          <div className="ds-field__label">Xem trước 24 giờ</div>
          {preview ? (
            <>
              <div className="hmap-strip" role="img" aria-label={`24 giờ chia thành ${k} ca: ${cfg.n.map((n, i) => `${n} từ ${cfg.s[i]}h đến ${endLabel(i)}`).join('; ')}`}>
                {preview.hours.map((h, i) => (
                  <span key={h} className={`hmap-strip__cell hmap-swatch-${preview.idx[i] % 5}`}>
                    {h}
                  </span>
                ))}
              </div>
              <div className="hmap-strip hmap-strip--labels" aria-hidden="true">
                {preview.segs.map((seg, i) => (
                  <span key={i} className={`hmap-strip__label hmap-swatch-${seg.si % 5}`} style={{ gridColumn: `span ${seg.len}` }} title={cfg.n[seg.si]}>
                    {seg.len >= 2 ? cfg.n[seg.si] : ''}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <div className="hmap-strip__invalid">Chưa hợp lệ — sửa các lỗi bên trên để xem trước.</div>
          )}
        </div>

        {error !== null ? <InlineAlert tone="warning">{error}</InlineAlert> : null}
        {serverError ? <InlineAlert tone="danger">{serverError}</InlineAlert> : null}
      </div>
    </Dialog>
  )
}
