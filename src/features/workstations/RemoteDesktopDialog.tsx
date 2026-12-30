import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { GameController } from '@phosphor-icons/react'
import {
  startWorkstationRemote,
  type RemoteEngine,
  type RemoteMode,
  type RemoteStartResult,
} from '../../api/workstationRealtime'
import { Button, Dialog, InlineAlert, RadioCards } from '../../design-system/components'
import { getElectronShell, isFullShell } from '../../shell/fnetShell'
import { useWsStatusStore } from '../../store/wsStatus'

// task 2.22r-C/D: hộp thoại "Điều khiển từ xa" — cho user chọn engine: VNC legacy (viewer mở trên máy chạy
// Server.exe; nhãn UI "Ứng dụng") vs noVNC (ngay trong cửa sổ web này; nhãn UI "Cửa sổ này"), mỗi engine 2 chế độ
// Chỉ xem / Điều khiển. Mọi lệnh đi qua server (WS), quyền R_REMOTE_MACHINE kiểm ở server.
//
// "Ứng dụng" (legacy) mở cửa sổ trên máy chạy Server.exe nên chỉ có nghĩa khi người dùng đang NGỒI ở chính máy đó:
//   - Bản web (trình duyệt): chỉ có "Cửa sổ này".
//   - fnet-desktop (vỏ Electron `full`): có thêm "Ứng dụng", chọn được khi địa chỉ máy chủ của vỏ là localhost / 127.0.0.1 / ::1
//     (⇒ cùng máy với Server.exe); khác máy thì mờ. Server không báo được "cùng máy" nên suy từ backendUrl — trỏ bằng IP LAN của
//     chính máy server vẫn bị coi là khác máy.
//
// Parent chỉ MOUNT khi mở. Kết quả noVNC (vé + mật khẩu) trả lên qua `onNoVncReady` để parent mở
// trình xem toàn màn hình — vé/mật khẩu chỉ nằm trong bộ nhớ, không vào URL trang/lịch sử.

type Props = {
  hostName: string
  onClose: () => void
  onNoVncReady: (result: RemoteStartResult & { startedAt: number }) => void
}

/** fnet-desktop (vỏ Electron) đang trỏ tới Server.exe ở CHÍNH máy này (địa chỉ máy chủ là localhost / 127.0.0.1 / ::1). */
function isDesktopOnServerMachine() {
  const shell = getElectronShell()
  if (!shell) return false
  try {
    const host = new URL(shell.backendUrl).hostname.toLowerCase()
    return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

export function RemoteDesktopDialog({ hostName, onClose, onNoVncReady }: Props) {
  const capabilities = useWsStatusStore((state) => state.capabilities)
  // Bản web (trình duyệt) chỉ có "Cửa sổ này". fnet-desktop mới có thêm "Ứng dụng", và chỉ chọn được khi cùng máy với Server.exe.
  const isDesktop = isFullShell()
  const sameMachine = isDesktopOnServerMachine()
  const legacyAvailable = capabilities?.remoteLegacyViewer === true && sameMachine
  const noVncAvailable = capabilities?.remoteNoVnc === true
  const [engine, setEngine] = useState<RemoteEngine>(noVncAvailable || !legacyAvailable ? 'novnc' : 'legacy')
  const [mode, setMode] = useState<RemoteMode>('view')
  const [legacyResult, setLegacyResult] = useState<RemoteStartResult | null>(null)

  const start = useMutation({
    mutationFn: (args: { engine: RemoteEngine; mode: RemoteMode; startedAt: number }) =>
      startWorkstationRemote(hostName, args.engine, args.mode).then((result) => ({
        ...result,
        startedAt: args.startedAt,
      })),
    onSuccess: (result) => {
      if (result.engine === 'novnc' && result.ticket && result.password) {
        onNoVncReady(result)
      } else {
        setLegacyResult(result)
      }
    },
  })

  const engineAvailable = engine === 'legacy' ? legacyAvailable : noVncAvailable
  const errorMessage = start.error instanceof Error ? start.error.message : null

  return (
    <Dialog
      open
      title="Điều khiển từ xa"
      description={hostName}
      size="md"
      onClose={() => {
        if (!start.isPending) onClose()
      }}
      footer={
        <Button
          type="button"
          variant="primary"
          loading={start.isPending}
          disabled={!engineAvailable}
          icon={<GameController size={18} weight="bold" aria-hidden="true" />}
          onClick={() => {
            setLegacyResult(null)
            start.mutate({ engine, mode, startedAt: performance.now() })
          }}
        >
          Kết nối
        </Button>
      }
    >
      <div className="ws-remote">
        <div className="ws-remote__row">
          <span className="ws-remote__label">Mở tại</span>
          <RadioCards<RemoteEngine>
            ariaLabel="Chọn nơi mở màn hình máy trạm"
            value={engine}
            onChange={setEngine}
            disabled={start.isPending}
            options={[
              // Chỉ fnet-desktop mới thấy "Ứng dụng" (bản web chỉ có 1 lựa chọn "Cửa sổ này"); mờ khi không cùng máy với Server.exe.
              ...(isDesktop
                ? [
                    {
                      value: 'legacy' as const,
                      label: 'Ứng dụng',
                      disabled: !legacyAvailable,
                      title: legacyAvailable
                        ? undefined
                        : !sameMachine
                          ? 'Chỉ chọn được khi fnet-desktop chạy cùng máy với Server.exe'
                          : 'Máy chủ không có màn hình để mở ứng dụng',
                    },
                  ]
                : []),
              {
                value: 'novnc' as const,
                label: 'Cửa sổ này',
                disabled: !noVncAvailable,
                title: noVncAvailable ? undefined : 'Chức năng xem trong cửa sổ này đang tắt trên máy chủ',
              },
            ]}
          />
        </div>
        {/* "Cửa sổ này" không cần chú thích; lý do "Ứng dụng" bị mờ nằm ở tooltip của lựa chọn đó. */}
        {engine === 'legacy' ? (
          <p className="ws-remote__hint">Mở bằng ứng dụng trên máy cài Server.exe, không mở trong cửa sổ này.</p>
        ) : null}
        <div className="ws-remote__row">
          <span className="ws-remote__label">Chế độ</span>
          <RadioCards<RemoteMode>
            ariaLabel="Chọn chế độ điều khiển từ xa"
            value={mode}
            onChange={setMode}
            disabled={start.isPending}
            options={[
              { value: 'view', label: 'Chỉ xem' },
              { value: 'control', label: 'Điều khiển' },
            ]}
          />
        </div>
        {capabilities === null ? (
          <InlineAlert tone="warning">Máy chủ chưa hỗ trợ điều khiển từ xa từ WebUI.</InlineAlert>
        ) : null}
        {start.isPending ? (
          <p className="ws-remote__hint" role="status">
            Đang chờ máy trạm sẵn sàng…
          </p>
        ) : null}
        {errorMessage ? <InlineAlert tone="warning">{errorMessage}</InlineAlert> : null}
        {legacyResult ? (
          <InlineAlert tone="success">
            Đã mở ứng dụng trên máy chạy Server.exe ({legacyResult.mode === 'view' ? 'chỉ xem' : 'điều khiển'}) sau{' '}
            {legacyResult.elapsedMs} ms.
          </InlineAlert>
        ) : null}
      </div>
    </Dialog>
  )
}
