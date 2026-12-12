// task report-shell — helper CHỈ-DEV: dựng `window.fnetShell` giả để dev tự thử chế độ `report` mà không cần DisplayShell.exe.
// Toàn bộ nằm sau `import.meta.env.DEV` ⇒ bản build prod không chứa gì (module rỗng). Không có import nào để
// không đổi thứ tự khởi tạo module của app (file này là import ĐẦU TIÊN của main.tsx).
//
// Cách dùng (bản dev, `npm run dev`): đăng nhập bình thường ở trình duyệt dev của BẠN, rồi mở
//   http://localhost:5173/?fnetShellDev=/analysis/income-summary
// Stub lấy token/quyền từ phiên đang lưu (chỉ ĐỌC sessionStorage['fnet-auth']; không ghi), trỏ backendUrl về Vite proxy `/api`.
// Thêm `&fnetShellDevVersion=2` để thử màn lỗi sai phiên bản, `&fnetShellDevToken=none` để thử màn thiếu phiên.
// Thêm `&fnetShellDevMode=manage` (vd `/?fnetShellDev=/users/legacy&fnetShellDevMode=manage`) để thử chế độ `manage`.
// Mỗi lần `ready()` chạy sẽ log `[fnet-shell:dev] ready() được gọi` (phải thấy ĐÚNG một lần).

if (import.meta.env.DEV && typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search)
  const devRoute = params.get('fnetShellDev')
  if (devRoute !== null && window.fnetShell === undefined) {
    let persisted: { token?: string; sessionId?: string; staffId?: number; staffName?: string; isAdmin?: boolean; rights?: { code: number }[] } = {}
    try {
      const raw = sessionStorage.getItem('fnet-auth')
      if (raw) persisted = (JSON.parse(raw) as { state?: typeof persisted }).state ?? {}
    } catch {
      persisted = {}
    }
    const noToken = params.get('fnetShellDevToken') === 'none'
    const version = Number(params.get('fnetShellDevVersion') ?? '1')
    const stub = Object.freeze({
      apiVersion: version,
      host: 'display-shell',
      // task manage-shell: `&fnetShellDevMode=manage` thử chế độ Quản lý (mặc định vẫn `report`). `&fnetShellDevMode=xyz` thử màn lỗi mode lạ.
      mode: params.get('fnetShellDevMode') ?? 'report',
      backendUrl: '/api',
      initialRoute: devRoute.startsWith('/') ? devRoute : '/analysis/income-summary',
      session: {
        token: noToken ? '' : (persisted.token ?? ''),
        sessionId: persisted.sessionId ?? '',
        staffId: persisted.staffId ?? 0,
        staffName: persisted.staffName ?? '',
        isAdmin: persisted.isAdmin === true,
        rights: (persisted.rights ?? []).map((right) => right.code),
      },
      ready() {
        console.info('[fnet-shell:dev] ready() được gọi')
      },
    })
    ;(window as unknown as { fnetShell: unknown }).fnetShell = stub
    // Vào bằng /?fnetShellDev=… (path `/`) — giống shell nạp /index.html rồi để web tự điều hướng.
  }
}

export {}
