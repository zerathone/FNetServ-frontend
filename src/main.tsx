// task report-shell: PHẢI đứng đầu — bản dev có thể dựng `window.fnetShell` giả TRƯỚC khi `api/client.ts` tính API_BASE_URL.
// Ở bản build module này rỗng (toàn bộ nằm sau `import.meta.env.DEV`).
import './shell/devShellStub'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './design-system/index.css'
import './index.css'
import App from './App'
import { bootstrapFnetShell } from './shell/bootstrapShell'

// task report-shell: nạp phiên của vỏ vào auth store TRƯỚC khi render. Không có vỏ ⇒ hàm return ngay, không đụng gì.
bootstrapFnetShell()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
