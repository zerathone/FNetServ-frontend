import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowCounterClockwise, CaretDown, CaretUp, PencilSimple, Plus, Prohibit } from '@phosphor-icons/react'
import { saveLabel, setLabelActive, type LabelGroup, type LabelItem } from '../../api/labels'
import {
  Button,
  ConfirmAction,
  Dialog,
  IconButton,
  InlineAlert,
  StateView,
  StatusBadge,
  Switch,
} from '../../design-system/components'
import { pushToast } from '../../store/toast'
import {
  LABEL_COLORS,
  draftFromGroup,
  draftFromItem,
  describeLabelError,
  groupMoveBody,
  groupSaveBody,
  groupsFor,
  isLabelsUnavailable,
  itemMoveBody,
  itemSaveBody,
  labelFlag,
  nextSortOrder,
  normalizeLabelCode,
  planSortMove,
  selectModeLabel,
  validateLabelDraft,
  type LabelDraft,
} from './labelsModel'
import { useLabelCatalog } from './useLabels'
import './labels.css'

type Props = {
  /** 1 = nhãn hội viên (đợt này chỉ dùng 1); 2 = nhóm lựa chọn món (chưa dựng UI). */
  appliesTo: number
  /** Quyền quản trị danh mục (tab Nhãn hội viên của trang Nhóm người dùng chỉ hiện cho admin). */
  canEdit: boolean
  /** Cho thêm nhóm mới. Nhãn hội viên chỉ có nhóm "Nguồn khách" nên mặc định tắt. */
  allowAddGroup?: boolean
}

type Editing =
  | { kind: 'group'; group: LabelGroup | null }
  | { kind: 'item'; parent: LabelGroup; item: LabelItem | null }

type Toggling = { labelId: number; name: string; isGroup: boolean }

function ColorSwatch({ color, name }: { color: string; name?: string }) {
  if (!color) return <span className="label-swatch label-swatch--none" aria-hidden="true" />
  return <span className="label-swatch" style={{ background: color }} title={name ?? color} aria-hidden="true" />
}

export function LabelCatalogPanel({ appliesTo, canEdit, allowAddGroup = false }: Props) {
  const queryClient = useQueryClient()
  const [showInactive, setShowInactive] = useState(false)
  const catalog = useLabelCatalog(showInactive)
  const groups = useMemo(
    () => groupsFor(catalog.data?.groups ?? [], appliesTo, showInactive),
    [catalog.data, appliesTo, showInactive],
  )
  const [editing, setEditing] = useState<Editing | null>(null)
  const [draft, setDraft] = useState<LabelDraft>(() => draftFromGroup(null))
  const [toggling, setToggling] = useState<Toggling | null>(null)
  const [movedId, setMovedId] = useState<number | null>(null)

  useEffect(() => {
    if (movedId === null) return
    const timer = window.setTimeout(() => setMovedId(null), 2500)
    return () => window.clearTimeout(timer)
  }, [movedId])

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['labels'] })

  const isNew = editing ? (editing.kind === 'group' ? editing.group === null : editing.item === null) : false
  const subject = editing?.kind === 'group' ? 'nhóm' : 'nhãn'
  const problem = editing ? validateLabelDraft(draft, isNew, subject) : null

  const startGroup = (group: LabelGroup | null) => {
    setDraft(draftFromGroup(group))
    setEditing({ kind: 'group', group })
  }
  const startItem = (parent: LabelGroup, item: LabelItem | null) => {
    setDraft(draftFromItem(item))
    setEditing({ kind: 'item', parent, item })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error('Không có mục đang sửa.')
      if (editing.kind === 'group') {
        return saveLabel(groupSaveBody(draft, editing.group, appliesTo, nextSortOrder(groups)))
      }
      return saveLabel(itemSaveBody(draft, editing.item, editing.parent.labelId, nextSortOrder(editing.parent.labels)))
    },
    onSuccess: (result) => {
      pushToast(result.created ? 'Đã thêm.' : 'Đã lưu.', 'success')
      setEditing(null)
      void invalidate()
    },
    onError: (error) => pushToast(describeLabelError(error), 'error'),
  })

  const moveMutation = useMutation({
    mutationFn: async (move: { kind: 'group' | 'item'; parent?: LabelGroup; id: number; direction: -1 | 1 }) => {
      if (move.kind === 'group') {
        const updates = planSortMove(groups, move.id, move.direction)
        await Promise.all(
          updates.map((update) => {
            const group = groups.find((entry) => entry.labelId === update.labelId)
            return group ? saveLabel(groupMoveBody(group, update.sortOrder)) : Promise.resolve(null)
          }),
        )
        return
      }
      const parent = move.parent
      if (!parent) return
      const updates = planSortMove(parent.labels, move.id, move.direction)
      await Promise.all(
        updates.map((update) => {
          const item = parent.labels.find((entry) => entry.labelId === update.labelId)
          return item ? saveLabel(itemMoveBody(item, update.sortOrder)) : Promise.resolve(null)
        }),
      )
    },
    onMutate: (move) => setMovedId(move.id),
    onError: (error) => pushToast(describeLabelError(error), 'error'),
    // Thành công hay lỗi một phần đều tải lại để danh sách khớp server.
    onSettled: () => void invalidate(),
  })

  const activeMutation = useMutation({
    mutationFn: (body: { labelId: number; active: 0 | 1 }) => setLabelActive(body),
    onSuccess: (_result, body) => {
      pushToast(body.active ? 'Đã dùng lại.' : 'Đã ngừng dùng.', 'success')
      setToggling(null)
      void invalidate()
    },
    onError: (error) => {
      setToggling(null)
      pushToast(describeLabelError(error), 'error')
    },
  })

  const busy = moveMutation.isPending

  // Nút icon (có tooltip + aria-label) cho gọn hàng; nội dung nhãn vẫn đủ chữ trong tooltip.
  const renderToggle = (entry: LabelGroup | LabelItem, isGroup: boolean) => {
    if (labelFlag(entry.isSystem)) return null
    return labelFlag(entry.active) ? (
      <IconButton
        type="button"
        label={`Ngừng dùng ${isGroup ? 'nhóm' : 'nhãn'} ${entry.name}`}
        icon={<Prohibit size={16} weight="bold" aria-hidden="true" />}
        variant="danger-outline"
        noRight={!canEdit}
        onClick={() => setToggling({ labelId: entry.labelId, name: entry.name, isGroup })}
      />
    ) : (
      <IconButton
        type="button"
        label={`Dùng lại ${isGroup ? 'nhóm' : 'nhãn'} ${entry.name}`}
        icon={<ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" />}
        variant="outline"
        noRight={!canEdit}
        loading={activeMutation.isPending && activeMutation.variables?.labelId === entry.labelId}
        onClick={() => activeMutation.mutate({ labelId: entry.labelId, active: 1 })}
      />
    )
  }

  return (
    <div className="label-panel">
      <div className="label-panel__toolbar">
        <span title="Nhãn đã ngừng dùng vẫn giữ nguyên dữ liệu cũ của hội viên, chỉ không còn để chọn mới. Bật để xem và dùng lại.">
          <Switch checked={showInactive} onCheckedChange={setShowInactive} label="Hiện cả nhãn đã ngừng dùng" />
        </span>
        {allowAddGroup ? (
          <Button
            type="button"
            variant="primary"
            icon={<Plus size={16} weight="bold" aria-hidden="true" />}
            noRight={!canEdit}
            onClick={() => startGroup(null)}
          >
            Thêm nhóm
          </Button>
        ) : null}
      </div>

      {catalog.isLoading ? (
        <p className="label-muted">Đang tải…</p>
      ) : catalog.isError ? (
        <StateView
          title={isLabelsUnavailable(catalog.error) ? 'Máy chủ chưa hỗ trợ nhãn' : 'Không tải được danh mục nhãn'}
          description={describeLabelError(catalog.error)}
          action={
            isLabelsUnavailable(catalog.error) ? undefined : (
              <Button onClick={() => void catalog.refetch()}>Thử lại</Button>
            )
          }
        />
      ) : groups.length === 0 ? (
        <StateView title="Chưa có nhóm nhãn nào" />
      ) : (
        groups.map((group, groupIndex) => (
          <section
            key={group.labelId}
            className={`label-group${labelFlag(group.active) ? '' : ' is-off'}${group.labelId === movedId ? ' is-moved' : ''}`}
            aria-label={`Nhóm ${group.name}`}
          >
            <header className="label-group__head">
              <div className="label-group__title">
                <ColorSwatch color={group.color} />
                <strong>{group.name}</strong>
                <small className="label-muted">{group.code}</small>
                <StatusBadge tone="info" dot={false}>{selectModeLabel(group.selectMode)}</StatusBadge>
                {labelFlag(group.isRequired) ? <StatusBadge tone="warning" dot={false}>Bắt buộc</StatusBadge> : null}
                {labelFlag(group.isSystem) ? <StatusBadge tone="neutral" dot={false}>Hệ thống</StatusBadge> : null}
                {!labelFlag(group.active) ? <StatusBadge tone="neutral" dot={false}>Đã tắt</StatusBadge> : null}
              </div>
              <div className="label-actions">
                {groups.length > 1 ? (
                  <>
                    <IconButton
                      type="button"
                      label={`Chuyển nhóm ${group.name} lên`}
                      icon={<CaretUp size={16} weight="bold" aria-hidden="true" />}
                      variant="secondary"
                      disabled={groupIndex === 0 || busy}
                      noRight={!canEdit}
                      onClick={() => moveMutation.mutate({ kind: 'group', id: group.labelId, direction: -1 })}
                    />
                    <IconButton
                      type="button"
                      label={`Chuyển nhóm ${group.name} xuống`}
                      icon={<CaretDown size={16} weight="bold" aria-hidden="true" />}
                      variant="secondary"
                      disabled={groupIndex === groups.length - 1 || busy}
                      noRight={!canEdit}
                      onClick={() => moveMutation.mutate({ kind: 'group', id: group.labelId, direction: 1 })}
                    />
                  </>
                ) : null}
                <IconButton
                  type="button"
                  label={`Sửa nhóm ${group.name}`}
                  icon={<PencilSimple size={16} weight="bold" aria-hidden="true" />}
                  variant="outline"
                  noRight={!canEdit}
                  onClick={() => startGroup(group)}
                />
                {renderToggle(group, true)}
                <Button
                  type="button"
                  variant="primary"
                  icon={<Plus size={16} weight="bold" aria-hidden="true" />}
                  disabled={!labelFlag(group.active)}
                  noRight={!canEdit}
                  onClick={() => startItem(group, null)}
                >
                  Thêm nhãn
                </Button>
              </div>
              {group.description ? <p className="label-group__desc">{group.description}</p> : null}
            </header>

            {group.labels.length === 0 ? (
              <p className="label-muted label-group__empty">Nhóm chưa có nhãn nào.</p>
            ) : (
              <div className="label-table-wrap">
                <table className="label-table">
                  <thead>
                    <tr>
                      <th>Nhãn</th>
                      <th>Mô tả</th>
                      <th aria-label="Thao tác" />
                    </tr>
                  </thead>
                  <tbody>
                    {group.labels.map((item, index) => (
                      <tr
                        key={item.labelId}
                        className={`${labelFlag(item.active) ? '' : 'is-off '}${item.labelId === movedId ? 'is-moved' : ''}`.trim()}
                      >
                        <td>
                          {/* Mã + trạng thái gộp vào ô tên: chỉ hiện huy hiệu khi khác mặc định (đã tắt / hệ thống). */}
                          <span className="label-name">
                            <ColorSwatch color={item.color} />
                            <strong>{item.name}</strong>
                            <code className="label-code">{item.code}</code>
                            {!labelFlag(item.active) ? <StatusBadge tone="neutral" dot={false}>Đã tắt</StatusBadge> : null}
                            {labelFlag(item.isSystem) ? <StatusBadge tone="neutral" dot={false}>Hệ thống</StatusBadge> : null}
                          </span>
                        </td>
                        <td className="label-table__desc">{item.description || '—'}</td>
                        <td className="label-table__actions">
                          <IconButton
                            type="button"
                            label={`Chuyển nhãn ${item.name} lên`}
                            icon={<CaretUp size={16} weight="bold" aria-hidden="true" />}
                            variant="secondary"
                            disabled={index === 0 || busy}
                            noRight={!canEdit}
                            onClick={() => moveMutation.mutate({ kind: 'item', parent: group, id: item.labelId, direction: -1 })}
                          />
                          <IconButton
                            type="button"
                            label={`Chuyển nhãn ${item.name} xuống`}
                            icon={<CaretDown size={16} weight="bold" aria-hidden="true" />}
                            variant="secondary"
                            disabled={index === group.labels.length - 1 || busy}
                            noRight={!canEdit}
                            onClick={() => moveMutation.mutate({ kind: 'item', parent: group, id: item.labelId, direction: 1 })}
                          />
                          <IconButton
                            type="button"
                            label={`Sửa nhãn ${item.name}`}
                            icon={<PencilSimple size={16} weight="bold" aria-hidden="true" />}
                            variant="outline"
                            noRight={!canEdit}
                            onClick={() => startItem(group, item)}
                          />
                          {renderToggle(item, false)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))
      )}

      <Dialog
        open={editing !== null}
        title={
          editing?.kind === 'group'
            ? editing.group
              ? `Sửa nhóm ${editing.group.name}`
              : 'Thêm nhóm'
            : editing?.item
              ? `Sửa nhãn ${editing.item.name}`
              : `Thêm nhãn vào nhóm ${editing?.parent.name ?? ''}`
        }
        size="md"
        onClose={saveMutation.isPending ? () => undefined : () => setEditing(null)}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={saveMutation.isPending} onClick={() => setEditing(null)}>
              Hủy
            </Button>
            <Button
              type="submit"
              form="label-edit-form"
              variant="primary"
              loading={saveMutation.isPending}
              disabled={problem !== null}
            >
              Lưu
            </Button>
          </>
        }
      >
        <form
          id="label-edit-form"
          className="label-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!problem) saveMutation.mutate()
          }}
        >
          <label className="ds-field">
            <span className="ds-field__label">Mã</span>
            <input
              className="ds-input"
              value={draft.code}
              maxLength={30}
              readOnly={!isNew}
              autoComplete="off"
              aria-describedby="label-code-hint"
              onChange={(event) => setDraft({ ...draft, code: normalizeLabelCode(event.target.value) })}
            />
            <span id="label-code-hint" className="ds-field__hint">
              {isNew
                ? 'Chữ hoa, số và dấu gạch dưới, tối đa 30 ký tự. Không đổi được sau khi tạo.'
                : 'Mã không đổi được sau khi tạo.'}
            </span>
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Tên</span>
            <input
              className="ds-input"
              value={draft.name}
              maxLength={60}
              autoFocus
              autoComplete="off"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Mô tả</span>
            <textarea
              className="ds-input label-form__note"
              value={draft.description}
              maxLength={255}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          {editing?.kind === 'group' ? (
            <fieldset className="label-form__fieldset">
              <legend className="ds-field__label">Kiểu chọn</legend>
              <div className="label-choice">
                {[1, 2].map((mode) => (
                  <label key={mode} className="label-choice__item">
                    <input
                      type="radio"
                      name="label-select-mode"
                      checked={draft.selectMode === mode}
                      onChange={() => setDraft({ ...draft, selectMode: mode })}
                    />
                    <span>{selectModeLabel(mode)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <fieldset className="label-form__fieldset">
            <legend className="ds-field__label">Màu</legend>
            <div className="label-colors" role="radiogroup" aria-label="Màu">
              <button
                type="button"
                role="radio"
                aria-checked={draft.color === ''}
                className={`label-colors__btn label-colors__btn--none${draft.color === '' ? ' is-selected' : ''}`}
                onClick={() => setDraft({ ...draft, color: '' })}
              >
                Không màu
              </button>
              {LABEL_COLORS.map((color) => (
                <button
                  key={color.value}
                  type="button"
                  role="radio"
                  aria-checked={draft.color === color.value}
                  aria-label={color.name}
                  title={color.name}
                  className={`label-colors__btn${draft.color === color.value ? ' is-selected' : ''}`}
                  onClick={() => setDraft({ ...draft, color: color.value })}
                >
                  <span className="label-swatch" style={{ background: color.value }} aria-hidden="true" />
                </button>
              ))}
            </div>
          </fieldset>
          {problem ? <InlineAlert tone="warning">{problem}</InlineAlert> : null}
        </form>
      </Dialog>

      <ConfirmAction
        open={toggling !== null}
        title={`Ngừng dùng [${toggling?.name ?? ''}]?`}
        description={
          toggling?.isGroup
            ? 'Nhóm sẽ không còn hiện để chọn mới. Dữ liệu đã gán giữ nguyên, dùng lại bất cứ lúc nào.'
            : 'Nhãn sẽ không còn hiện để chọn mới. Hội viên đã gán nhãn này vẫn giữ nguyên, dùng lại bất cứ lúc nào.'
        }
        confirmLabel="Ngừng dùng"
        danger
        pending={activeMutation.isPending}
        onCancel={() => setToggling(null)}
        onConfirm={() => toggling && activeMutation.mutate({ labelId: toggling.labelId, active: 0 })}
      />
    </div>
  )
}
