import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function formatBuildTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __FNET_BUILD_TIME__: JSON.stringify(formatBuildTime(new Date())),
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:18099',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        ws:true,
      },
    },
  },
})
