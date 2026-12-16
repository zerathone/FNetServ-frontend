import { apiGet, apiPost } from './client'

export type PromoBannerItem = {
  id: string
  w: number
  h: number
  /** data:image/png;base64,... hoặc data:image/jpeg;base64,... — backend đã kiểm magic bytes. */
  image: string
}

export type PromoBannersResponse = {
  items: PromoBannerItem[]
  /** true khi server chưa nạp xong cache cho f0 hiện tại (vừa khởi động / đang tải / đang chờ thử lại). */
  loading?: boolean
}

// GET /promo/banners (FNetHttp/PromoHandlers.cpp) — cụm banner quảng cáo động trên topbar, cùng
// nguồn Authen::get_features(G4)["f0"] với m_dynPromotionButtons MFC (ServerSideDlg.cpp). Backend
// đã lọc theo khung giờ + kiểm URL/ảnh, FE chỉ render.
export function getPromoBanners() {
  return apiGet<PromoBannersResponse>('/promo/banners')
}

// POST /promo/click — trả URL đích (có gắn tracking) cho 1 banner theo id ổn định (MD5 của
// url|resource|start). Xin URL mới mỗi lần bấm; id phải còn hợp lệ tại thời điểm click.
export function getPromoClickUrl(id: string) {
  return apiPost<{ url: string }, { id: string }>('/promo/click', { id })
}

// POST /promo/shell-script (task shell-ads 2026-12-16) — server dựng URL script quảng cáo/điều khiển nạp SAU `ready()`
// của DisplayShell (mode `report`|`manage`). Bearer gắn tự động bởi apiPost. Xem ARCHITECT/DESIGN_DISPLAY_SHELL_ADS.md.
export function getShellScriptUrl(mode: 'report' | 'manage') {
  return apiPost<{ url: string }, { mode: 'report' | 'manage' }>('/promo/shell-script', { mode })
}
