import type { ServiceItem } from '../../api/services'

/** Một món đang dùng nguyên liệu: lượng + đơn vị theo công thức, kèm tên món. */
export type MaterialUsage = {
  serviceId: number
  serviceName: string
  /** Lượng nguyên liệu cho 1 phần món (chuỗi decimal chuẩn, vd "1.500"). */
  qty: string
  unit: string
  /** Món đã ngừng bán (`active === 0`) ⇒ tag gạch ngang. */
  inactive: boolean
}

/**
 * Đảo công thức từ danh sách món (`GET /services?include=recipe`) thành bảng `materialId → các món dùng nguyên liệu đó`.
 * Một lượt duyệt, KHÔNG gọi mạng. Món `recipe` rỗng/`undefined` (chưa có công thức / server cũ) bỏ qua. Món đang bán xếp trước,
 * cùng trạng thái thì theo tên (vi).
 */
export function buildMaterialUsage(services: readonly ServiceItem[]): Map<number, MaterialUsage[]> {
  const map = new Map<number, MaterialUsage[]>()
  for (const service of services) {
    for (const line of service.recipe ?? []) {
      const usage: MaterialUsage = {
        serviceId: service.id,
        serviceName: service.name,
        qty: line.qty,
        unit: line.unit,
        inactive: service.active === 0,
      }
      const list = map.get(line.materialId)
      if (list) list.push(usage)
      else map.set(line.materialId, [usage])
    }
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        Number(a.inactive) - Number(b.inactive) || a.serviceName.localeCompare(b.serviceName, 'vi', { sensitivity: 'base' }),
    )
  }
  return map
}
