import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { AppRouter } from './app/router'
import { ToastHost } from './components/ToastHost'
import { ChatToastHost } from './features/chat/ChatToastHost'
import { ThemeProvider } from './design-system/theme/ThemeProvider'
import './App.css'
import { ServerEventsProvider } from './ws/ServerEventsProvider'
import { hasFnetShell } from './shell/fnetShell'
import { ReportShellApp } from './shell/ReportShellApp'

const queryClient = new QueryClient()

function App() {
  // task report-shell: có `window.fnetShell` (chạy trong DisplayShell) ⇒ cây provider riêng, không WebSocket/poller/chrome.
  // Không có vỏ ⇒ nhánh này không chạy, phần return bên dưới y nguyên.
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
