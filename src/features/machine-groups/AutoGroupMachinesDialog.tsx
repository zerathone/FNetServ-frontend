import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createMachineGroup, type MachineGroup } from '../../api/machine-groups'
import type { UserGroup } from '../../api/user-groups'
import { updateUserGroup } from '../../api/user-groups'
import { bulkChangeWorkstationGroup, getRegisteredWorkstations } from '../../api/workstations'
import { Button, Dialog, InlineAlert, StateView, StatusBadge } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import {
  buildAutoGroupPlan,
  chunk,
  defaultSelectedPrefixes,
  isProposalActionable,
  type AutoGroupProposal,
} from './machineGroupAutoModel'

/** REST bulk-change-group nhận tối đa 512 máy/lần. */
const BULK_BATCH = 500
const NEW_GROUP_DESCRIPTION = 'Tự chia theo tên máy'

type AutoGroupMachinesDialogProps = {
  open: boolean
  groups: MachineGroup[]
  /** Các bảng giá vãng lai + hội viên (typeCode 1, 2) — cần để nhóm mới có đủ ma trận giá. */
  priceGroups: UserGroup[]
  maxGroups: number
  /** Quyền Thêm nhóm máy (9411) + Sửa bảng giá (52): cần để tạo nhóm mới. */
  canCreateGroup: boolean
  /** Quyền Cập nhật danh sách máy (9414): cần để chuyển máy. */
  canMoveMachines: boolean
  onClose: () => void
}

type ApplyResult = { createdGroups: number; movedMachines: number; failed: string[] }

function describeError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}

function sampleRange(machines: string[]) {
  if (machines.length <= 2) return machines.join(', ')
  return `${machines[0]} … ${machines[machines.length - 1]}`
}

export function AutoGroupMachinesDialog({
  open,
  groups,
  priceGroups,
  maxGroups,
  canCreateGroup,
  canMoveMachines,
  onClose,
}: AutoGroupMachinesDialogProps) {
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState<string[] | null>(null)
  const [result, setResult] = useState<ApplyResult | null>(null)

  // Luôn đọc lại khi mở: đề xuất dựa trên danh sách máy mới nhất, không phải bản cache 60 giây của trang.
  const registeredQuery = useQuery({
    queryKey: ['workstations-registered'],
    queryFn: getRegisteredWorkstations,
    enabled: open,
    staleTime: 0,
  })

  const plan = useMemo(
    () => buildAutoGroupPlan(registeredQuery.data?.items ?? [], groups),
    [registeredQuery.data, groups],
  )
  const defaults = useMemo(
    () => defaultSelectedPrefixes(plan, groups.length, maxGroups),
    [plan, groups.length, maxGroups],
  )
  const selected = new Set(selection ?? defaults)
  const chosen = plan.proposals.filter((proposal) => selected.has(proposal.prefix) && isProposalActionable(proposal))
  const chosenNew = chosen.filter((proposal) => proposal.existingGroupId === null)
  const roomForNew = Math.max(0, maxGroups - groups.length)
  const actionable = plan.proposals.filter(isProposalActionable)
  const movingCount = chosen.reduce((sum, proposal) => sum + proposal.toMove.length, 0)
  const leavingCount = chosen.reduce((sum, proposal) => sum + proposal.leavingOtherGroup, 0)

  // Nhóm mới có giá 0 ở mọi bảng giá: theo nghiệp vụ, giá 0 = chưa đăng nhập được (KHÔNG phải miễn phí),
  // chủ phòng máy phải nhập giá thật rồi máy trong nhóm mới đăng nhập được.
  const canCreateNew = canCreateGroup && priceGroups.length > 0

  const mutation = useMutation({
    mutationFn: async (): Promise<ApplyResult> => {
      const failed: string[] = []
      const targetIds = new Map<string, number>()
      const createdIds: number[] = []

      // 1) Tạo nhóm mới.
      for (const proposal of chosen) {
        if (proposal.existingGroupId !== null) {
          targetIds.set(proposal.prefix, proposal.existingGroupId)
          continue
        }
        try {
          const created = await createMachineGroup({
            name: proposal.prefix,
            description: NEW_GROUP_DESCRIPTION,
            active: 1,
          })
          targetIds.set(proposal.prefix, created.id)
          createdIds.push(created.id)
        } catch (error) {
          failed.push(`Tạo nhóm ${proposal.prefix}: ${describeError(error, 'không tạo được')}`)
        }
      }

      // 2) Ma trận giá: mỗi bảng giá ghi MỘT lần cho mọi nhóm mới (PUT ghi đè cả map giá — ghi từng nhóm
      //    một sẽ làm nhóm sau xóa giá nhóm trước). Giá khởi tạo = 0.
      if (createdIds.length > 0) {
        for (const userGroup of priceGroups) {
          try {
            await updateUserGroup(userGroup.id, {
              name: userGroup.name,
              type: userGroup.typeCode,
              active: userGroup.active,
              prices: {
                ...userGroup.prices,
                ...Object.fromEntries(createdIds.map((id) => [id, 0])),
              },
            })
          } catch (error) {
            failed.push(`Giá ${userGroup.name}: ${describeError(error, 'không lưu được giá')}`)
          }
        }
      }

      // 3) Chuyển máy.
      let movedMachines = 0
      for (const proposal of chosen) {
        const groupId = targetIds.get(proposal.prefix)
        if (groupId === undefined) continue
        for (const batch of chunk(proposal.toMove, BULK_BATCH)) {
          try {
            const { results } = await bulkChangeWorkstationGroup({ hostNames: batch, machineGroupId: groupId })
            for (const item of results) {
              if (item.ok) movedMachines += 1
              else failed.push(`${item.hostName}: không chuyển được sang nhóm ${proposal.prefix}`)
            }
          } catch (error) {
            failed.push(`Nhóm ${proposal.prefix} (${batch.length} máy): ${describeError(error, 'không chuyển được')}`)
          }
        }
      }
      return { createdGroups: createdIds.length, movedMachines, failed }
    },
    onSuccess: (applied) => {
      void queryClient.invalidateQueries({ queryKey: ['machine-groups'] })
      void queryClient.invalidateQueries({ queryKey: ['user-groups'] })
      void queryClient.invalidateQueries({ queryKey: ['workstations-registered'] })
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
      if (applied.failed.length === 0) {
        pushToast(
          `Đã chuyển ${applied.movedMachines} máy${applied.createdGroups ? `, tạo ${applied.createdGroups} nhóm mới` : ''}.`,
          'success',
        )
        handleClose()
      } else {
        setResult(applied)
      }
    },
    onError: (error: Error) => pushToast(error.message, 'error'),
  })

  function handleClose() {
    setSelection(null)
    setResult(null)
    onClose()
  }

  function toggle(proposal: AutoGroupProposal) {
    const next = new Set(selected)
    if (next.has(proposal.prefix)) next.delete(proposal.prefix)
    else next.add(proposal.prefix)
    setSelection([...next])
  }

  const applyDisabled =
    !canMoveMachines ||
    chosen.length === 0 ||
    (chosenNew.length > 0 && !canCreateNew) ||
    chosenNew.length > roomForNew

  return (
    <Dialog
      open={open}
      title="Tự chia nhóm máy theo tên máy"
      description="Gom máy theo chữ cái đầu của tên máy: MAY-01, MAY-02 → nhóm MAY; PC-01, PC01 → nhóm PC; VIP-123 → nhóm VIP."
      size="lg"
      onClose={mutation.isPending ? () => undefined : handleClose}
      footer={
        result ? (
          <Button type="button" variant="primary" onClick={handleClose}>
            Đóng
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={handleClose}>
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={mutation.isPending}
              disabled={applyDisabled}
              onClick={() => mutation.mutate()}
            >
              {chosen.length === 0
                ? 'Áp dụng'
                : `Áp dụng: chuyển ${movingCount} máy${chosenNew.length ? `, tạo ${chosenNew.length} nhóm` : ''}`}
            </Button>
          </>
        )
      }
    >
      <div className="auto-group-dialog">
        {!canMoveMachines ? (
          <InlineAlert tone="warning">Bạn cần quyền Cập nhật danh sách máy (9414) để chuyển máy.</InlineAlert>
        ) : null}

        {result ? (
          <>
            <InlineAlert tone={result.failed.length > 0 ? 'warning' : 'info'}>
              Đã chuyển {result.movedMachines} máy
              {result.createdGroups ? ` và tạo ${result.createdGroups} nhóm mới` : ''}. Còn {result.failed.length}{' '}
              việc chưa xong; phần đã thành công không bị hoàn tác.
            </InlineAlert>
            <ul className="auto-group-failures">
              {result.failed.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : registeredQuery.isLoading ? (
          <StateView title="Đang tải danh sách máy…" />
        ) : registeredQuery.isError ? (
          <StateView
            title="Không tải được danh sách máy"
            description={describeError(registeredQuery.error, 'Không thể kết nối máy chủ.')}
            action={<Button onClick={() => void registeredQuery.refetch()}>Thử lại</Button>}
          />
        ) : plan.proposals.length === 0 ? (
          <StateView
            title="Không có gì để đề xuất"
            description="Chưa có máy nào có tên bắt đầu bằng chữ cái."
          />
        ) : (
          <>
            <p className="auto-group-summary" aria-live="polite">
              {registeredQuery.data?.items.length ?? 0} máy · {plan.proposals.length} tiền tố ·{' '}
              {actionable.length === 0 ? 'mọi máy đã đúng nhóm' : `${actionable.length} đề xuất cần áp dụng`}
            </p>

            <div className="auto-group-table-wrap">
              <table className="auto-group-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="machine-group-sr">Chọn</span>
                    </th>
                    <th scope="col">Nhóm đề xuất</th>
                    <th scope="col">Máy</th>
                    <th scope="col">Việc cần làm</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.proposals.map((proposal) => {
                    const isNew = proposal.existingGroupId === null
                    const checked = selected.has(proposal.prefix) && isProposalActionable(proposal)
                    const blocked =
                      !isProposalActionable(proposal) ||
                      (isNew && (!canCreateNew || (!checked && chosenNew.length >= roomForNew)))
                    return (
                      <tr key={proposal.prefix} className={isProposalActionable(proposal) ? undefined : 'is-done'}>
                        <td className="auto-group-table__check">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={blocked || mutation.isPending}
                            aria-label={`Chọn nhóm ${proposal.groupName}`}
                            onChange={() => toggle(proposal)}
                          />
                        </td>
                        <th scope="row" className="auto-group-table__name">
                          <strong>{proposal.groupName}</strong>
                          {isNew ? (
                            <StatusBadge tone="info">Nhóm mới</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Đã có</StatusBadge>
                          )}
                        </th>
                        <td>
                          <strong>{proposal.machines.length} máy</strong>
                          <span className="auto-group-sample">{sampleRange(proposal.machines)}</span>
                        </td>
                        <td>
                          {proposal.nameTooLong ? (
                            <StatusBadge tone="danger">Tên quá dài, tự tạo nhóm bằng “Thêm nhóm”</StatusBadge>
                          ) : proposal.toMove.length === 0 ? (
                            <span className="machine-group-muted">Đã đúng nhóm</span>
                          ) : (
                            <>
                              <span>Chuyển {proposal.toMove.length} máy</span>
                              {proposal.leavingOtherGroup > 0 ? (
                                <StatusBadge tone="warning">
                                  {proposal.leavingOtherGroup} máy đang ở nhóm khác
                                </StatusBadge>
                              ) : null}
                              {isNew && !canCreateNew ? (
                                <StatusBadge tone="warning">
                                  {canCreateGroup ? 'Chưa có bảng giá để tạo ma trận' : 'Thiếu quyền tạo nhóm (9411, 52)'}
                                </StatusBadge>
                              ) : null}
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {chosenNew.length > roomForNew ? (
              <InlineAlert tone="danger">
                Chỉ còn chỗ cho {roomForNew} nhóm mới (tối đa {maxGroups} nhóm). Bỏ bớt đề xuất nhóm mới.
              </InlineAlert>
            ) : null}

            {leavingCount > 0 ? (
              <InlineAlert tone="warning">
                {leavingCount} máy đang thuộc nhóm khác. Chuyển nhóm sẽ áp dụng bảng giá của nhóm đích cho các máy này
                ngay. Bỏ tick những dòng bạn chưa muốn đổi.
              </InlineAlert>
            ) : null}

            {plan.unclassified.length > 0 ? (
              <InlineAlert tone="info">
                {plan.unclassified.length} máy có tên không bắt đầu bằng chữ cái nên chưa xếp được:{' '}
                {plan.unclassified.slice(0, 8).join(', ')}
                {plan.unclassified.length > 8 ? ` … (+${plan.unclassified.length - 8})` : ''}. Dùng “Chuyển máy giữa
                nhóm” để xếp tay.
              </InlineAlert>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  )
}
