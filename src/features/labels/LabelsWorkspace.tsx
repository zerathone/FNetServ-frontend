import { PageHeader } from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { APPLIES_TO_MEMBER } from './labelsModel'
import { LabelCatalogPanel } from './LabelCatalogPanel'
import './labels.css'

/** Trang "Nhãn hội viên" (`/labels`, trong AdminRoute). Hiện chỉ nhóm `appliesTo=1` (Nguồn khách). */
export function LabelsWorkspace() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  return (
    <div className="label-workspace">
      <PageHeader
        eyebrow="Khách hàng"
        title="Nhãn hội viên"
        description="Danh mục nguồn khách (FZone, Facebook, bạn bè giới thiệu…) để lọc và báo cáo hội viên. Thu ngân chỉ gán nhãn cho hội viên ở màn Tài khoản."
      />
      <section className="page-card label-workspace__body">
        <LabelCatalogPanel appliesTo={APPLIES_TO_MEMBER} canEdit={isAdmin} />
      </section>
    </div>
  )
}
