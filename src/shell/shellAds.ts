// task shell-ads (2026-12-16) — nạp script `banners-init.js` (domain của user) vào vỏ DisplayShell, SAU `ready()`.
// Thiết kế: ARCHITECT/DESIGN_DISPLAY_SHELL_ADS.md. Hợp đồng: ARCHITECT/CONTRACT_DISPLAY_SHELL.md §15.
//
// - URL do SERVER dựng (POST /promo/shell-script): web không có fid/did/ver/rd, và đổi domain chỉ sửa một hằng ở server.
// - Chạy MỘT lần mỗi cửa sổ, không retry, không toast, không chặn UI; mọi lỗi chỉ `console.warn`.
// - Chỉ chạy khi có vỏ hợp lệ (`getFnetShell()`); app thường (trình duyệt/Electron) KHÔNG nạp.

import { getShellScriptUrl } from '../api/promo'
import { getFnetShell, type FnetShell } from './fnetShell'

let started = false

export async function loadShellAdsScript(shell: FnetShell): Promise<void> {
  if (started) return
  started = true
  try {
    // Vỏ "unusable" (sai apiVersion / thiếu phiên) và app thường: getFnetShell() trả undefined ⇒ không làm gì.
    if (!getFnetShell()) return

    const { url } = await getShellScriptUrl(shell.mode)
    if (typeof url !== 'string' || !url.startsWith('https://')) {
      console.warn('[fnet-shell] ads script: URL không hợp lệ, bỏ qua')
      return
    }

    const el = document.createElement('script')
    el.src = url
    el.async = true
    el.onerror = () => {
      console.warn('[fnet-shell] ads script lỗi')
    }
    document.head.appendChild(el)
  } catch (error) {
    console.warn('[fnet-shell] ads script: không nạp được', error)
  }
}
