import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { AppRouter } from './app/router'
import { ToastHost } from './components/ToastHost'
import { ChatToastHost } from './features/chat/ChatToastHost'
import { ThemeProvider } from './design-system/theme/ThemeProvider'
import './App.css'
import { ServerEventsProvider } from './ws/ServerEventsProvider'
import { getShellState, hasFnetShell } from './shell/fnetShell'
import { ReportShellApp } from './shell/ReportShellApp'
import { ManageShellApp } from './shell/manage/ManageShellApp'

const queryClient = new QueryClient()

function App() {
  // task report-shell: có `window.fnetShell` (chạy trong DisplayShell) ⇒ cây provider riêng, không WebSocket/poller/chrome.
  // Không có vỏ ⇒ nhánh này không chạy, phần return bên dưới y nguyên.
  // task manage-shell: mode `manage` có cây render riêng; `report` (và màn lỗi vỏ) giữ nguyên nhánh cũ.
  if (getShellState().kind === 'manage') return <ManageShellApp />
  if (hasFnetShell()) return <ReportShellApp />
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ServerEventsProvider>
          <BrowserRouter>
            <AppRouter />
            <ToastHost />
            <ChatToastHost />
          </BrowserRouter>
        </ServerEventsProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

export default App
