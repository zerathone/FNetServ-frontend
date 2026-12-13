import { CaretDown, CaretRight, Lock } from '@phosphor-icons/react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { RightsFunction } from '../../api/staffRoles'
import { buildRightsTree, getCheckState, isFullyLocked, toggleRight, type RightsNode } from './rightsTreeModel'
import './staff-roles.css'

type RightsTreeProps = {
  functions: readonly RightsFunction[]
  checked: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  /** Chỉ xem: mọi checkbox vô hiệu. */
  readOnly?: boolean
  /** Mã luôn tick + khoá (vd quyền do vai trò cung cấp); bỏ tick cha cũng không gỡ được chúng. Vắng ⇒ hành vi y hệt trang cũ. */
  lockedCodes?: ReadonlySet<string>
  /**
   * Mốc "đã lưu". Có ⇒ dòng đang khác mốc được tô nền như trang Đặt máy trước: mới tick chưa lưu = xanh (is-added),
   * bỏ tick quyền đang có chưa lưu = đỏ (is-removed); hết khi lưu (mốc cập nhật). Vắng ⇒ không tô.
   */
  baseline?: ReadonlySet<string>
}

/** Dòng (cả nhánh con) so với mốc: chỉ thêm → 'added', chỉ bớt → 'removed', không đổi hoặc vừa thêm vừa bớt → null. */
function changeOf(node: RightsNode, checked: ReadonlySet<string>, baseline: ReadonlySet<string>): 'added' | 'removed' | null {
  let added = false
  let removed = false
  const walk = (n: RightsNode) => {
    const now = checked.has(n.code)
    const was = baseline.has(n.code)
    if (now && !was) added = true
    else if (!now && was) removed = true
    n.children.forEach(walk)
  }
  walk(node)
  if (added && !removed) return 'added'
  if (removed && !added) return 'removed'
  return null
}

/**
 * Cây quyền dùng chung (trang Phân quyền nhân viên, tab Vai trò, hộp Quyền thêm). Logic ba trạng thái chuyển NGUYÊN VĂN từ
 * StaffRightsPage (xem rightsTreeModel.ts); thêm `lockedCodes` + `readOnly`. Bàn phím: mỗi checkbox và mũi tên bung/thu là
 * một điều khiển Tab được (Space bật/tắt, Enter/Space trên mũi tên bung/thu); dòng vẫn bấm được bằng chuột như cũ.
 */
export function RightsTree({ functions, checked, onChange, readOnly = false, lockedCodes, baseline }: RightsTreeProps) {
  const { tree, nodeMap } = useMemo(() => buildRightsTree(functions), [functions])
  const [expandedCodes, setExpandedCodes] = useState<Set<string>>(new Set())

  // Bung các node gốc (thường là node "Tất cả") khi dữ liệu cây đổi — đúng như trang cũ.
  useEffect(() => {
    setExpandedCodes(tree.length > 0 ? new Set(tree.map((n) => n.code)) : new Set())
  }, [tree])

  const toggleExpand = (code: string) => {
    const next = new Set(expandedCodes)
    if (next.has(code)) next.delete(code)
    else next.add(code)
    setExpandedCodes(next)
  }

  const handleToggle = (node: RightsNode) => {
    if (readOnly || isFullyLocked(node, lockedCodes)) return
    onChange(toggleRight(nodeMap, checked, node.code, lockedCodes))
  }

  const rows: ReactNode[] = []
  const traverse = (nodes: RightsNode[], depth: number) => {
    nodes.forEach((node) => {
      const checkState = getCheckState(node, checked)
      const isChecked = checkState === 'all'
      const indet = checkState === 'mixed'
      const hasChildren = node.children.length > 0
      const isExpanded = expandedCodes.has(node.code)
      const locked = isFullyLocked(node, lockedCodes)
      const inert = readOnly || locked
      const change = baseline ? changeOf(node, checked, baseline) : null

      rows.push(
        <tr
          key={node.code}
          onClick={() => handleToggle(node)}
          className={`rights-tree__row${inert ? ' is-inert' : ''}${change ? ` is-${change}` : ''}`}
          style={{ cursor: inert ? 'default' : 'pointer' }}
        >
          <td style={{ paddingLeft: `${depth * 2 + 0.5}rem` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {hasChildren ? (
                <button
                  type="button"
                  className="rights-tree__expander"
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? 'Thu gọn' : 'Mở rộng'} nhóm ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleExpand(node.code)
                  }}
                >
                  {isExpanded ? <CaretDown size={14} weight="bold" aria-hidden="true" /> : <CaretRight size={14} weight="bold" aria-hidden="true" />}
                </button>
              ) : (
                <span style={{ width: '20px', display: 'inline-block' }}></span>
              )}
              <input
                type="checkbox"
                className="rights-tree__checkbox"
                checked={isChecked}
                disabled={inert}
                aria-label={`Quyền ${node.name}`}
                ref={(el) => {
                  if (el) el.indeterminate = indet
                }}
                // Bấm thẳng vào ô: dừng nổi bọt để dòng không bật/tắt lần hai; Space trên ô cũng đi qua onChange này.
                onClick={(e) => e.stopPropagation()}
                onChange={() => handleToggle(node)}
                style={{ margin: 0 }}
              />
            </div>
          </td>
          <td style={{ fontWeight: isChecked || indet ? 500 : 400 }}>
            {node.name}
            {locked ? (
              <span className="rights-tree__locked" title="Quyền này do vai trò cung cấp, không gỡ được ở đây">
                <Lock size={12} weight="bold" aria-hidden="true" /> Từ vai trò
              </span>
            ) : null}
          </td>
        </tr>,
      )

      if (isExpanded && hasChildren) {
        traverse(node.children, depth + 1)
      }
    })
  }
  traverse(tree, 0)

  return (
    <table className="data-table">
      <thead>
        <tr>
          <th style={{ width: '100px' }}>Chọn</th>
          <th>Tên Quyền Hạn</th>
        </tr>
      </thead>
      <tbody>{rows}</tbody>
    </table>
  )
}
