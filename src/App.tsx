import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { AppRouter } from './app/router'
import { ToastHost } from './components/ToastHost'
import { ChatToastHost } from './features/chat/ChatToastHost'
import { ThemeProvider } from './design-system/theme/ThemeProvider'
import './App.css'
import { ServerEventsProvider } from './ws/ServerEventsProvider'
// import { getShellState, hasFnetShell } from './shell/fnetShell'
import { getShellState, hasFnetShell, isFullShell } from './shell/fnetShell'
import { FullShellBridge } from './shell/FullShellBridge'
import { ReportShellApp } from './shell/ReportShellApp'
import { ManageShellApp } from './shell/manage/ManageShellApp'

const queryClient = new QueryClient()

function App() {
  // task report-shell: có `window.fnetShell` (chạy trong DisplayShell) ⇒ cây provider riêng, không WebSocket/poller/chrome.
  // Không có vỏ ⇒ nhánh này không chạy, phần return bên dưới y nguyên.
  // task manage-shell: mode `manage` có cây render riêng; `report` (và màn lỗi vỏ) giữ nguyên nhánh cũ.
  if (getShellState().kind === 'manage') return <ManageShellApp />
  // task electron-full-web: vỏ Electron `full` chạy cây ĐẦY ĐỦ như trình duyệt thường (không ReportShellApp); vỏ Electron
  // hỏng (kind 'error') vẫn rơi vào ReportShellApp chỉ để hiện màn lỗi.
  // if (hasFnetShell()) return <ReportShellApp />
  if (hasFnetShell() && !isFullShell()) return <ReportShellApp />
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ServerEventsProvider>
          <BrowserRouter>
            <AppRouter />
            <ToastHost />
            <ChatToastHost />
            {isFullShell() ? <FullShellBridge /> : null}
          </BrowserRouter>
        </ServerEventsProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

export default App
