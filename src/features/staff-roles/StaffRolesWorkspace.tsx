import { useSearchParams } from 'react-router-dom'
import { PageHeader, Segmented, StateView, type SegmentedOption } from '../../design-system/components'
import { RolesTab } from './RolesTab'
import { StaffTab } from './StaffTab'
import { isRolesDisabled } from './staffRolesModel'
import { useRolesQuery } from './useStaffRolesQueries'
import './staff-roles.css'

// Trang Vai trò nhân viên (task staff-roles / SR-3). Tab nằm trên URL: `?tab=staff` mở tab Nhân viên, vắng/khác ⇒ tab Vai trò.
const TABS = ['roles', 'staff'] as const
type Tab = (typeof TABS)[number]

const TAB_OPTIONS: readonly SegmentedOption<Tab>[] = [
  { value: 'roles', label: 'Vai trò' },
  { value: 'staff', label: 'Nhân viên' },
]

function readTab(raw: string | null): Tab {
  return raw === 'staff' ? 'staff' : 'roles'
}

export function StaffRolesWorkspace() {
  const [params, setParams] = useSearchParams()
  const tab = readTab(params.get('tab'))
  // Tính năng tắt nhận biết CHỈ qua ApiError.code === 'ROLES_DISABLED' (không so chuỗi message, không toast đỏ).
  // Cùng khoá ['roles'] với tab Vai trò nên không tốn thêm lần gọi.
  const rolesQuery = useRolesQuery()
  const disabled = isRolesDisabled(rolesQuery.error)

  return (
    <div className="page-fill staff-roles">
      <PageHeader
        eyebrow="Quản trị"
        title="Vai trò nhân viên"
        description="Gom quyền thành vai trò, chuyển nhân viên sang vai trò và gán thêm quyền lẻ."
      />
      {disabled ? (
        <StateView
          title="Tính năng vai trò chưa được bật"
          description="Máy chủ chưa bật tính năng vai trò nhân viên. Vẫn phân quyền từng nhân viên được ở trang Phân quyền nhân viên."
        />
      ) : (
        <section className="page-card staff-roles__page">
          <Segmented<Tab>
            ariaLabel="Chức năng vai trò nhân viên"
            value={tab}
            options={TAB_OPTIONS}
            onChange={(next) => setParams(next === 'roles' ? {} : { tab: 'staff' }, { replace: true })}
          />
          {tab === 'roles' ? <RolesTab /> : <StaffTab />}
        </section>
      )}
    </div>
  )
}
