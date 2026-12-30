import {  useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AppWindow,
  ArrowCircleUp,
  ArrowCounterClockwise,
  ArrowsClockwise,
  ArrowsLeftRight,
  CaretDown,
  TextColumns,
  CaretLeft,
  CaretRight,
  CaretUp,
  Check,
  CheckCircle,
  ChartBarHorizontal,
  Circuitry,
  ChartDonut,
  ChatCircleText,
  Clock,
  ClockCounterClockwise,
  Cpu,
  CurrencyCircleDollar,
  Desktop,
  DesktopTower,
  Eye,
  ForkKnife,
  Gift,
  GraphicsCard,
  HandCoins,
  HourglassMedium,
  Info,
  Lock,
  MagnifyingGlass,
  Money,
  MonitorArrowUp,
  Note,
  PencilSimple,
  Power,
  Receipt,
  SignIn,
  MapTrifold,
  SquaresFour,
  Thermometer,
  TrashSimple,
  UserCircle,
  UserGear,
  UserPlus,
  Wallet,
  Warning,
  XCircle,
} from '@phosphor-icons/react'
import { useNavigate } from 'react-router-dom'
import { getMachineGroups } from '../../api/machine-groups'
import { describeApiErrorCode } from '../../lib/apiErrorText'
import { getPaymentWaitLogs, type PaymentWaitLog } from '../../api/logs'
import { getUsers, usersApi, type UserAccount } from '../../api/users'
import { OPERATIONS_NOTIFICATIONS_QUERY_KEY, updateOperationNotificationState } from '../../api/notifications'
import { anonymsApi, type AnonymousDetailPayload } from '../../api/anonyms'
import { maskIdCard, validateAnonymousDetail } from '../anonyms/anonymModel'
import {
  adminLoginWorkstations,
  bulkChangeWorkstationGroup,
  closeAppWorkstations,
  continuePaymentWait,
  changeSessionToPrepaid,
  changeWorkstationPc,
  deactivateWorkstations,
  getRegisteredWorkstations,
  loginWorkstationPayLater,
  loginWorkstationPrepaid,
  logoutWorkstations,
  payoutPrepaidWorkstation,
  payoutPaymentWait,
  payoutWorkstation,
  payDebitWorkstation,
  reloginWorkstation,
  restartWorkstations,
  sendWorkstationMessage,
  shutdownWorkstations,
  suspendWorkstation,
  updateWorkstationNote,
  updateWorkstationsVersion,
  wakeupWorkstations,
  getWorkstationHardware,
  getWorkstationsRuntime,
  type WorkstationRuntime,
  type WsControlResult,
} from '../../api/workstations'
import {
  closeAllWorkstationApps,
  closeWorkstationApp,
  getWorkstationApps,
  type WorkstationApp,
} from '../../api/workstationRealtime'
import { Select,
  SearchListButton,
  Button,
  ConfirmAction,
  Dialog,
  Drawer,
  IconButton,
  InlineAlert,
  MoneyInput,
  PageHeader,
  PollingStatus,
  Segmented,
  StateView,
  StatusBadge,
  type SegmentedOption,
  type StatusTone,
} from '../../design-system/components'
import { fingerprintIntent, useIdempotentIntent } from '../../lib/idempotency'
import { invalidateMoneyQueries } from '../../lib/fintechQueries'
import { useAuthStore } from '../../store/auth'
import { useOrderQueueStore } from '../../store/orderQueue'
import { pushToast } from '../../store/toast'
import { useWsStatusStore } from '../../store/wsStatus'
import { UnreadBadge } from '../chat/ConversationIdentity'
import { useMachineChat } from '../chat/useMachineChat'
import { DepositMethodSelector } from '../payments/DepositMethodSelector'
import { DepositAmountPanel } from '../payments/DepositAmountPanel'
import { DepositQrFlow } from '../payments/DepositQrFlow'
import { useDepositReceiptPrint } from '../payments/useDepositReceiptPrint'
import {
  canSubmitDeposit,
  getDepositMethodOption,
  toDepositApiPaymentMethod,
  type DepositMethod,
} from '../payments/depositModel'
import {
  WorkstationVirtualList,
  COLUMNS,
  COLUMN_STORAGE_KEY,
  getInitialOptionalColumns,
  type ColumnId,
} from './WorkstationVirtualList'
import {
  WORKSTATION_FLAGS,
  WORKSTATION_STATUS,
  formatDuration,
  formatMoney,
  formatStartedAt,
  getWorkstationFlags,
  getWorkstationStatus,
  hasDebt,
  hasLeftServiceDebt,
  interpolateSession,
  matchesWorkstationFilter,
  sessionLabel,
  type WorkstationFilter,
  type WorkstationIconContext,
} from './workstationModel'
import { WorkstationIconGrid } from './WorkstationIconGrid'
import { useRecentlyOff, useRecentlyOffStore } from './recentlyOffStore'
import { useWorkstationReservations } from './useWorkstationReservations'
import { useBookingOccupiedAlerts } from './useBookingOccupiedAlerts'
import { WORKSTATION_MAP_QUERY_KEY, getWorkstationMap } from '../../api/workstationMap'
import { WorkstationMapView } from './map/WorkstationMapView'
import { hostKey, isCashierMapEnabled, parseLayout } from './map/mapModel.ts'
import { PrintTicketDialog } from '../orders/PrintTicketDialog'
import { StaffOrderDialog } from '../orders/StaffOrderDialog'
import { useIntakePaused } from '../shifts/useOrderIntake'
import { CallBellIcon } from './CallBellIcon'
import { InspectorGroup } from './InspectorGroup'
import { WorkstationSummaryCompact } from './WorkstationSummaryCompact'
import { MachineActivityDialog } from './MachineActivityDialog'
import {
  MachineOrderList,
  MachineOrdersCounts,
  MachineServiceDebtList,
  useMachineOrders,
  useMachineServiceDebt,
  useServiceAcceptCleared,
} from './MachineOrdersPanel'
import { machineOrdersWaitingTotal } from './machineOrdersModel'
import { HardwareBlock, hardwareErrorsTitle, num, tempTone, WinLicenseBadge, WinLicenseCell } from './MachineTechExtras'
import { WakeupGroupPanel } from './WakeupGroupPanel'
import { useDragSelect } from './useDragSelect'
import { WorkstationAlertFilters } from './WorkstationAlertFilters'
import { PendingServicePanel } from './PendingServicePanel'
import { PendingServiceChips } from './PendingServiceChips'
import { usePendingServices } from './usePendingServices'
import { ScreenCaptureDialog } from './ScreenCaptureDialog'
import { RemoteDesktopDialog } from './RemoteDesktopDialog'
import { NoVncViewer } from './NoVncViewer'
import type { RemoteStartResult } from '../../api/workstationRealtime'
import './workstations.css'

const RIGHTS = {
  ADMIN_LOGIN: 15,
  RESTART_ALL: 121,
  SHUTDOWN_ALL: 131,
  CLOSE_ALL_APPS: 141,
  INPUT_NEGATIVE_MONEY: 26,
  CHANGE_GROUP: 9414,
  // R_REMOTE_MACHINE (define.h:135) -- menu MFC chup man hinh + dieu khien tu xa (task 2.22r).
  REMOTE_MACHINE: 9415,
  SUSPEND_MACHINE: 94311,
  // RBAC shadow o backend (INT_RBAC_ENFORCE=0, PaymentHandlers.cpp:6366/6553) -- khong chan
  // cung tren may chu, giu de hien thi "Thieu quyen" nhat quan voi cac nut khac.
  POSTPAID_LOGIN: 101,
  PREPAID_LOGIN: 102,
  // R_DEBIT_MONEY_ALLOW_DEBIT (define.h:50) -- RBAC shadow cho /user/credit (PaymentHandlers.cpp:3724).
  CREDIT_MONEY: 242,
  // R_GIVE_MONEY (define.h:34) -- gate that o /user/give-free (PaymentHandlers.cpp:3907-3910).
  GIVE_MONEY: 11,
} as const

// Mau chu khop voi mau badge (.ds-badge--*, controls.css) -- dung de to mau icon/gia tri
// nhiet do o dong tom tat nhom "Phan cung" (khong boc badge vi can gon 1 dong, nhieu muc).
const TONE_TEXT_COLOR: Record<StatusTone, string> = {
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-danger-text)',
  info: 'var(--color-info)',
  neutral: 'var(--color-text-muted)',
}

// UserGroupTypeCode (api/user-groups.ts): 1=anonym 2=member 3=admin 4=staff 5=combo
const USER_GROUP_TYPE = {
  anonym: 1,
  member: 2,
  combo: 5,
} as const

// Phan loai giong cac con so o the thong ke "Su dung" (counts.member/anonym/combo/admin):
// ONLINE + userId===0 la admin, con lai theo userGroupType. Mau o .ws-user-badge--* dung
// chung bien voi cham .ws-summary__dot--* (workstations.css).
type UserKind = 'member' | 'anonym' | 'combo' | 'admin'

const USER_KIND_LABEL: Record<UserKind, string> = {
  member: 'Hội viên',
  anonym: 'Vãng lai',
  combo: 'Combo',
  admin: 'Admin',
}

// Tìm nhanh: giống trang Đặt máy trước (combo chọn trường + ô nhập). "pc" dùng datalist gợi ý tên máy có sẵn.
type WsSearchField = 'pc' | 'user' | 'note'
const WS_SEARCH_PLACEHOLDER: Record<WsSearchField, string> = {
  pc: 'Nhập hoặc chọn tên máy',
  user: 'Nhập hoặc chọn tài khoản',
  note: 'Nhập nội dung ghi chú',
}
const WS_PC_LIST_ID = 'ws-pc-options'

function getUserKind(machine: WorkstationRuntime): UserKind | null {
  if (machine.status === WORKSTATION_STATUS.ONLINE && machine.userId === 0) return 'admin'
  if (machine.userGroupType === USER_GROUP_TYPE.member) return 'member'
  if (machine.userGroupType === USER_GROUP_TYPE.anonym) return 'anonym'
  if (machine.userGroupType === USER_GROUP_TYPE.combo) return 'combo'
  return null
}

type CommandKind =
  | 'logout'
  | 'restart'
  | 'shutdown'
  | 'closeApp'
  | 'adminLogin'
  | 'update'
  | 'wakeup'

// Icon nut trong drawer chi tiet may. Truyen `icon` tuong minh vi Button suy icon
// theo nhan (inferActionIcon) -- "Khoi dong lai" va "Tat may" deu ra cung 1 icon Power,
// "Cap nhat" ra icon luu dia.
const ICON = { size: 18, weight: 'bold' as const, 'aria-hidden': true }

const COMMAND_ICONS: Record<CommandKind, ReactNode> = {
  logout: <Lock {...ICON} />,
  restart: <ArrowsClockwise {...ICON} />,
  shutdown: <Power {...ICON} />,
  closeApp: <XCircle {...ICON} />,
  adminLogin: <UserGear {...ICON} />,
  update: <ArrowCircleUp {...ICON} />,
  wakeup: <Power {...ICON} />,
}

type CommandRequest = {
  kind: CommandKind
  hostNames: string[]
}

type CommandDefinition = {
  label: string
  confirmLabel: string
  description: string
  right?: number
  adminOnly?: boolean
  danger?: boolean
  availableOnly?: boolean
  offlineOnly?: boolean
  blockAnonymPayLater?: boolean
  requiresVerNew?: boolean
  /** Chan khi may dang Sap sang (chua co phien) -- parity WorkstationList.cpp:1804
      (IDR_LOGOUT mac dinh GRAYED, chi nhanh ONLINE moi bat lai, nhanh AVAILABLE khong). */
  blockAvailable?: boolean
}

const COMMANDS: Record<CommandKind, CommandDefinition> = {
  logout: {
    label: 'Đăng xuất',
    confirmLabel: 'Đăng xuất máy',
    description: 'Kết thúc phiên đăng nhập trên các máy đã chọn.',
    danger: true,
    // Parity CWorkstationList::OnMenuWorkstation -- IDR_LOGOUT chi duoc enable cho
    // ANONYM+prepaid hoac Member/Staff/Admin (xem WorkstationList.cpp:1901-1937).
    // Vang lai tra sau PHAI Tinh tien / Cho tinh tien, khong duoc dang xuat thang.
    blockAnonymPayLater: true,
    // Parity WorkstationList.cpp:1804 -- may Sap sang (chua co phien) khong co gi de
    // dang xuat, IDR_LOGOUT mac dinh GRAYED va khong duoc bat lai o nhanh AVAILABLE.
    blockAvailable: true,
  },
  restart: {
    label: 'Khởi động lại',
    confirmLabel: 'Khởi động lại',
    description: 'Gửi lệnh khởi động lại tới từng máy đang kết nối.',
    right: RIGHTS.RESTART_ALL,
    danger: true,
  },
  shutdown: {
    label: 'Tắt máy',
    confirmLabel: 'Tắt máy',
    description: 'Gửi lệnh tắt tới từng máy đang kết nối.',
    right: RIGHTS.SHUTDOWN_ALL,
    danger: true,
  },
  closeApp: {
    label: 'Đóng ứng dụng',
    confirmLabel: 'Đóng ứng dụng',
    description: 'Đóng toàn bộ ứng dụng trên các máy đã chọn.',
    right: RIGHTS.CLOSE_ALL_APPS,
    danger: true,
  },
  adminLogin: {
    label: 'Đăng nhập ADMIN',
    confirmLabel: 'Đăng nhập ADMIN',
    description: 'Mở phiên ADMIN trên máy đang ở trạng thái Sẵn sàng.',
    right: RIGHTS.ADMIN_LOGIN,
    availableOnly: true,
  },
  update: {
    label: 'Nâng cấp',
    confirmLabel: 'Gửi lệnh nâng cấp',
    description: 'Yêu cầu client trên các máy đã chọn cập nhật phiên bản.',
    adminOnly: true,
    requiresVerNew: true,
  },
  wakeup: {
    label: 'Mở máy trạm',
    confirmLabel: 'Mở máy trạm',
    description: 'Gửi gói Wake-on-LAN đánh thức các máy đang tắt/mất kết nối. Chỉ dành cho quản trị viên.',
    adminOnly: true,
    offlineOnly: true,
  },
}

type MoneyAction =
  | 'payout'
  | 'payoutPrepaid'
  | 'payDebit'
  | 'suspend'
  | 'deposit'
  | 'giveFree'
  | 'credit'

type ChangePcMode = 'change' | 'swap'

function executeCommand({ kind, hostNames }: CommandRequest) {
  switch (kind) {
    case 'logout':
      return logoutWorkstations({ hostNames })
    case 'restart':
      return restartWorkstations({ hostNames })
    case 'shutdown':
      return shutdownWorkstations({ hostNames })
    case 'closeApp':
      return closeAppWorkstations({ hostNames })
    case 'adminLogin':
      return adminLoginWorkstations({ hostNames })
    case 'update':
      return updateWorkstationsVersion({ hostNames })
    case 'wakeup':
      return wakeupWorkstations({ hostNames })
  }
}

function commandDisabledReason(
  definition: CommandDefinition,
  machines: WorkstationRuntime[],
  hasRight: (right: number) => boolean,
  isAdmin: boolean,
) {
  if (machines.length === 0) return 'Hãy chọn ít nhất một máy'
  if (definition.adminOnly && !isAdmin) return 'Chỉ quản trị viên được thực hiện'
  if (definition.right && !hasRight(definition.right)) return 'Chưa có quyền'
  if (
    definition.availableOnly &&
    machines.some((machine) => machine.status !== WORKSTATION_STATUS.AVAILABLE)
  ) {
    return 'Chỉ áp dụng cho máy Sẵn sàng'
  }
  if (
    definition.offlineOnly &&
    machines.some(
      (machine) =>
        machine.status !== WORKSTATION_STATUS.DISCONNECT &&
        machine.status !== WORKSTATION_STATUS.WARNING,
    )
  ) {
    return 'Chỉ áp dụng cho máy đang tắt/mất kết nối'
  }
  if (
    definition.blockAvailable &&
    machines.some((machine) => machine.status === WORKSTATION_STATUS.AVAILABLE)
  ) {
    return 'Máy đang Sẵn sàng, không có phiên để đăng xuất'
  }
  if (
    definition.blockAnonymPayLater &&
    machines.some(
      (machine) =>
        machine.userGroupType === USER_GROUP_TYPE.anonym && machine.session && !machine.session.prepaid,
    )
  ) {
    return 'Khách vãng lai trả sau: hãy Tính tiền hoặc đưa vào Chờ tính tiền thay vì đăng xuất'
  }
  if (definition.requiresVerNew && machines.some((machine) => !machine.verNew)) {
    return 'Máy trạm đã ở phiên bản mới nhất'
  }
  return ''
}

/**
 * Nâng cấp hàng loạt (thanh chọn máy): ngoài điều kiện của lệnh "update" (quản trị viên + máy có bản mới),
 * chỉ máy đang rảnh mới được đẩy gói: Sẵn sàng, hoặc đang đăng nhập ADMIN (ONLINE + userId 0) — không cắt phiên của khách.
 */
function bulkUpdateDisabledReason(
  machines: WorkstationRuntime[],
  hasRight: (right: number) => boolean,
  isAdmin: boolean,
) {
  const base = commandDisabledReason(COMMANDS.update, machines, hasRight, isAdmin)
  if (base) return base
  const busy = machines.some(
    (machine) =>
      machine.status !== WORKSTATION_STATUS.AVAILABLE &&
      !(machine.status === WORKSTATION_STATUS.ONLINE && machine.userId === 0),
  )
  return busy ? 'Chỉ nâng cấp máy Sẵn sàng hoặc đang đăng nhập ADMIN' : ''
}

function getExactUser(items: UserAccount[] | undefined, machine: WorkstationRuntime | null) {
  if (!items || !machine) return null
  return (
    items.find((user) => user.userId === machine.userId) ??
    items.find((user) => user.userName === machine.userName) ??
    null
  )
}

// Lý do server trả về khi KHÔNG gửi được lệnh tới 1 máy (WsControlResult.reason) — nói rõ cho thu ngân
// thay vì chỉ "n/m máy thành công". Mã lạ: hiện nguyên mã để còn tra log.
const WS_FAILURE_REASON_LABEL: Record<string, string> = {
  offline: 'máy không kết nối',
  not_available: 'máy chưa ở trạng thái Sẵn sàng',
  send_failed: 'gửi lệnh thất bại',
}

function resultMessage(results: WsControlResult[]) {
  const succeeded = results.filter((item) => item.ok).length
  const base = `${succeeded}/${results.length} máy nhận lệnh thành công`
  const failed = results.filter((item) => !item.ok)
  if (failed.length === 0) return base
  const shown = failed
    .slice(0, 3)
    .map((item) => `${item.hostName}: ${WS_FAILURE_REASON_LABEL[item.reason] ?? (item.reason || 'không rõ lý do')}`)
  const more = failed.length > shown.length ? ` (+${failed.length - shown.length} máy khác)` : ''
  return `${base}. Không gửi được — ${shown.join('; ')}${more}`
}

const GROUP_CHART_ORIENTATION_STORAGE_KEY = 'fnet.workstations.group-chart-orientation.v2'

function getInitialGroupChartOrientation(): 'donut' | 'row' {
  try {
    const stored = window.localStorage.getItem(GROUP_CHART_ORIENTATION_STORAGE_KEY)
    return stored === 'donut' ? 'donut' : 'row'
  } catch {
    return 'row'
  }
}

// Khối thống kê đầu trang: true = thanh thu gọn 1 hàng (mặc định, WorkstationSummaryCompact), false = 3 thẻ đầy đủ.
// v2 (2026-12-29): đổi mặc định từ "đầy đủ" sang "thu gọn". Phải nâng khóa vì bản v1 đã ghi '0' (mặc định cũ) vào mọi trình duyệt
// từng mở trang — giữ v1 thì không ai thấy mặc định mới. Sau lần đầu, lựa chọn của người dùng vẫn được nhớ như cũ.
const SUMMARY_COMPACT_STORAGE_KEY = 'fnet.workstations.summary-compact.v2'

function getInitialSummaryCompact(): boolean {
  try {
    return window.localStorage.getItem(SUMMARY_COMPACT_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

// Chế độ xem danh sách máy — như MFC (LVS_ICON / LVS_REPORT): 'icons' = lưới ô máy, 'details' = bảng chi tiết (mặc định).
type WorkstationViewMode = 'icons' | 'details'
const VIEW_MODE_STORAGE_KEY = 'fnet.workstations.view-mode.v1'

// Thanh chọn kiểu hiển thị GỘP 3 nút: Chi tiết / Biểu tượng / Sơ đồ. Bên dưới vẫn là hai trạng thái đã lưu sẵn
// (viewMode + iconLayout) nên không đổi khóa localStorage: Chi tiết = details; Biểu tượng = icons + flat; Sơ đồ = icons + map.
type WorkstationDisplayMode = 'details' | 'icons' | 'map'

function getInitialViewMode(): WorkstationViewMode {
  try {
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === 'icons' ? 'icons' : 'details'
  } catch {
    return 'details'
  }
}

// Chế độ Biểu tượng khi quán ĐÃ vẽ sơ đồ (Cài đặt → Sơ đồ máy trạm): 'map' = đặt máy đúng ô sơ đồ (mặc định), 'flat' = lưới phẳng.
type IconLayoutMode = 'map' | 'flat'
const ICON_LAYOUT_STORAGE_KEY = 'fnet.workstations.icon-layout.v1'


function getInitialIconLayout(): IconLayoutMode {
  try {
    return window.localStorage.getItem(ICON_LAYOUT_STORAGE_KEY) === 'flat' ? 'flat' : 'map'
  } catch {
    return 'map'
  }
}

const DONUT_RADIUS = 15.9155
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

export function WorkstationWorkspace() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const connected = useWsStatusStore((state) => state.connected)
  const hasRight = useAuthStore((state) => state.hasRight)
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const staffName = useAuthStore((state) => state.staffName)
  // task 2.22r: hasRight da tinh ca admin. Chup man hinh/remote di qua WS => can realtime da noi.
  const canRemoteMachine = hasRight(RIGHTS.REMOTE_MACHINE)
  const remoteDisabledReason = !canRemoteMachine
    ? `Thiếu quyền ${RIGHTS.REMOTE_MACHINE}`
    : !connected
      ? 'Realtime chưa kết nối'
      : null
  const setOrderHost = useOrderQueueStore((state) => state.setHostName)
  const setOrderCustomerName = useOrderQueueStore((state) => state.setCustomerNameFilter)
  const setOrderInitialView = useOrderQueueStore((state) => state.setInitialView)

  const snapshotQuery = useQuery({
    queryKey: ['workstations'],
    queryFn: getWorkstationsRuntime,
    refetchInterval: connected ? 30_000 : 5_000,
  })
  const registeredQuery = useQuery({
    queryKey: ['workstations-registered'],
    queryFn: getRegisteredWorkstations,
    staleTime: 60_000, // danh sach DB doi cham, khong can poll nhu runtime
  })
  const groupsQuery = useQuery({
    queryKey: ['machine-groups'],
    queryFn: getMachineGroups,
  })
  const paymentWaitQuery = useQuery({
    queryKey: ['payment-wait'],
    queryFn: getPaymentWaitLogs,
    refetchInterval: connected ? 30_000 : 10_000,
  })

  const snapshot = Array.isArray(snapshotQuery.data) ? null : snapshotQuery.data
  const allMachines = useMemo(() => snapshot?.items ?? [], [snapshot])
  const isServiceAcceptCleared = useServiceAcceptCleared(allMachines, connected)
  const [now, setNow] = useState(() => Date.now())
  // Icon trạng thái (task ws-status-icons): máy vừa tắt trong phiên xem + đặt chỗ. Cả hai chỉ là phần bổ sung cho icon.
  const isJustOff = useRecentlyOff(allMachines)
  const acknowledgeOff = useRecentlyOffStore((state) => state.acknowledge)
  const reservations = useWorkstationReservations(now)
  // Đơn đặt máy đã duyệt sắp tới giờ vào mà máy còn người khác dùng ⇒ nút "Máy đặt trước đang dùng" (WorkstationAlertFilters).
  const occupiedAlerts = useBookingOccupiedAlerts(allMachines, snapshot?.serverTimeMs ?? null, now)
  const getIconContext = useCallback(
    (machine: WorkstationRuntime): WorkstationIconContext => ({
      justOff: isJustOff(machine.hostName),
      reservation: reservations.get(machine.hostName.toUpperCase()) ?? null,
      serviceAcceptCleared: isServiceAcceptCleared(machine),
    }),
    [isJustOff, reservations, isServiceAcceptCleared],
  )
  const [viewMode, setViewMode] = useState<WorkstationViewMode>(getInitialViewMode)
  const [iconLayout, setIconLayout] = useState<IconLayoutMode>(getInitialIconLayout)
  // Sơ đồ máy trạm (task ws-map): tải cả khi đang ở Chi tiết (để biết có nút "Sơ đồ" hay không), nhưng chỉ poll lại khi đang xem Biểu tượng.
  // Lỗi / server cũ chưa có route ⇒ coi như chưa có sơ đồ.
  const mapQuery = useQuery({
    queryKey: WORKSTATION_MAP_QUERY_KEY,
    queryFn: getWorkstationMap,
    staleTime: 30_000,
    refetchInterval: (query) => (query.state.status === 'error' || viewMode !== 'icons' ? false : 60_000),
    retry: false,
  })
  // Quản trị viên tắt "Dùng sơ đồ tại thu ngân" (Quản lý → Sơ đồ phòng máy) ⇒ coi như chưa có sơ đồ: ẩn nút chuyển, chỉ hiện lưới phẳng.
  const mapLayout = useMemo(() => {
    const parsed = mapQuery.data?.exists ? parseLayout(mapQuery.data.layout) : null
    return parsed && isCashierMapEnabled(parsed) ? parsed : null
  }, [mapQuery.data])
  const [filter, setFilter] = useState<WorkstationFilter>('all')
  const [searchField, setSearchField] = useState<WsSearchField>('pc')
  const [search, setSearch] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [groupId, setGroupId] = useState(0)
  const [optionalColumns, setOptionalColumns] = useState(getInitialOptionalColumns)
  const [groupChartOrientation, setGroupChartOrientation] = useState<'donut' | 'row'>(getInitialGroupChartOrientation)
  const [summaryCompact, setSummaryCompact] = useState(getInitialSummaryCompact)
  const groupScrollRef = useRef<HTMLDivElement | null>(null)
  const [groupScrollState, setGroupScrollState] = useState({ canLeft: false, canRight: false })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [inspectorHost, setInspectorHost] = useState<string | null>(null)
  const [activityOpen, setActivityOpen] = useState(false)
  const [noteExpanded, setNoteExpanded] = useState(false)
  const [pendingCommand, setPendingCommand] = useState<CommandKind | null>(null)
  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [targetGroupId, setTargetGroupId] = useState(0)
  const [noteDialogOpen, setNoteDialogOpen] = useState(false)
  const [note, setNote] = useState('')
  const [lockLogin, setLockLogin] = useState(false)
  const [showLockScreen, setShowLockScreen] = useState(false)
  const [moneyAction, setMoneyAction] = useState<MoneyAction | null>(null)
  const [moneyAmount, setMoneyAmount] = useState<number | null>(null)
  // Id thông báo "xin nạp tiền" đang được xử lý bằng hộp Nạp tiền này (rỗng = nạp tay từ bảng máy).
  const [depositRequestIds, setDepositRequestIds] = useState<string[]>([])
  const [depositMethod, setDepositMethod] = useState<DepositMethod>('cash')
  const [depositQrActive, setDepositQrActive] = useState(false)
  const [moneyNote, setMoneyNote] = useState('')
  const [paymentWaitOpen, setPaymentWaitOpen] = useState(false)
  const [wakeupOpen, setWakeupOpen] = useState(false)
  const [wakeupSearch, setWakeupSearch] = useState('')
  const [wakeupChecked, setWakeupChecked] = useState<Set<string>>(new Set())
  const [wakeupResults, setWakeupResults] = useState<WsControlResult[]>([])
  // Nhóm máy mặc định mở (cần thấy máy để chọn); chỉ nhóm bị bấm thu gọn mới có khoá.
  const [wakeupClosedGroups, setWakeupClosedGroups] = useState<Record<number, boolean>>({})
  const [deactivateConfirmOpen, setDeactivateConfirmOpen] = useState(false)
  const [payoutWaitLog, setPayoutWaitLog] = useState<PaymentWaitLog | null>(null)
  const [continueWaitLog, setContinueWaitLog] = useState<PaymentWaitLog | null>(null)
  const [continueTarget, setContinueTarget] = useState('')
  const [changePcOpen, setChangePcOpen] = useState(false)
  const [changePcMode, setChangePcMode] = useState<ChangePcMode>('change')
  const [changePcTarget, setChangePcTarget] = useState('')
  const [prepaidOpen, setPrepaidOpen] = useState(false)
  const [prepaidAmount, setPrepaidAmount] = useState<number | null>(20_000)
  const [anonymLoginOpen, setAnonymLoginOpen] = useState<'prepaid' | 'payLater' | null>(null)
  const [loginPriceId, setLoginPriceId] = useState<number | ''>('')
  const [loginPriceAppRentId, setLoginPriceAppRentId] = useState<number | ''>('')
  const [loginChargeMoney, setLoginChargeMoney] = useState<number | null>(20_000)
  const [messageDialogOpen, setMessageDialogOpen] = useState(false)
  const [messageTargets, setMessageTargets] = useState<string[]>([])
  const [noteTargets, setNoteTargets] = useState<string[]>([])
  const [messageText, setMessageText] = useState('')
  const [appsDialogOpen, setAppsDialogOpen] = useState(false)
  // task 2.22r-B: may dang mo hop thoai "Xem man hinh" (null = dong).
  const [screenHost, setScreenHost] = useState<string | null>(null)
  // task 2.22r-C/D: hop thoai "Dieu khien tu xa" + phien noVNC dang mo (ve/mat khau chi o RAM).
  const [remoteHost, setRemoteHost] = useState<string | null>(null)
  const [noVncSession, setNoVncSession] = useState<(RemoteStartResult & { startedAt: number }) | null>(null)
  const [appsList, setAppsList] = useState<WorkstationApp[] | null>(null)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [anonymInfoOpen, setAnonymInfoOpen] = useState(false)
  const [staffOrderOpen, setStaffOrderOpen] = useState(false)
  const [printDetailIds, setPrintDetailIds] = useState<number[] | null>(null)
  const [anonymDraft, setAnonymDraft] = useState<AnonymousDetailPayload>({ name: '', idCard: '', address: '' })
  const [anonymDraftError, setAnonymDraftError] = useState<string | null>(null)
  const [anonymSearch, setAnonymSearch] = useState('')
  const moneyIntent = useIdempotentIntent('workstation-workspace-money')
  const depositPrint = useDepositReceiptPrint()
  const paymentWaitPayoutIntent = useIdempotentIntent('payment-wait-payout')
  const paymentWaitContinueIntent = useIdempotentIntent('payment-wait-continue')
  const changePcIntent = useIdempotentIntent('workstation-change-pc')
  const prepaidIntent = useIdempotentIntent('workstation-change-prepaid')
  const anonymLoginIntent = useIdempotentIntent('workstation-anonym-login')
  const reloginIntent = useIdempotentIntent('workstation-relogin')
  const [reloginOpen, setReloginOpen] = useState(false)

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify([...optionalColumns]))
  }, [optionalColumns])

  useEffect(() => {
    window.localStorage.setItem(GROUP_CHART_ORIENTATION_STORAGE_KEY, groupChartOrientation)
  }, [groupChartOrientation])

  useEffect(() => {
    try {
      window.localStorage.setItem(SUMMARY_COMPACT_STORAGE_KEY, summaryCompact ? '1' : '0')
    } catch {
      // Trình duyệt chặn lưu trữ: vẫn dùng được, chỉ không nhớ lựa chọn sau lần tải lại.
    }
  }, [summaryCompact])

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode)
    } catch {
      // Trình duyệt chặn lưu trữ: vẫn dùng được, chỉ không nhớ chế độ xem sau lần tải lại.
    }
  }, [viewMode])

  useEffect(() => {
    try {
      window.localStorage.setItem(ICON_LAYOUT_STORAGE_KEY, iconLayout)
    } catch {
      // Trình duyệt chặn lưu trữ: vẫn dùng được, chỉ không nhớ lựa chọn Sơ đồ / Lưới.
    }
  }, [iconLayout])

  // Menu "Hiển thị cột" là <details> nên không tự đóng: bấm ra ngoài hoặc nhấn Esc thì đóng lại.
  const columnsMenuRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const menu = columnsMenuRef.current
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const menu = columnsMenuRef.current
      if (event.key !== 'Escape' || !menu?.open) return
      menu.open = false
      menu.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const toggleColumn = (id: ColumnId) => {
    setOptionalColumns((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const visibleColumns = useMemo(
    () => COLUMNS.filter((column) => column.required || optionalColumns.has(column.id)),
    [optionalColumns],
  )

  const elapsedSeconds =
    snapshotQuery.dataUpdatedAt > 0 ? (now - snapshotQuery.dataUpdatedAt) / 1_000 : 0

  const pcNameOptions = useMemo(
    () => Array.from(new Set(allMachines.map((machine) => machine.hostName))),
    [allMachines],
  )
  // Gợi ý tài khoản: những tài khoản đang có trên các máy (tập cố định từ snapshot, không phải gõ mò).
  const userNameOptions = useMemo(
    () =>
      Array.from(new Set(allMachines.map((machine) => machine.userName?.trim()).filter((name): name is string => Boolean(name)))).sort(
        (a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }),
      ),
    [allMachines],
  )

  const filteredMachines = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('vi')
    return allMachines
      .filter((machine) => matchesWorkstationFilter(machine, filter, { isServiceAcceptCleared }))
      .filter((machine) => groupId === 0 || machine.machineGroupId === groupId)
      .filter((machine) => {
        if (!needle) return true
        const value = searchField === 'pc' ? machine.hostName : searchField === 'user' ? machine.userName : machine.note
        return String(value ?? '').toLocaleLowerCase('vi').includes(needle)
      })
      .sort((left, right) =>
        left.hostName.localeCompare(right.hostName, 'vi', { numeric: true }),
      )
  }, [allMachines, filter, groupId, search, searchField, isServiceAcceptCleared])
  // Sơ đồ: bộ lọc KHÔNG dời máy, chỉ làm mờ máy không khớp ⇒ cần tập tên máy đang khớp bộ lọc.
  const visibleHosts = useMemo(() => new Set(filteredMachines.map((machine) => hostKey(machine.hostName))), [filteredMachines])
  const hasActiveFilter = filter !== 'all' || groupId !== 0 || search.trim() !== ''
  // Dùng chung cho cả hai chế độ xem (bảng chi tiết / lưới biểu tượng).
  const machineListEmptyState = hasActiveFilter ? (
    <StateView
      title="Không có máy phù hợp"
      description="Hãy đổi bộ lọc hoặc từ khóa tìm kiếm."
      action={<Button onClick={() => { setSearch(''); setGroupId(0); setFilter('all') }}>Xóa bộ lọc</Button>}
    />
  ) : (
    <StateView title="Chưa có máy trạm nào" />
  )

  const selectedMachines = useMemo(
    () => allMachines.filter((machine) => selected.has(machine.hostName)),
    [allMachines, selected],
  )
  const inspectedMachine =
    allMachines.find((machine) => machine.hostName === inspectorHost) ?? null
  // Nhắn tin MỘT máy qua Chat Center (chat v2); `ready=false` (cờ tắt / server cũ) ⇒ dùng hộp thoại tin nhắn cũ.
  const machineChat = useMachineChat(inspectedMachine)
  const status = inspectedMachine ? getWorkstationStatus(inspectedMachine) : null
  const flags = inspectedMachine
    ? getWorkstationFlags(inspectedMachine, { hideServiceAccept: isServiceAcceptCleared(inspectedMachine) })
    : []
  const userKind = inspectedMachine ? getUserKind(inspectedMachine) : null
  // ADMIN login dung userId=0 (WorkstationHandlers.cpp:657) -- khong phai khach hang
  // tra tien, nen khong co Tinh tien/Chuyen may/Dich vu (parity WorkstationList.cpp
  // EnableMenuItem IDR_PAYOUT/IDR_CHANGE_WS/IDR_SERVICE_ORDER chi cho session khach that).
  const isAdminSession = Boolean(
    inspectedMachine &&
      inspectedMachine.status === WORKSTATION_STATUS.ONLINE &&
      inspectedMachine.userId === 0,
  )
  // Máy AVAILABLE còn phiên khách vãng lai trước chưa tính tiền (client restart bất ngờ): server bật
  // HAVE_NOT_PAID khi CheckingPaid > 0. MFC (WorkstationList.cpp:1856-1878) khi đó KHÔNG cho Đăng nhập
  // trả sau/trả trước, chỉ bật Đăng nhập lại + Tính tiền (+ Đăng nhập ADMIN ở nhóm riêng).
  const pendingSettle = Boolean(
    inspectedMachine &&
      inspectedMachine.status === WORKSTATION_STATUS.AVAILABLE &&
      hasDebt(inspectedMachine),
  )
  const clock = inspectedMachine
    ? interpolateSession(inspectedMachine, elapsedSeconds)
    : { used: null, remaining: null }
  // "Tam dung" (badge flags.ts:147) -- khi client pause, khoa toan bo thao tac tren may
  // nay tru Bat may tu xa (thao tac duy nhat hop ly khi khong ro trang thai client that).
  const isPaused = Boolean(
    inspectedMachine && (inspectedMachine.flagMask & WORKSTATION_FLAGS.CLIENT_PAUSE) !== 0,
  )
  // task work-shift S3b-FE: dừng nhận đơn (kiểm kho) ⇒ khoá nút "Tạo đơn" của nhân viên (lớp UX; máy chủ chốt chặn ở S4b).
  const intakePaused = useIntakePaused()

  useEffect(() => {
    setNoteExpanded(false)
  }, [inspectorHost])

  const userQuery = useQuery({
    queryKey: ['workstation-user', inspectedMachine?.userId, inspectedMachine?.userName],
    queryFn: () => getUsers('member', 20, 0, inspectedMachine?.userName ?? ''),
    enabled: Boolean(inspectedMachine?.userId && inspectedMachine?.userName),
  })
  const exactUser = getExactUser(userQuery.data?.items, inspectedMachine)
  const assignedAnonymId = inspectedMachine?.session?.anonymId ?? null
  const assignedAnonymQuery = useQuery({
    queryKey: ['anonym-detail', assignedAnonymId],
    queryFn: () => anonymsApi.getById(assignedAnonymId as number),
    enabled: Boolean(assignedAnonymId),
  })
  // Query tach khoi HardwareBlock (chi mount luc nhom "Phan cung" mo rong) -- can o day
  // de hien tom tat nhiet do CPU/GPU ngay ca khi nhom dang thu gon. Cung queryKey nen
  // React Query dung chung cache, khong goi API 2 lan.
  const hardwareQuery = useQuery({
    queryKey: ['workstation-hardware', inspectedMachine?.hostName],
    queryFn: () => getWorkstationHardware(inspectedMachine!.hostName),
    enabled: Boolean(inspectedMachine),
    staleTime: 15_000,
  })
  const hw = hardwareQuery.data?.hardware ?? null
  // Phan hwm.exe lay hong o lan gui gan nhat -> icon canh bao o dong tom tat (thay ca khi thu gon).
  const hwErrorsTitle = hardwareErrorsTitle(hw?.errors)
  const {
    view: machineOrders,
    isLoading: machineOrdersLoading,
    error: machineOrdersError,
  } = useMachineOrders(
    inspectedMachine?.hostName ?? null,
    Boolean(inspectedMachine?.session) && !isAdminSession,
    connected,
  )
  // Máy AVAILABLE còn nợ dịch vụ đã duyệt của khách trước. MFC bật IDR_SERVICE_ORDER theo
  // CheckServiceDebit (WorkstationList.cpp:1886-1892), không phụ thuộc phiên trước còn nợ giờ hay không.
  // ⚠️ Cờ SERVICE_ACCEPT KHÔNG đủ tin khi máy còn giữ UserId của khách trước: server bật nó vô điều kiện
  // ở nhánh có user (WorkstationHandlers.cpp:580, parity AddRowToList:625). Vì vậy cờ chỉ để quyết định
  // có ĐI TÌM đơn hay không; nhóm chỉ hiện khi thật sự tìm thấy dòng nợ.
  const serviceDebtCandidate = Boolean(
    inspectedMachine &&
      inspectedMachine.status === WORKSTATION_STATUS.AVAILABLE &&
      inspectedMachine.flagMask & WORKSTATION_FLAGS.SERVICE_ACCEPT,
  )
  const serviceDebt = useMachineServiceDebt(
    inspectedMachine?.hostName ?? null,
    inspectedMachine?.userId ?? 0,
    serviceDebtCandidate,
    connected,
  )
  const hasServiceDebt =
    serviceDebtCandidate && (serviceDebt.isLoading || Boolean(serviceDebt.error) || serviceDebt.lines.length > 0)
  const anonymSearchQuery = useQuery({
    queryKey: ['anonyms', 'search', anonymSearch],
    queryFn: () => anonymsApi.getList(anonymSearch || undefined),
    enabled: anonymInfoOpen && !assignedAnonymId,
  })
  const loginOptionsQuery = useQuery({
    queryKey: ['anonym-payafter-options', inspectedMachine?.machineGroupId, loginPriceId || undefined],
    queryFn: () => anonymsApi.getPayAfterOptions(inspectedMachine!.machineGroupId, loginPriceId || undefined),
    enabled: Boolean(inspectedMachine) && anonymLoginOpen !== null,
  })
  useEffect(() => {
    if (anonymLoginOpen && loginPriceId === '' && loginOptionsQuery.data) {
      setLoginPriceId(loginOptionsQuery.data.selectedPriceId)
    }
  }, [anonymLoginOpen, loginPriceId, loginOptionsQuery.data])
  const availableMachines = useMemo(
    () =>
      allMachines.filter(
        (machine) => machine.status === WORKSTATION_STATUS.AVAILABLE,
      ),
    [allMachines],
  )
  const changePcTargets = useMemo(() => {
    if (!inspectedMachine) return []
    return allMachines.filter((machine) => {
      if (machine.hostName === inspectedMachine.hostName) return false
      return changePcMode === 'change'
        ? machine.status === WORKSTATION_STATUS.AVAILABLE
        : machine.status === WORKSTATION_STATUS.ONLINE
    })
  }, [allMachines, changePcMode, inspectedMachine])

  const commandMutation = useMutation({
    mutationFn: async (request: CommandRequest) => {
      const response = await executeCommand(request)
      return response.results
    },
    onSuccess: (results) => {
      pushToast(resultMessage(results), results.every((item) => item.ok) ? 'success' : 'info')
      setPendingCommand(null)
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  // Mutation RIENG cho drawer "Bat may tu xa" -- KHONG tai dung commandMutation/
  // executeCommand(kind:'wakeup'): duong do di qua commandDisabledReason nhan
  // WorkstationRuntime (co status tu RAM), con may trong drawer nay co the chua
  // tung connect (khong co object RAM), kieu RegisteredWorkstation khong khop.
  const wakeupDrawerMutation = useMutation({
    mutationFn: (hostNames: string[]) => wakeupWorkstations({ hostNames }),
    onSuccess: ({ results }) => {
      setWakeupResults(results)
      pushToast(resultMessage(results), results.every((item) => item.ok) ? 'success' : 'info')
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const deactivateMutation = useMutation({
    mutationFn: (hostNames: string[]) => deactivateWorkstations({ hostNames }),
    onSuccess: ({ affectedRows, skipped }) => {
      setDeactivateConfirmOpen(false)
      setWakeupChecked(new Set())
      pushToast(
        skipped.length > 0
          ? `Đã vô hiệu hoá ${affectedRows} máy. Bỏ qua ${skipped.length} máy đang online: ${skipped.map((s) => s.hostName).join(', ')}.`
          : `Đã vô hiệu hoá ${affectedRows} máy.`,
        skipped.length > 0 ? 'info' : 'success',
      )
      void queryClient.invalidateQueries({ queryKey: ['workstations-registered'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const groupMutation = useMutation({
    mutationFn: () =>
      bulkChangeWorkstationGroup({
        hostNames: selectedMachines.map((machine) => machine.hostName),
        machineGroupId: targetGroupId,
      }),
    onSuccess: ({ results }) => {
      setGroupDialogOpen(false)
      pushToast(resultMessage(results), results.every((item) => item.ok) ? 'success' : 'info')
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const noteMutation = useMutation({
    mutationFn: () =>
      updateWorkstationNote({
        hostNames: noteTargets,
        note: note.trim(),
        lockLogin,
        showLockScreen,
      }),
    onSuccess: ({ results, fn1 }) => {
      setNoteDialogOpen(false)
      if (!fn1 && (lockLogin || showLockScreen)) {
        pushToast('Ghi chú đã lưu; khóa màn hình không bật vì máy chủ chưa có FN1.', 'info')
      } else {
        pushToast(resultMessage(results), results.every((item) => item.ok) ? 'success' : 'info')
      }
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const messageMutation = useMutation({
    mutationFn: () => sendWorkstationMessage({ hostNames: messageTargets, message: messageText.trim() }),
    onSuccess: ({ results }) => {
      setMessageDialogOpen(false)
      setMessageText('')
      pushToast(resultMessage(results), results.every((item) => item.ok) ? 'success' : 'info')
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const appsQueryMutation = useMutation({
    mutationFn: (hostName: string) => getWorkstationApps(hostName),
    onSuccess: (apps) => {
      setAppsList(apps)
      setAppsError(null)
    },
    onError: (error) => {
      setAppsError(error.message)
      setAppsList(null)
    },
  })

  const closeAppMutation = useMutation({
    mutationFn: (payload: { app: WorkstationApp } | { all: true }) => {
      if (!inspectedMachine) throw new Error('Chưa chọn máy')
      return 'all' in payload
        ? closeAllWorkstationApps(inspectedMachine.hostName)
        : closeWorkstationApp(inspectedMachine.hostName, payload.app)
    },
    onSuccess: () => {
      pushToast('Đã gửi lệnh đóng ứng dụng.', 'success')
      if (inspectedMachine) appsQueryMutation.mutate(inspectedMachine.hostName)
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const moneyMutation = useMutation({
    mutationFn: async () => {
      if (!moneyAction || !inspectedMachine) throw new Error('Chưa chọn giao dịch')
      const base = {
        action: moneyAction,
        hostName: inspectedMachine.hostName,
        userId: inspectedMachine.userId,
        amount: moneyAmount,
        depositMethod: moneyAction === 'deposit' ? depositMethod : undefined,
        note: moneyNote.trim(),
      }
      const idem = moneyIntent.getKey(fingerprintIntent(base))
      switch (moneyAction) {
        case 'payout':
          return payoutWorkstation({
            machine: inspectedMachine.hostName,
            note: moneyNote.trim() || undefined,
            idem,
          })
        case 'payoutPrepaid':
          return payoutPrepaidWorkstation({
            userId: inspectedMachine.userId,
            note: moneyNote.trim() || undefined,
            idem,
          })
        case 'payDebit':
          return payDebitWorkstation({
            userId: inspectedMachine.userId,
            machine: inspectedMachine.hostName,
            note: moneyNote.trim() || undefined,
            idem,
          })
        case 'suspend':
          return suspendWorkstation({
            hostName: inspectedMachine.hostName,
            note: moneyNote.trim() || undefined,
            idem,
          })
        case 'deposit':
          if (!exactUser || !moneyAmount) throw new Error('Số tiền nạp không hợp lệ')
          if (
            !canSubmitDeposit(
              depositMethod,
              moneyAmount,
              hasRight(RIGHTS.INPUT_NEGATIVE_MONEY),
            )
          ) {
            throw new Error(
              'Số tiền hoặc phương thức nạp không hợp lệ',
            )
          }
          return usersApi.deposit({
            userId: exactUser.userId,
            chargeMoney: moneyAmount,
            paymentMethod: toDepositApiPaymentMethod(depositMethod),
            idem,
          })
        case 'giveFree':
          if (!moneyAmount) throw new Error('Số tiền tặng không hợp lệ')
          return usersApi.giveFree({
            userId: inspectedMachine.userId,
            giveMoney: moneyAmount,
            idem,
          })
        case 'credit':
          if (!moneyAmount || moneyAmount <= 0) throw new Error('Số tiền cho mượn không hợp lệ')
          return usersApi.credit({
            userId: inspectedMachine.userId,
            borrowMoney: moneyAmount,
            idem,
          })
      }
    },
    onSuccess: () => {
      // In phiếu nạp (nếu bật) TRƯỚC khi state bị xoá. Tiền đã ghi — in lỗi không ảnh hưởng giao dịch.
      if (moneyAction === 'deposit' && exactUser) {
        depositPrint.print({
          username: exactUser.userName,
          amount: moneyAmount,
          method: depositMethod,
          machine: inspectedMachine?.hostName,
        })
      }
      // Nạp xong từ dòng "Khách xin nạp tiền" ở khung Dịch vụ chờ ⇒ đánh dấu thông báo đã xử lý (best-effort:
      // tiền đã ghi, lỗi đồng bộ trạng thái thông báo không được làm hỏng kết quả).
      if (moneyAction === 'deposit' && depositRequestIds.length > 0) {
        updateOperationNotificationState('resolve', depositRequestIds)
          .catch(() => undefined)
          .finally(() => void queryClient.invalidateQueries({ queryKey: OPERATIONS_NOTIFICATIONS_QUERY_KEY }))
      }
      setDepositRequestIds([])
      moneyIntent.clearKey()
      setMoneyAction(null)
      setMoneyAmount(null)
      setDepositMethod('cash')
      setDepositQrActive(false)
      setMoneyNote('')
      pushToast('Giao dịch đã hoàn tất và dữ liệu đang được làm mới.', 'success')
      void invalidateMoneyQueries(queryClient)
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const reloginMutation = useMutation({
    mutationFn: () => {
      if (!inspectedMachine) throw new Error('Chưa chọn máy')
      const payload = { hostName: inspectedMachine.hostName }
      return reloginWorkstation({ ...payload, idem: reloginIntent.getKey(fingerprintIntent(payload)) })
    },
    onSuccess: () => {
      reloginIntent.clearKey()
      setReloginOpen(false)
      pushToast('Đã đăng nhập lại phiên trước cho máy.', 'success')
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const paymentWaitPayoutMutation = useMutation({
    mutationFn: (log: PaymentWaitLog) =>
      payoutPaymentWait({
        paymentWaitIds: [log.id],
        idem: paymentWaitPayoutIntent.getKey(
          fingerprintIntent({
            paymentWaitIds: [log.id],
            transferUserId: 0,
          }),
        ),
      }),
    onSuccess: (response) => {
      paymentWaitPayoutIntent.clearKey()
      const duplicated = response.duplicatedCount
      pushToast(
        duplicated
          ? `Phiên đã được xử lý trước đó (${duplicated} giao dịch trùng).`
          : `Đã thu ${formatMoney(response.totalCollected)}.`,
        duplicated ? 'info' : 'success',
      )
      void invalidateMoneyQueries(queryClient)
      setPayoutWaitLog(null)
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const paymentWaitContinueMutation = useMutation({
    mutationFn: () => {
      if (!continueWaitLog || !continueTarget) {
        throw new Error('Hãy chọn máy mới đang Sẵn sàng')
      }
      return continuePaymentWait({
        paymentWaitId: continueWaitLog.id,
        newHostName: continueTarget,
        idem: paymentWaitContinueIntent.getKey(
          fingerprintIntent({
            paymentWaitId: continueWaitLog.id,
            newHostName: continueTarget,
          }),
        ),
      })
    },
    onSuccess: () => {
      paymentWaitContinueIntent.clearKey()
      setContinueWaitLog(null)
      setContinueTarget('')
      pushToast('Đã chuyển phiên chờ sang máy mới.', 'success')
      void queryClient.invalidateQueries({ queryKey: ['payment-wait'] })
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const changePcMutation = useMutation({
    mutationFn: () => {
      if (!inspectedMachine || !changePcTarget) {
        throw new Error('Hãy chọn máy đích')
      }
      return changeWorkstationPc({
        oldMachine: inspectedMachine.hostName,
        newMachine: changePcTarget,
        mode: changePcMode,
        idem: changePcIntent.getKey(
          fingerprintIntent({
            oldMachine: inspectedMachine.hostName,
            newMachine: changePcTarget,
            mode: changePcMode,
          }),
        ),
      })
    },
    onSuccess: () => {
      changePcIntent.clearKey()
      setChangePcOpen(false)
      setChangePcTarget('')
      pushToast(
        changePcMode === 'change' ? 'Đã chuyển phiên sang máy mới.' : 'Đã hoán đổi hai máy.',
        'success',
      )
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const prepaidMutation = useMutation({
    mutationFn: () => {
      if (!inspectedMachine || !prepaidAmount || prepaidAmount <= 0) {
        throw new Error('Số tiền trả trước không hợp lệ')
      }
      return changeSessionToPrepaid({
        machine: inspectedMachine.hostName,
        chargeMoney: prepaidAmount,
        idem: prepaidIntent.getKey(
          fingerprintIntent({
            machine: inspectedMachine.hostName,
            chargeMoney: prepaidAmount,
          }),
        ),
      })
    },
    onSuccess: () => {
      prepaidIntent.clearKey()
      setPrepaidOpen(false)
      pushToast('Đã chuyển phiên sang trả trước.', 'success')
      void invalidateMoneyQueries(queryClient)
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  const anonymLoginMutation = useMutation({
    mutationFn: () => {
      if (!inspectedMachine) throw new Error('Chưa chọn máy')
      if (!loginPriceId) throw new Error('Chưa chọn nhóm giá')
      const priceAppRentId = loginPriceAppRentId || undefined
      if (anonymLoginOpen === 'prepaid') {
        if (!loginChargeMoney || loginChargeMoney <= 0) throw new Error('Số tiền trả trước không hợp lệ')
        return loginWorkstationPrepaid({
          hostName: inspectedMachine.hostName,
          priceId: loginPriceId,
          priceAppRentId,
          chargeMoney: loginChargeMoney,
          idem: anonymLoginIntent.getKey(
            fingerprintIntent({
              hostName: inspectedMachine.hostName,
              priceId: loginPriceId,
              priceAppRentId,
              chargeMoney: loginChargeMoney,
            }),
          ),
        })
      }
      return loginWorkstationPayLater({
        hostName: inspectedMachine.hostName,
        priceId: loginPriceId,
        priceAppRentId,
        idem: anonymLoginIntent.getKey(
          fingerprintIntent({ hostName: inspectedMachine.hostName, priceId: loginPriceId, priceAppRentId }),
        ),
      })
    },
    onSuccess: () => {
      anonymLoginIntent.clearKey()
      pushToast(
        anonymLoginOpen === 'prepaid' ? 'Đã đăng nhập khách trả tiền trước.' : 'Đã đăng nhập khách trả tiền sau.',
        'success',
      )
      setAnonymLoginOpen(null)
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error) => pushToast(error.message, 'error'),
  })

  // Sua thong tin CCCD/ten/dia chi cua ban ghi AnonymousTb DANG GAN cho phien nay
  // (parity CAnonyInfoDlg::OnBnClickedBtnUpdate khi m_ulAnonymId > 0).
  const anonymUpdateMutation = useMutation({
    mutationFn: () => {
      const validation = validateAnonymousDetail(anonymDraft)
      if (validation) throw new Error(validation)
      if (!assignedAnonymId) throw new Error('Không xác định được hồ sơ cần sửa')
      return anonymsApi.update({
        id: assignedAnonymId,
        name: anonymDraft.name.trim(),
        idCard: anonymDraft.idCard.trim(),
        address: anonymDraft.address.trim(),
      })
    },
    onSuccess: () => {
      pushToast('Đã cập nhật thông tin khách vãng lai.', 'success')
      setAnonymInfoOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['anonym-detail', assignedAnonymId] })
      void queryClient.invalidateQueries({ queryKey: ['anonyms'] })
    },
    onError: (error: Error) => setAnonymDraftError(error.message),
  })

  // Gan 1 ho so da co san vao phien dang mo (parity CAnonyInfoDlg chon tu danh sach).
  const anonymAssignMutation = useMutation({
    mutationFn: (anonymId: number) => {
      if (!inspectedMachine) throw new Error('Chưa chọn máy')
      return anonymsApi.assignSession({ hostName: inspectedMachine.hostName, anonymId })
    },
    onSuccess: () => {
      pushToast('Đã gán thông tin khách vãng lai.', 'success')
      setAnonymInfoOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
    },
    onError: (error: Error) => pushToast(error.message, 'error'),
  })

  // Tao moi ho so roi gan luon (parity CAnonyInfoDlg khi CCCD chua ton tai trong AnonymousTb).
  const anonymCreateAssignMutation = useMutation({
    mutationFn: async () => {
      const validation = validateAnonymousDetail(anonymDraft)
      if (validation) throw new Error(validation)
      if (!inspectedMachine) throw new Error('Chưa chọn máy')
      const created = await anonymsApi.create({
        name: anonymDraft.name.trim(),
        idCard: anonymDraft.idCard.trim(),
        address: anonymDraft.address.trim(),
      })
      return anonymsApi.assignSession({ hostName: inspectedMachine.hostName, anonymId: created.id })
    },
    onSuccess: () => {
      pushToast('Đã tạo và gán thông tin khách vãng lai.', 'success')
      setAnonymInfoOpen(false)
      setAnonymDraft({ name: '', idCard: '', address: '' })
      void queryClient.invalidateQueries({ queryKey: ['workstations'] })
      void queryClient.invalidateQueries({ queryKey: ['anonyms'] })
    },
    onError: (error: Error) => setAnonymDraftError(error.message),
  })

  const openAnonymInfo = () => {
    setAnonymDraftError(null)
    setAnonymSearch('')
    const current = assignedAnonymQuery.data
    setAnonymDraft(
      current
        ? { id: current.id, name: current.name, idCard: current.idCard, address: current.address }
        : { name: '', idCard: '', address: '' },
    )
    setAnonymInfoOpen(true)
  }

  // useCallback: ô máy (`WorkstationTile`, memo) nhận hàm này — trang render lại mỗi giây, hàm mới mỗi lần sẽ
  // làm cả 400 ô render lại. CHỈ được đọc `machine.hostName` (ô không vẽ lại khi trường khác của machine đổi).
  const openInspector = useCallback(
    (machine: WorkstationRuntime) => {
      setInspectorHost(machine.hostName)
      // Mở chi tiết = nhân viên đã thấy máy vừa tắt ⇒ gỡ viền đỏ.
      acknowledgeOff(machine.hostName)
    },
    [acknowledgeOff],
  )

  const openMessageDialog = (hostNames: string[]) => {
    setMessageTargets(hostNames)
    setMessageText('')
    setMessageDialogOpen(true)
  }

  // Nút "Nhắn tin" trong drawer một máy: mở Chat Center vào thread của máy; không có chat v2 thì hộp thoại cũ.
  const messageInspectedMachine = (hostName: string) => {
    if (machineChat.ready) machineChat.open()
    else openMessageDialog([hostName])
  }

  const openAnonymLoginDialog = (mode: 'prepaid' | 'payLater') => {
    anonymLoginIntent.clearKey()
    setLoginPriceId('')
    setLoginPriceAppRentId('')
    setLoginChargeMoney(20_000)
    setAnonymLoginOpen(mode)
  }

  const openNoteDialog = (hostNames: string[], prefill?: WorkstationRuntime) => {
    setNoteTargets(hostNames)
    setNote(prefill?.note ?? '')
    setLockLogin(prefill?.lockLogin ?? false)
    setShowLockScreen(false)
    setNoteDialogOpen(true)
  }

  const openAppsDialog = (machine: WorkstationRuntime) => {
    setAppsList(null)
    setAppsError(null)
    setAppsDialogOpen(true)
    appsQueryMutation.mutate(machine.hostName)
  }

  const openCommand = (kind: CommandKind, machines = selectedMachines) => {
    const reason = commandDisabledReason(COMMANDS[kind], machines, hasRight, isAdmin)
    if (reason) {
      pushToast(reason, 'info')
      return
    }
    if (machines.length === 1 && !selected.has(machines[0].hostName)) {
      setSelected(new Set([machines[0].hostName]))
    }
    setPendingCommand(kind)
  }

  // useCallback (deps []): xem ghi chú ở openInspector — giữ `memo` của ô máy có tác dụng.
  const toggleMachine = useCallback((hostName: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(hostName)) next.delete(hostName)
      else next.add(hostName)
      return next
    })
  }, [])

  const toggleAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current)
      const allSelected = filteredMachines.every((machine) => next.has(machine.hostName))
      filteredMachines.forEach((machine) => {
        if (allSelected) next.delete(machine.hostName)
        else next.add(machine.hostName)
      })
      return next
    })
  }

  // Kéo-chọn / Shift+click trong danh sách "Mở máy trạm" (dùng tập tick riêng của ngăn kéo).
  const wakeupDrag = useDragSelect({ selected: wakeupChecked, onChange: setWakeupChecked })

  const toggleWakeupChecked = (hostName: string) => {
    setWakeupChecked((current) => {
      const next = new Set(current)
      if (next.has(hostName)) next.delete(hostName)
      else next.add(hostName)
      return next
    })
  }

  const closeMoneyDialog = () => {
    if (moneyMutation.isPending) return
    if (depositQrActive) {
      pushToast('Hãy hủy giao dịch QR đang chờ trước khi đóng cửa sổ.', 'info')
      return
    }
    moneyIntent.clearKey()
    setDepositRequestIds([])
    setMoneyAction(null)
    setMoneyAmount(null)
    setDepositMethod('cash')
    setDepositQrActive(false)
    setMoneyNote('')
  }

  // Từ dòng "Khách xin nạp tiền" ở khung Dịch vụ chờ: mở bảng máy ở bước Nạp tiền hội viên, điền sẵn số tiền khách xin.
  // Vẫn là luồng nạp tiền sẵn có (usersApi.deposit, idem) — thu ngân kiểm tra rồi mới xác nhận.
  const openDepositForRequest = (hostName: string, suggestMoney: number, notificationIds: string[]) => {
    moneyIntent.clearKey()
    setDepositRequestIds(notificationIds)
    setInspectorHost(hostName)
    setMoneyAmount(suggestMoney > 0 ? suggestMoney : null)
    setDepositMethod('cash')
    setDepositQrActive(false)
    setMoneyNote('')
    setMoneyAction('deposit')
  }

  // "Dịch vụ chờ": một nguồn dữ liệu + menu + hộp xác nhận, hiển thị ở khung bên phải HOẶC thẻ trên thanh công cụ.
  const pending = usePendingServices({
    machines: allMachines,
    onOpenMachine: setInspectorHost,
    onDeposit: openDepositForRequest,
  })

  // may dang ONLINE nhung userId===0 = admin dang nhap bao tri (xem getWorkstationStatus)
  const playingMachines = allMachines.filter((machine) => machine.status === WORKSTATION_STATUS.ONLINE)
  const customerMachines = playingMachines.filter((machine) => machine.userId !== 0)
  // Hai trạng thái cần xử lý ngay — hiện thành nút lọc nhanh ở hàng nút đầu trang (bên trái nút Chờ tính tiền) khi > 0 (WorkstationAlertFilters).
  const debtCount = allMachines.filter(hasDebt).length
  const warningCount = allMachines.filter((machine) => machine.status === WORKSTATION_STATUS.WARNING).length
  const serviceDebtCount = allMachines.filter((machine) => hasLeftServiceDebt(machine, isServiceAcceptCleared)).length
  const counts = {
    playing: playingMachines.length,
    available: allMachines.filter((machine) => machine.status === WORKSTATION_STATUS.AVAILABLE).length,
    disconnected: allMachines.filter(
      (machine) => machine.status === WORKSTATION_STATUS.DISCONNECT,
    ).length,
    member: customerMachines.filter((machine) => machine.userGroupType === USER_GROUP_TYPE.member).length,
    anonym: customerMachines.filter((machine) => machine.userGroupType === USER_GROUP_TYPE.anonym).length,
    combo: customerMachines.filter((machine) => machine.userGroupType === USER_GROUP_TYPE.combo).length,
    admin: playingMachines.filter((machine) => machine.userId === 0).length,
  }
  // registered = danh sach tu DB (Active=1 AND MAC<>''), doc lap RAM g_Listener --
  // dung lam mau so dung cho % lap day khu vuc (allMachines chi thay may da tung
  // connect tu luc Server khoi dong, xem HANDOFF_ws-wakeup-registered.md muc 1).
  const registeredMachines = useMemo(() => registeredQuery.data?.items ?? [], [registeredQuery.data])
  const registeredReady = registeredQuery.isSuccess
  const registeredHosts = useMemo(
    () => new Set(registeredMachines.map((m) => m.hostName)),
    [registeredMachines],
  )
  // Tu so CHI dem may ONLINE CO TRONG tap registered -> tu so <= mau so, % khong vuot 100
  // (may moi connect lan dau nhung registered chua refetch, hoac may khong co MAC
  // trong DB ma van ONLINE thi khong tinh vao tu so).
  const isCountedOnline = (machine: (typeof allMachines)[number]) =>
    machine.status === WORKSTATION_STATUS.ONLINE && (!registeredReady || registeredHosts.has(machine.hostName))

  const groupUsage = (groupsQuery.data ?? [])
    .map((group) => {
      const total = registeredReady
        ? registeredMachines.filter((m) => m.machineGroupId === group.id).length // tu DB
        : allMachines.filter((m) => m.machineGroupId === group.id).length // fallback RAM khi chua co du lieu
      const inUse = allMachines.filter(
        (machine) => machine.machineGroupId === group.id && isCountedOnline(machine),
      ).length
      return { id: group.id, name: group.name, inUse, total, percent: total > 0 ? Math.round((inUse / total) * 100) : 0 }
    })
    .sort((left, right) => right.inUse - left.inUse)
  const overallTotal = registeredReady ? registeredMachines.length : allMachines.length
  const overallInUse = allMachines.filter(isCountedOnline).length
  const overallUsagePercent = overallTotal > 0 ? Math.round((overallInUse / overallTotal) * 100) : 0

  // Stack bar toàn phòng máy. "Chưa bật" = máy đăng ký trong DB nhưng chưa từng connect (không có trong RAM
  // g_Listener) — khác "Mất kết nối" là máy đã có trong danh sách nhưng đang rớt. Trạng thái còn lại
  // (Cảnh báo / Đang khởi tạo) gom vào "Khác" để thanh khớp tổng.
  const ramHostSet = new Set(allMachines.map((m) => m.hostName))
  const notOnCount = registeredReady ? registeredMachines.filter((m) => !ramHostSet.has(m.hostName)).length : 0
  const otherCount = allMachines.length - counts.playing - counts.available - counts.disconnected
  const fleetSegments: Array<{ key: string; label: string; value: number; filter?: WorkstationFilter }> = [
    { key: 'playing', label: 'Sử dụng', value: counts.playing, filter: 'playing' },
    { key: 'available', label: 'Sẵn sàng', value: counts.available, filter: 'available' },
    { key: 'disconnected', label: 'Mất kết nối', value: counts.disconnected, filter: 'disconnected' },
    ...(otherCount > 0 ? [{ key: 'other', label: 'Khác', value: otherCount }] : []),
    { key: 'off', label: 'Chưa bật', value: notOnCount },
  ]
  const fleetTotal = allMachines.length + notOnCount

  const updateGroupScrollState = useCallback(() => {
    const el = groupScrollRef.current
    if (!el) {
      setGroupScrollState({ canLeft: false, canRight: false })
      return
    }
    const maxScroll = el.scrollWidth - el.clientWidth
    setGroupScrollState({
      canLeft: el.scrollLeft > 1,
      canRight: el.scrollLeft < maxScroll - 1,
    })
  }, [])

  useEffect(() => {
    const el = groupScrollRef.current
    if (!el) return
    updateGroupScrollState()
    const handleChange = () => updateGroupScrollState()
    el.addEventListener('scroll', handleChange, { passive: true })
    const resizeObserver = new ResizeObserver(handleChange)
    resizeObserver.observe(el)
    window.addEventListener('resize', handleChange)
    return () => {
      el.removeEventListener('scroll', handleChange)
      resizeObserver.disconnect()
      window.removeEventListener('resize', handleChange)
    }
    // summaryCompact: dải khu vực của bản đầy đủ bị gỡ khỏi DOM khi thu gọn -> gắn lại listener khi mở rộng.
  }, [groupChartOrientation, groupUsage.length, summaryCompact, updateGroupScrollState])

  const scrollGroupUsage = (direction: 1 | -1) => {
    const el = groupScrollRef.current
    if (!el) return
    el.scrollBy({ left: direction * Math.max(el.clientWidth * 0.8, 96), behavior: 'smooth' })
  }

  // Danh sach may "chua bat" -- parity CWSWakeupDlg::RefreshPCList: khong co trong
  // RAM, hoac co nhung Status la DISCONNECT/WARNING.
  const ramByHost = useMemo(() => new Map(allMachines.map((m) => [m.hostName, m])), [allMachines])
  const offCandidates = useMemo(
    () =>
      registeredMachines.filter((m) => {
        const ram = ramByHost.get(m.hostName)
        return !ram || ram.status === WORKSTATION_STATUS.DISCONNECT || ram.status === WORKSTATION_STATUS.WARNING
      }),
    [registeredMachines, ramByHost],
  )
  // Máy vừa được mở (hoặc tự kết nối lại) rời khỏi danh sách "đang tắt" -> bỏ khỏi tập đã chọn,
  // để số đếm và nút Mở/Xoá không còn tính máy đang chạy.
  useEffect(() => {
    if (!registeredReady) return
    const offHosts = new Set(offCandidates.map((m) => m.hostName))
    setWakeupChecked((current) => {
      const next = new Set([...current].filter((hostName) => offHosts.has(hostName)))
      return next.size === current.size ? current : next
    })
  }, [offCandidates, registeredReady])
  const wakeupSearchNormalized = wakeupSearch.trim().toLocaleLowerCase('vi-VN')
  const visibleWakeupCandidates = useMemo(
    () =>
      wakeupSearchNormalized
        ? offCandidates.filter((m) => {
            const groupName = groupsQuery.data?.find((g) => g.id === m.machineGroupId)?.name ?? ''
            return (
              m.hostName.toLocaleLowerCase('vi-VN').includes(wakeupSearchNormalized) ||
              groupName.toLocaleLowerCase('vi-VN').includes(wakeupSearchNormalized)
            )
          })
        : offCandidates,
    [offCandidates, wakeupSearchNormalized, groupsQuery.data],
  )
  // Máy "chưa bật" gom theo nhóm máy (thứ tự nhóm theo danh sách nhóm; máy chưa gán nhóm xuống cuối).
  const wakeupGroups = useMemo(() => {
    const byGroup = new Map<number, { id: number; name: string; machines: typeof visibleWakeupCandidates }>()
    visibleWakeupCandidates.forEach((m) => {
      const name = groupsQuery.data?.find((g) => g.id === m.machineGroupId)?.name ?? 'Chưa gán nhóm'
      const group = byGroup.get(m.machineGroupId) ?? { id: m.machineGroupId, name, machines: [] }
      group.machines.push(m)
      byGroup.set(m.machineGroupId, group)
    })
    const order = new Map((groupsQuery.data ?? []).map((g, index) => [g.id, index]))
    return [...byGroup.values()].sort(
      (a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    )
  }, [visibleWakeupCandidates, groupsQuery.data])
  const wakeupResultByHost = useMemo(() => new Map(wakeupResults.map((r) => [r.hostName, r])), [wakeupResults])
  const setWakeupMachinesChecked = (hostNames: string[], checked: boolean) =>
    setWakeupChecked((current) => {
      const next = new Set(current)
      hostNames.forEach((hostName) => {
        if (checked) next.add(hostName)
        else next.delete(hostName)
      })
      return next
    })
  const serverClockDrift =
    snapshot?.serverTimeMs && snapshotQuery.dataUpdatedAt
      ? snapshot.serverTimeMs - snapshotQuery.dataUpdatedAt
      : 0

  const displayMode: WorkstationDisplayMode =
    viewMode === 'details' ? 'details' : mapLayout && iconLayout === 'map' ? 'map' : 'icons'
  const setDisplayMode = (mode: WorkstationDisplayMode) => {
    setViewMode(mode === 'details' ? 'details' : 'icons')
    if (mode === 'icons') setIconLayout('flat')
    else if (mode === 'map') setIconLayout('map')
  }
  // Chi tiết đang chọn ⇒ nút chọn cột nằm NGAY TRONG ô "Chi tiết" (điều khiển phụ của lựa chọn đó).
  const displayOptions: SegmentedOption<WorkstationDisplayMode>[] = [
    {
      value: 'details',
      label: 'Chi tiết',
      icon: <TextColumns size={16} weight="bold" aria-hidden="true" />,
      extra:
        displayMode === 'details' ? (
          <details className="ws-columns ws-columns--inline" ref={columnsMenuRef}>
            <summary aria-label="Chọn cột hiển thị" title="Chọn cột hiển thị">
              <CaretDown size={12} weight="bold" aria-hidden="true" />
            </summary>
            <div className="ws-columns__menu">
              <strong>Hiển thị cột</strong>
              {COLUMNS.map((column) => (
                <label key={column.id} className={column.required ? 'is-required' : undefined}>
                  <input
                    type="checkbox"
                    checked={column.required || optionalColumns.has(column.id)}
                    disabled={column.required}
                    onChange={() => toggleColumn(column.id)}
                  />
                  <span>{column.label}</span>
                  {column.required ? <small>Bắt buộc</small> : null}
                </label>
              ))}
            </div>
          </details>
        ) : undefined,
    },
    { value: 'icons', label: 'Biểu tượng', icon: <SquaresFour size={16} weight="bold" aria-hidden="true" /> },
    ...(mapLayout
      ? [{ value: 'map' as const, label: 'Sơ đồ', icon: <MapTrifold size={16} weight="bold" aria-hidden="true" /> }]
      : []),
  ]

  return (
    <section className="ws-workspace ws-workspace--fill">
      <PageHeader
        eyebrow="Thu ngân"
        title="Máy trạm"
        actions={
          <div className="ws-page-actions">
            {/* Máy còn nợ / cảnh báo = cần xử lý ngay: nút lọc nhanh nằm BÊN TRÁI nút Chờ tính tiền, chỉ hiện khi có máy. */}
            <WorkstationAlertFilters
              debtCount={debtCount}
              serviceDebtCount={serviceDebtCount}
              warningCount={warningCount}
              occupiedAlerts={occupiedAlerts}
              filter={filter}
              onFilterChange={setFilter}
              onOpenOccupiedBooking={(alert) =>
                navigate(`/online-booking?code=${encodeURIComponent(alert.bookCode)}&id=${alert.bookId}`)
              }
            />
            <Button
              type="button"
              variant={(paymentWaitQuery.data?.length ?? 0) > 0 ? 'primary' : 'secondary'}
              icon={<Receipt size={18} weight="bold" aria-hidden="true" />}
              onClick={() => {
                setInspectorHost(null)
                setPaymentWaitOpen(true)
              }}
            >
              Chờ tính tiền
              {(paymentWaitQuery.data?.length ?? 0) > 0 ? (
                <StatusBadge tone="warning">{paymentWaitQuery.data?.length}</StatusBadge>
              ) : null}
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Power size={18} weight="bold" aria-hidden="true" />}
              onClick={() => {
                setWakeupChecked(new Set())
                setWakeupResults([])
                setWakeupClosedGroups({})
                setWakeupSearch('')
                setWakeupOpen(true)
              }}
            >
              Mở máy trạm
              <span className="ds-badge ds-badge--neutral ws-wakeup-badge">{offCandidates.length}</span>
            </Button>
            <PollingStatus
              className="ws-page-actions__push-right"
              connected={connected}
              isError={snapshotQuery.isError}
              isFetching={snapshotQuery.isFetching}
              dataUpdatedAt={snapshotQuery.dataUpdatedAt}
              intervalMs={connected ? 30_000 : 5_000}
              errorDetail={snapshotQuery.error ? describeApiErrorCode(snapshotQuery.error) : undefined}
              onRefresh={() => snapshotQuery.refetch()}
            />
          </div>
        }
      />

      <div className="ws-summary-wrap">
      {summaryCompact ? (
        <WorkstationSummaryCompact
          total={allMachines.length}
          counts={counts}
          fleetSegments={fleetSegments}
          fleetTotal={fleetTotal}
          filter={filter}
          onFilterChange={setFilter}
          zones={groupUsage}
          overallUsagePercent={overallUsagePercent}
          zoneId={groupId}
          onZoneToggle={(id) => setGroupId((current) => (current === id ? 0 : id))}
          onExpand={() => setSummaryCompact(false)}
        />
      ) : (
        <div className="ws-summary" aria-label="Tổng quan máy trạm">
          <div className="ws-summary__card ws-summary__card--fit ws-summary__card--stacked">
            <div className="ws-summary__top">
            <button type="button" className={`ws-summary__total ${filter === 'all' ? 'is-active' : ''}`} onClick={() => setFilter('all')}>
              <span>Máy trạm</span>
              <strong>{allMachines.length}</strong>
            </button>
            <div className="ws-summary__breakdown">
              <button type="button" className={`ws-summary__row ws-summary__playing ${filter === 'playing' ? 'is-active' : ''}`} onClick={() => setFilter('playing')}>
                <span className="ws-summary__dot ws-summary__dot--playing" aria-hidden="true" />
                <span className="ws-summary__label">Sử dụng</span>
                <strong>{counts.playing}</strong>
              </button>
              <button type="button" className={`ws-summary__row ws-summary__available ${filter === 'available' ? 'is-active' : ''}`} onClick={() => setFilter('available')}>
                <span className="ws-summary__dot ws-summary__dot--available" aria-hidden="true" />
                <span className="ws-summary__label">Sẵn sàng</span>
                <strong>{counts.available}</strong>
              </button>
              <button type="button" className={`ws-summary__row ws-summary__disconnected ${filter === 'disconnected' ? 'is-active' : ''}`} onClick={() => setFilter('disconnected')}>
                <span className="ws-summary__dot ws-summary__dot--disconnected" aria-hidden="true" />
                <span className="ws-summary__label">Mất kết nối</span>
                <strong>{counts.disconnected}</strong>
              </button>
            </div>
            </div>
            {fleetTotal > 0 ? (
              <div className="ws-fleet">
                <div className="ws-fleet__col">
                  {/* Dòng % tách riêng khỏi track màu bên dưới -- bo tròn chỉ áp cho track (cao 6px), không áp
                      cho cả khối gồm chữ % (cao hơn nhiều) thì bán kính mới thấy rõ được. */}
                  <div className="ws-fleet__labels" aria-hidden="true">
                    {fleetSegments.map((segment) => {
                      const isZero = segment.value <= 0
                      const percent = Math.round((segment.value / fleetTotal) * 100)
                      return (
                        <span
                          key={segment.key}
                          className={`ws-fleet__pct ws-fleet__pct--${segment.key}`}
                          style={isZero ? { flex: '0 0 2px', minWidth: 2 } : { flexGrow: segment.value }}
                        >
                          {isZero ? '' : `${percent}%`}
                        </span>
                      )
                    })}
                  </div>
                  <div className="ws-fleet__bar" role="img" aria-label={`Tình trạng ${fleetTotal} máy trạm của phòng máy: ${fleetSegments.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
                    {fleetSegments.map((segment) => {
                      const segFilter = segment.filter
                      const isZero = segment.value <= 0
                      const title = `${segment.label}: ${segment.value}/${fleetTotal}`
                      const segClassName = `ws-fleet__seg ws-fleet__seg--${segment.key}${isZero ? ' ws-fleet__seg--zero' : ''}`
                      const segStyle = isZero ? undefined : { flexGrow: segment.value }
                      return segFilter ? (
                        <button
                          key={segment.key}
                          type="button"
                          className={`${segClassName} ${filter === segFilter ? 'is-active' : ''}`}
                          style={segStyle}
                          title={title}
                          onClick={() => setFilter(segFilter)}
                        />
                      ) : (
                        <span key={segment.key} className={segClassName} style={segStyle} title={title} />
                      )
                    })}
                  </div>
                </div>
                <strong className="ws-fleet__total" title="Tổng số máy">{fleetTotal}</strong>
              </div>
            ) : null}
          </div>

          <div className="ws-summary__card ws-summary__card--fit">
            <button type="button" className={`ws-summary__total ${filter === 'playing' ? 'is-active' : ''}`} onClick={() => setFilter('playing')}>
              <span>Sử dụng</span>
              <strong>{counts.playing}</strong>
            </button>
            <div className="ws-summary__breakdown">
              <div className="ws-summary__row">
                <span className="ws-summary__dot ws-summary__dot--member" aria-hidden="true" />
                <span className="ws-summary__label">Hội viên</span>
                <strong>{counts.member}</strong>
              </div>
              <div className="ws-summary__row">
                <span className="ws-summary__dot ws-summary__dot--anonym" aria-hidden="true" />
                <span className="ws-summary__label">Vãng lai</span>
                <strong>{counts.anonym}</strong>
              </div>
              <div className="ws-summary__row">
                <span className="ws-summary__dot ws-summary__dot--combo" aria-hidden="true" />
                <span className="ws-summary__label">Combo</span>
                <strong>{counts.combo}</strong>
              </div>
              {counts.admin > 0 ? (
                <div className="ws-summary__row">
                  <span className="ws-summary__dot ws-summary__dot--admin" aria-hidden="true" />
                  <span className="ws-summary__label">Admin</span>
                  <strong>{counts.admin}</strong>
                </div>
              ) : null}
            </div>
          </div>

          {groupUsage.length > 0 ? (
            <div className="ws-summary__card ws-summary__card--zones">
              <div className="ws-summary__total ws-summary__total--static">
                <span>Khu vực</span>
                <strong>{overallUsagePercent}%</strong>
                <div className="ws-group-usage__orientation" role="group" aria-label="Kiểu biểu đồ khu vực">
                  <button
                    type="button"
                    className={`ws-group-usage__orientationBtn ${groupChartOrientation === 'row' ? 'is-active' : ''}`}
                    aria-pressed={groupChartOrientation === 'row'}
                    title="Biểu đồ thanh ngang"
                    onClick={() => setGroupChartOrientation('row')}
                  >
                    <ChartBarHorizontal size={18} weight="bold" />
                  </button>
                  <button
                    type="button"
                    className={`ws-group-usage__orientationBtn ${groupChartOrientation === 'donut' ? 'is-active' : ''}`}
                    aria-pressed={groupChartOrientation === 'donut'}
                    title="Biểu đồ donut"
                    onClick={() => setGroupChartOrientation('donut')}
                  >
                    <ChartDonut size={18} weight="bold" />
                  </button>
                </div>
              </div>
              <div className="ws-group-usage__scrollWrap">
                {groupScrollState.canLeft ? (
                  <button
                    type="button"
                    className="ws-group-usage__scrollBtn ws-group-usage__scrollBtn--left"
                    aria-label="Cuộn sang trái"
                    onClick={() => scrollGroupUsage(-1)}
                  >
                    <CaretLeft size={16} weight="bold" />
                  </button>
                ) : null}
                {groupChartOrientation === 'donut' ? (
                  <div className="ws-group-usage__breakdown" ref={groupScrollRef}>
                    {groupUsage.map((group) => {
                      const dashArray = `${(group.percent / 100) * DONUT_CIRCUMFERENCE} ${DONUT_CIRCUMFERENCE}`
                      return (
                        <button
                          key={group.id}
                          type="button"
                          className={`ws-group-usage__donutItem ${groupId === group.id ? 'is-active' : ''} ${group.percent >= 100 ? 'is-full' : ''}`}
                          aria-pressed={groupId === group.id}
                          aria-label={`${group.name}: ${group.inUse}/${group.total} máy đang dùng (${group.percent}%)`}
                          title={`${group.name}: ${group.inUse}/${group.total} (${group.percent}%)`}
                          onClick={() => setGroupId((current) => (current === group.id ? 0 : group.id))}
                        >
                          <span className="ws-group-usage__donutCount">
                            {group.inUse}/{group.total}
                          </span>
                          <div className="ws-group-usage__donut">
                            <svg viewBox="0 0 36 36">
                              <circle className="ws-group-usage__donutTrack" cx="18" cy="18" r={DONUT_RADIUS} />
                              <circle
                                className="ws-group-usage__donutFill"
                                cx="18"
                                cy="18"
                                r={DONUT_RADIUS}
                                strokeDasharray={dashArray}
                              />
                            </svg>
                            <span className="ws-group-usage__donutLabel">
                              {group.percent >= 100 ? (
                                <Check size={11} weight="bold" aria-hidden="true" />
                              ) : (
                                `${group.percent}%`
                              )}
                            </span>
                          </div>
                          <span className="ws-group-usage__donutName" title={group.name}>
                            {group.name}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="ws-group-usage__breakdown ws-group-usage__breakdown--row" ref={groupScrollRef}>
                    {groupUsage.map((group) => (
                      <button
                        key={group.id}
                        type="button"
                        className={`ws-group-usage__row ${groupId === group.id ? 'is-active' : ''}`}
                        aria-pressed={groupId === group.id}
                        title={`${group.name}: ${group.inUse}/${group.total} (${group.percent}%)`}
                        onClick={() => setGroupId((current) => (current === group.id ? 0 : group.id))}
                      >
                        <span
                          className="ws-summary__dot ws-group-usage__dot"
                          style={{ opacity: 0.16 + (group.percent / 100) * 0.84 }}
                          aria-hidden="true"
                        />
                        <span className="ws-summary__label ws-group-usage__name" title={group.name}>
                          {group.name}
                        </span>
                        <strong className="ws-group-usage__count">{group.inUse}/{group.total}</strong>
                        <div
                          className="ws-group-usage__track"
                          role="img"
                          aria-label={`${group.name}: ${group.inUse}/${group.total} máy đang dùng (${group.percent}%)`}
                        >
                          <div className="ws-group-usage__fill" style={{ width: `${group.percent}%` }} />
                          <span
                            className={`ws-group-usage__trackLabel ${group.percent >= 50 ? 'ws-group-usage__trackLabel--full' : ''}`}
                          >
                            {group.percent >= 100 ? 'Đầy' : `${group.percent}%`}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {groupScrollState.canRight ? (
                  <button
                    type="button"
                    className="ws-group-usage__scrollBtn ws-group-usage__scrollBtn--right"
                    aria-label="Cuộn sang phải"
                    onClick={() => scrollGroupUsage(1)}
                  >
                    <CaretRight size={16} weight="bold" />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

        </div>
      )}
      {summaryCompact ? null : (
        <button
          type="button"
          className="ws-summary-toggle"
          aria-label="Thu gọn thống kê"
          title="Thu gọn thống kê"
          aria-expanded
          onClick={() => setSummaryCompact(true)}
        >
          <CaretUp size={16} weight="bold" aria-hidden="true" />
        </button>
      )}
      </div>

      {Math.abs(serverClockDrift) > 120_000 ? (
        <InlineAlert tone="warning">
          Đồng hồ máy thu ngân lệch máy chủ khoảng {Math.round(serverClockDrift / 60_000)} phút.
          Bộ đếm phiên vẫn dùng mốc snapshot cục bộ để tránh nhảy giờ.
        </InlineAlert>
      ) : null}

      {/* Kiểu "thẻ" không có khung bên phải để chứa cảnh báo cấn trừ lỗi ⇒ hiện ngay trên thanh công cụ. */}
      {pending.mode === 'tags' ? pending.alerts : null}

      <div className="ws-toolbar">
        <div className="ds-field ws-search">
          <span className="ds-field__label ds-visually-hidden">Tìm nhanh</span>
          <div className="ds-input-group ds-input-group--search">
            <Select
              value={searchField}
              aria-label="Tìm theo"
              onChange={(event) => setSearchField(event.target.value as WsSearchField)}
            >
              <option value="pc">Máy</option>
              <option value="user">Tài khoản</option>
              <option value="note">Ghi chú</option>
            </Select>
            <div className="ds-search-input">
              <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
              <input
                ref={searchInputRef}
                className="ds-input"
                type="search"
                list={searchField === 'note' ? undefined : WS_PC_LIST_ID}
                value={search}
                placeholder={WS_SEARCH_PLACEHOLDER[searchField]}
                onChange={(event) => setSearch(event.target.value)}
              />
              {searchField === 'note' ? null : (
                <SearchListButton
                  inputRef={searchInputRef}
                  label={searchField === 'user' ? 'Chọn tài khoản' : 'Chọn tên máy'}
                />
              )}
              {search ? (
                <button
                  type="button"
                  className="ds-search-input__clear"
                  aria-label="Xóa từ khóa tìm kiếm"
                  title="Xóa bộ lọc"
                  onClick={() => setSearch('')}
                >
                  <XCircle size={17} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
          <datalist id={WS_PC_LIST_ID}>
            {(searchField === 'user' ? userNameOptions : searchField === 'pc' ? pcNameOptions : []).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
        <PendingServiceChips pending={pending} />
        <div className="ws-toolbar__end">
          <Segmented value={displayMode} options={displayOptions} onChange={setDisplayMode} ariaLabel="Kiểu hiển thị danh sách máy" />
        </div>
      </div>

      <div className="ws-body">
      <div className="ws-content ws-content--table">
        {snapshotQuery.isLoading ? (
          <StateView title="Đang tải danh sách máy" description="Đang lấy snapshot vận hành từ máy chủ." />
        ) : snapshotQuery.isError ? (
          <StateView
            title="Không tải được máy trạm"
            description={(snapshotQuery.error as Error).message}
            action={<Button onClick={() => snapshotQuery.refetch()}>Thử lại</Button>}
          />
        ) : viewMode === 'icons' && mapLayout && iconLayout === 'map' ? (
          <WorkstationMapView
            layout={mapLayout}
            machines={allMachines}
            visibleHosts={visibleHosts}
            selected={selected}
            allVisibleSelected={filteredMachines.length > 0 && filteredMachines.every((machine) => selected.has(machine.hostName))}
            visibleCount={filteredMachines.length}
            onToggle={toggleMachine}
            onChangeSelection={setSelected}
            onSelectAll={toggleAllVisible}
            onOpen={openInspector}
            getIconContext={getIconContext}
            registered={registeredMachines}
          />
        ) : viewMode === 'icons' ? (
          <WorkstationIconGrid
            machines={filteredMachines}
            groups={groupsQuery.data ?? []}
            selected={selected}
            onToggle={toggleMachine}
            onChangeSelection={setSelected}
            onSelectAll={toggleAllVisible}
            onOpen={openInspector}
            getIconContext={getIconContext}
            emptyState={machineListEmptyState}
          />
        ) : (
          <WorkstationVirtualList
            machines={filteredMachines}
            elapsedSeconds={elapsedSeconds}
            selected={selected}
            onToggle={toggleMachine}
            onChangeSelection={setSelected}
            onSelectAll={toggleAllVisible}
            onOpen={openInspector}
            groups={groupsQuery.data ?? []}
            groupId={groupId}
            onGroupChange={setGroupId}
            filter={filter}
            onFilterChange={setFilter}
            visibleColumns={visibleColumns}
            isServiceAcceptCleared={isServiceAcceptCleared}
            onOpenOrders={(machine, target) => {
              // Chỉ ĐIỀU HƯỚNG sang /orders (lọc sẵn theo máy): thu tiền / hủy là money-core, làm ở trang đó.
              setOrderHost(machine.hostName)
              setOrderCustomerName('')
              // "Đã nhận món" = đơn đã duyệt còn nợ ⇒ mở thẳng nhóm "Đã chấp nhận" của máy này.
              setOrderInitialView(target === 'collect' ? 'accepted-unpaid' : null)
              navigate('/orders')
            }}
            getIconContext={getIconContext}
            emptyState={machineListEmptyState}
          />
        )}
      </div>
      <PendingServicePanel pending={pending} />
      </div>

      {/* Thanh thao tác máy đã chọn nằm ở chân danh sách: tick chọn không làm danh sách bị đẩy xuống. */}
      {selectedMachines.length > 0 ? (
        <div className="ws-selection-bar" role="region" aria-label="Thao tác máy đã chọn">
          <span className="ws-selection-bar__info">
            <span className="selection-count">
              <span className="selection-count__num">{selectedMachines.length}</span>
              Đã chọn
            </span>
            <button type="button" className="selection-clear" onClick={() => setSelected(new Set())}>
              Bỏ chọn
            </button>
          </span>
          <div>
            <Button
              type="button"
              variant="secondary"
              icon={COMMAND_ICONS.logout}
              disabled={Boolean(commandDisabledReason(COMMANDS.logout, selectedMachines, hasRight, isAdmin))}
              title={commandDisabledReason(COMMANDS.logout, selectedMachines, hasRight, isAdmin) || undefined}
              onClick={() => openCommand('logout')}
            >
              Đăng xuất
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<DesktopTower {...ICON} />}
              disabled={!hasRight(RIGHTS.CHANGE_GROUP)}
              title={!hasRight(RIGHTS.CHANGE_GROUP) ? `Thiếu quyền ${RIGHTS.CHANGE_GROUP}` : undefined}
              onClick={() => {
                setTargetGroupId(groupsQuery.data?.[0]?.id ?? 0)
                setGroupDialogOpen(true)
              }}
            >
              Đổi nhóm
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<Note {...ICON} />}
              onClick={() => openNoteDialog(selectedMachines.map((machine) => machine.hostName))}
            >
              Ghi chú / giữ máy
            </Button>
            <Button
              type="button"
              variant="secondary"
              icon={<ChatCircleText {...ICON} />}
              onClick={() => openMessageDialog(selectedMachines.map((machine) => machine.hostName))}
            >
              Nhắn tin
            </Button>
            <span className="ws-selection-bar__divider" />
            <Button
              type="button"
              variant="ghost"
              icon={COMMAND_ICONS.wakeup}
              disabled={Boolean(commandDisabledReason(COMMANDS.wakeup, selectedMachines, hasRight, isAdmin))}
              title={commandDisabledReason(COMMANDS.wakeup, selectedMachines, hasRight, isAdmin) || undefined}
              onClick={() => openCommand('wakeup')}
            >
              Mở máy trạm
            </Button>
            <Button
              type="button"
              variant="ghost"
              icon={COMMAND_ICONS.restart}
              disabled={Boolean(commandDisabledReason(COMMANDS.restart, selectedMachines, hasRight, isAdmin))}
              onClick={() => openCommand('restart')}
            >
              Khởi động lại
            </Button>
            <Button
              type="button"
              variant="ghost"
              icon={COMMAND_ICONS.update}
              disabled={Boolean(bulkUpdateDisabledReason(selectedMachines, hasRight, isAdmin))}
              title={bulkUpdateDisabledReason(selectedMachines, hasRight, isAdmin) || undefined}
              onClick={() => openCommand('update')}
            >
              {COMMANDS.update.label}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={Boolean(commandDisabledReason(COMMANDS.closeApp, selectedMachines, hasRight, isAdmin))}
              onClick={() => openCommand('closeApp')}
            >
              Đóng ứng dụng
            </Button>
            <Button
              type="button"
              variant="danger"
              icon={COMMAND_ICONS.shutdown}
              disabled={Boolean(commandDisabledReason(COMMANDS.shutdown, selectedMachines, hasRight, isAdmin))}
              onClick={() => openCommand('shutdown')}
            >
              Tắt máy
            </Button>
          </div>
        </div>
      ) : null}
      {pending.overlays}

      <Drawer
        open={Boolean(inspectedMachine)}
        title={inspectedMachine?.hostName ?? 'Chi tiết máy'}
        description={inspectedMachine ? `${inspectedMachine.ip || 'Không có IP'} · ${inspectedMachine.machineGroupName || `Nhóm ${inspectedMachine.machineGroupId}`}` : undefined}
        headerActions={
          inspectedMachine ? (
            <Button
              type="button"
              variant="secondary"
              icon={<ClockCounterClockwise size={18} weight="bold" aria-hidden="true" />}
              onClick={() => setActivityOpen(true)}
            >
              Hoạt động gần đây
            </Button>
          ) : null
        }
        onClose={() => {
          // Esc khi hộp thoại "Hoạt động gần đây" đang mở chỉ đóng hộp thoại, không đóng luôn drawer.
          if (activityOpen) return
          setInspectorHost(null)
        }}
      >
        {inspectedMachine && status ? (
          <div className="ws-inspector" key={inspectedMachine.hostName}>
            <InspectorGroup
              icon={<Clock size={22} weight="duotone" />}
              title="Phiên hiện tại"
              defaultExpanded
              badges={
                <>
                  <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                  {flags.map((flag) => <StatusBadge key={flag.label} tone={flag.tone}>{flag.label}</StatusBadge>)}
                </>
              }
              summary={
                inspectedMachine.session
                  ? `${inspectedMachine.userName || '—'} · ${sessionLabel(inspectedMachine.session)} · còn ${formatDuration(clock.remaining, 'minutes')}`
                  : pendingSettle
                    ? 'Phiên trước chưa tính tiền — đăng nhập lại hoặc tính tiền'
                    : inspectedMachine.status === WORKSTATION_STATUS.AVAILABLE
                      ? 'Máy trống, sẵn sàng đăng nhập'
                      : 'Không có phiên'
              }
              action={
                pendingSettle ? (
                  <Button
                    icon={<Receipt {...ICON} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused}
                    onClick={() => setMoneyAction('payout')}
                  >
                    Tính tiền
                  </Button>
                ) : inspectedMachine.status === WORKSTATION_STATUS.AVAILABLE ? (
                  <Button
                    icon={<SignIn {...ICON} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused || !hasRight(RIGHTS.PREPAID_LOGIN)}
                    title={!hasRight(RIGHTS.PREPAID_LOGIN) ? `Thiếu quyền ${RIGHTS.PREPAID_LOGIN}` : undefined}
                    onClick={() => openAnonymLoginDialog('prepaid')}
                  >
                    Đăng nhập
                  </Button>
                ) : inspectedMachine.session && !isAdminSession && inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ? (
                  <Button
                    icon={<Receipt {...ICON} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused}
                    onClick={() => setMoneyAction(inspectedMachine.session?.prepaid ? 'payoutPrepaid' : 'payout')}
                  >
                    Tính tiền
                  </Button>
                ) : inspectedMachine.status !== WORKSTATION_STATUS.AVAILABLE && inspectedMachine.session ? (
                  <Button
                    icon={<ChatCircleText {...ICON} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused}
                    onClick={() => messageInspectedMachine(inspectedMachine.hostName)}
                  >
                    Nhắn tin
                    <UnreadBadge count={machineChat.unread} />
                  </Button>
                ) : null
              }
            >
              <dl className="ws-detail-list ws-detail-list--inline">
                <div><dt>Tài khoản</dt><dd>{inspectedMachine.userName || '—'}</dd></div>
                <div><dt>Loại</dt><dd>{sessionLabel(inspectedMachine.session)}</dd></div>
                <div><dt>Bắt đầu</dt><dd>{formatStartedAt(inspectedMachine.session?.startedAt, 'minutes')}</dd></div>
                <div><dt>Đã dùng</dt><dd>{formatDuration(clock.used, 'minutes')}</dd></div>
                <div><dt>Còn lại</dt><dd>{formatDuration(clock.remaining, 'minutes')}</dd></div>
                <div><dt>Phí tạm tính</dt><dd>{formatMoney(inspectedMachine.session?.totalAmount)}</dd></div>
                <div><dt>Số dư</dt><dd>{formatMoney(inspectedMachine.session?.remainingMoney)}</dd></div>
                <div><dt>Combo</dt><dd>{inspectedMachine.session?.comboName || '—'}</dd></div>
                <div className="ws-note-row">
                  <dt>Ghi chú</dt>
                  <dd>
                    <div className="ws-note-cell">
                      <span className={noteExpanded ? 'ws-note-text' : 'ws-note-text ws-note-text--collapsed'}>
                        {inspectedMachine.note || '—'}
                      </span>
                      <span className="ws-note-controls">
                        {inspectedMachine.note ? (
                          <IconButton
                            label={noteExpanded ? 'Thu gọn ghi chú' : 'Xem đầy đủ ghi chú'}
                            icon={noteExpanded ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
                            onClick={() => setNoteExpanded((value) => !value)}
                          />
                        ) : null}
                        <IconButton
                          label="Sửa ghi chú"
                          icon={<PencilSimple size={14} weight="bold" />}
                          variant="secondary"
                          disabled={isPaused}
                          onClick={() => openNoteDialog([inspectedMachine.hostName], inspectedMachine)}
                        />
                      </span>
                    </div>
                  </dd>
                </div>
              </dl>
              {inspectedMachine.status === WORKSTATION_STATUS.AVAILABLE ? (
                <div className="ws-action-row">
                  {pendingSettle ? (
                    <>
                      <Button
                        icon={<ArrowCounterClockwise {...ICON} />}
                        type="button"
                        variant="primary"
                        disabled={isPaused}
                        title="Đăng nhập lại phiên trước của khách (máy vừa khởi động lại)"
                        onClick={() => setReloginOpen(true)}
                      >
                        Đăng nhập lại
                      </Button>
                      <Button
                        icon={<Receipt {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused}
                        title="Tính tiền phiên trước"
                        onClick={() => setMoneyAction('payout')}
                      >
                        Tính tiền
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="ws-action-row__loginTitle">Đăng nhập</span>
                      <Button
                        icon={<SignIn {...ICON} />}
                        type="button"
                        variant="primary"
                        disabled={isPaused || !hasRight(RIGHTS.PREPAID_LOGIN)}
                        title={!hasRight(RIGHTS.PREPAID_LOGIN) ? `Thiếu quyền ${RIGHTS.PREPAID_LOGIN}` : 'Đăng nhập (trả tiền trước)'}
                        onClick={() => openAnonymLoginDialog('prepaid')}
                      >
                        Trả trước
                      </Button>
                      <Button
                        icon={<SignIn {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused || !hasRight(RIGHTS.POSTPAID_LOGIN)}
                        title={!hasRight(RIGHTS.POSTPAID_LOGIN) ? `Thiếu quyền ${RIGHTS.POSTPAID_LOGIN}` : 'Đăng nhập (trả tiền sau)'}
                        onClick={() => openAnonymLoginDialog('payLater')}
                      >
                        Trả sau
                      </Button>
                    </>
                  )}
                  <Button
                    icon={<UserGear {...ICON} />}
                    type="button"
                    variant="warning-outline"
                    disabled={isPaused || Boolean(commandDisabledReason(COMMANDS.adminLogin, [inspectedMachine], hasRight, isAdmin))}
                    title={commandDisabledReason(COMMANDS.adminLogin, [inspectedMachine], hasRight, isAdmin) || 'Đăng nhập ADMIN'}
                    onClick={() => openCommand('adminLogin', [inspectedMachine])}
                  >
                    ADMIN
                  </Button>
                </div>
              ) : null}
              {inspectedMachine.status !== WORKSTATION_STATUS.AVAILABLE ? (
                <div className="ws-action-grid">
                  <Button
                    icon={<ChatCircleText {...ICON} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused}
                    onClick={() => messageInspectedMachine(inspectedMachine.hostName)}
                  >
                    Nhắn tin
                    <UnreadBadge count={machineChat.unread} />
                  </Button>
                  {inspectedMachine.session && !isAdminSession ? (
                  <>
                    {inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ? (
                      <Button icon={<Receipt {...ICON} />} type="button" variant="primary" disabled={isPaused} onClick={() => setMoneyAction(inspectedMachine.session?.prepaid ? 'payoutPrepaid' : 'payout')}>
                        Tính tiền
                      </Button>
                    ) : null}
                    {hasDebt(inspectedMachine) && inspectedMachine.userId > 0 ? (
                      <Button icon={<Money {...ICON} />} type="button" variant="secondary" disabled={isPaused} onClick={() => setMoneyAction('payDebit')}>
                        Thanh toán phí chuyển
                      </Button>
                    ) : null}
                    {!inspectedMachine.session.prepaid && inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ? (
                      <Button
                        icon={<HourglassMedium {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused || !hasRight(RIGHTS.SUSPEND_MACHINE)}
                        title={!hasRight(RIGHTS.SUSPEND_MACHINE) ? `Thiếu quyền ${RIGHTS.SUSPEND_MACHINE}` : undefined}
                        onClick={() => setMoneyAction('suspend')}
                      >
                        Chờ tính tiền
                      </Button>
                    ) : null}
                    {inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ||
                    inspectedMachine.userGroupType === USER_GROUP_TYPE.member ? (
                      // Parity WorkstationList.cpp:1939-1950/1965-1969 -- IDR_CHANGE_WS/IDR_SWAP_WS
                      // chi bat cho ANONYM/MEMBER, COMBOCARD (the combo) khong duoc chuyen may.
                      <Button
                        icon={<ArrowsLeftRight {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused}
                        onClick={() => {
                          setChangePcMode('change')
                          setChangePcTarget('')
                          setChangePcOpen(true)
                        }}
                      >
                        Chuyển máy
                      </Button>
                    ) : null}
                    {!inspectedMachine.session.prepaid &&
                    inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym &&
                    inspectedMachine.status === WORKSTATION_STATUS.ONLINE ? (
                      <Button
                        icon={<Wallet {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused}
                        onClick={() => {
                          setPrepaidAmount(20_000)
                          setPrepaidOpen(true)
                        }}
                      >
                        Chuyển trả trước
                      </Button>
                    ) : null}
                  </>
                ) : null}
                <Button
                  icon={<Lock {...ICON} />}
                  type="button"
                  variant="danger-outline"
                  disabled={isPaused || Boolean(commandDisabledReason(COMMANDS.logout, [inspectedMachine], hasRight, isAdmin))}
                  title={commandDisabledReason(COMMANDS.logout, [inspectedMachine], hasRight, isAdmin) || undefined}
                  onClick={() => openCommand('logout', [inspectedMachine])}
                >
                  Khóa máy
                </Button>
              </div>
              ) : null}
            </InspectorGroup>

            {inspectedMachine.userId > 0 ? (
              <InspectorGroup
                icon={<UserCircle size={22} weight="duotone" />}
                title="Tài khoản"
                badges={
                  userKind ? (
                    <span
                      className={`ds-badge ws-user-badge ws-user-badge--${userKind}`}
                      title={USER_KIND_LABEL[userKind]}
                      aria-label={`${USER_KIND_LABEL[userKind]}: ${inspectedMachine.userName || '—'}`}
                    >
                      {inspectedMachine.userName || '—'}
                    </span>
                  ) : (
                    <span className="ds-badge ds-badge--neutral">{inspectedMachine.userName || '—'}</span>
                  )
                }
                summary={
                  inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym
                    ? assignedAnonymQuery.data?.name || 'Chưa gán thông tin khách vãng lai'
                    : exactUser
                      ? `Số dư chính ${formatMoney(exactUser.moneyMain)}`
                      : undefined
                }
                action={
                  inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ? (
                    !assignedAnonymId ? (
                      <Button icon={<UserPlus {...ICON} />} type="button" variant="secondary" disabled={isPaused} onClick={openAnonymInfo}>
                        Gán thông tin
                      </Button>
                    ) : null
                  ) : exactUser ? (
                    <Button
                      icon={<CurrencyCircleDollar {...ICON} />}
                      type="button"
                      variant="primary"
                      disabled={isPaused}
                      onClick={() => {
                        setMoneyAmount(null)
                        setDepositMethod('cash')
                        setDepositQrActive(false)
                        setMoneyAction('deposit')
                      }}
                    >
                      Nạp tiền
                    </Button>
                  ) : null
                }
              >
                {inspectedMachine.userGroupType === USER_GROUP_TYPE.anonym ? (
                  <>
                    {assignedAnonymQuery.isLoading ? (
                      <p className="ws-muted">Đang tải thông tin khách vãng lai…</p>
                    ) : assignedAnonymQuery.data ? (
                      <dl className="ws-detail-list">
                        <div><dt>Họ tên</dt><dd>{assignedAnonymQuery.data.name}</dd></div>
                        <div><dt>CCCD</dt><dd>{maskIdCard(assignedAnonymQuery.data.idCard)}</dd></div>
                        <div><dt>Địa chỉ</dt><dd>{assignedAnonymQuery.data.address || '—'}</dd></div>
                      </dl>
                    ) : null}
                    <div className="ws-action-grid">
                      <Button icon={<UserPlus {...ICON} />} type="button" variant="secondary" disabled={isPaused || Boolean(assignedAnonymId)} title="Gán thông tin khách vãng lai" onClick={openAnonymInfo}>
                        {assignedAnonymId ? 'Đã gán thông tin' : 'Gán thông tin'}
                      </Button>
                      <Button
                        icon={<Gift {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused || !hasRight(RIGHTS.GIVE_MONEY)}
                        title={!hasRight(RIGHTS.GIVE_MONEY) ? `Thiếu quyền ${RIGHTS.GIVE_MONEY}` : undefined}
                        onClick={() => { setMoneyAmount(10_000); setMoneyAction('giveFree') }}
                      >
                        Tặng tiền
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {userQuery.isLoading ? <p className="ws-muted">Đang tải số dư…</p> : null}
                    {exactUser ? (
                      <>
                        <dl className="ws-detail-list">
                          <div><dt>Số dư chính</dt><dd>{formatMoney(exactUser.moneyMain)}</dd></div>
                          <div><dt>Số dư phụ</dt><dd>{formatMoney(exactUser.moneySub)}</dd></div>
                        </dl>
                        <div className="ws-action-grid">
                          <Button
                            icon={<CurrencyCircleDollar {...ICON} />}
                            type="button"
                            variant="primary"
                            disabled={isPaused}
                            onClick={() => {
                              setMoneyAmount(null)
                              setDepositMethod('cash')
                              setDepositQrActive(false)
                              setMoneyAction('deposit')
                            }}
                          >
                            Nạp tiền
                          </Button>
                          <Button
                            icon={<Gift {...ICON} />}
                            type="button"
                            variant="secondary"
                            disabled={isPaused || !hasRight(RIGHTS.GIVE_MONEY)}
                            title={!hasRight(RIGHTS.GIVE_MONEY) ? `Thiếu quyền ${RIGHTS.GIVE_MONEY}` : undefined}
                            onClick={() => { setMoneyAmount(10_000); setMoneyAction('giveFree') }}
                          >
                            Tặng tiền
                          </Button>
                          <Button
                            icon={<HandCoins {...ICON} />}
                            type="button"
                            variant="secondary"
                            disabled={isPaused || !hasRight(RIGHTS.CREDIT_MONEY)}
                            title={!hasRight(RIGHTS.CREDIT_MONEY) ? `Thiếu quyền ${RIGHTS.CREDIT_MONEY}` : undefined}
                            onClick={() => { setMoneyAmount(10_000); setMoneyAction('credit') }}
                          >
                            Cho mượn
                          </Button>
                        </div>
                      </>
                    ) : userQuery.isError ? (
                      <InlineAlert tone="warning">Không tải được hồ sơ hội viên; có thể mở trang Khách hàng để xử lý.</InlineAlert>
                    ) : null}
                  </>
                )}
              </InspectorGroup>
            ) : null}

            {inspectedMachine.session && !isAdminSession ? (
              <InspectorGroup
                icon={<ForkKnife size={22} weight="duotone" />}
                title="Đơn hàng"
                badges={
                  // Đơn đang đợi thu ngân (món chờ + combo chờ) — thấy được cả khi nhóm đang thu gọn.
                  machineOrdersWaitingTotal(machineOrders.summary) > 0 ? (
                    <StatusBadge tone="warning">{`${machineOrdersWaitingTotal(machineOrders.summary)} chờ duyệt`}</StatusBadge>
                  ) : null
                }
                summary={
                  machineOrdersLoading
                    ? 'Đang tải đơn hàng…'
                    : machineOrdersError
                      ? 'Không tải được danh sách đơn'
                      : <MachineOrdersCounts summary={machineOrders.summary} />
                }
                action={
                  // Tạo đơn = tạo đơn NGAY cho tài khoản đang ngồi máy này (hộp thoại "Gọi món hộ", máy
                  // chọn sẵn). Duyệt dịch vụ / duyệt combo nằm ở phần bung (điều hướng sang trang duyệt).
                  <Button
                    icon={<CallBellIcon size={ICON.size} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused || intakePaused}
                    title={intakePaused ? 'Dừng nhận đơn — xem thanh trên cùng màn hình' : undefined}
                    onClick={() => setStaffOrderOpen(true)}
                  >
                    Tạo đơn
                  </Button>
                }
              >
                <MachineOrderList
                  view={machineOrders}
                  error={machineOrdersError}
                  onReviewServices={() => {
                    setOrderHost(inspectedMachine.hostName)
                    setOrderCustomerName(inspectedMachine.userName ?? '')
                    navigate('/orders')
                  }}
                  onReviewCombos={() => navigate('/combo_sale?pending=1')}
                />
              </InspectorGroup>
            ) : null}

            {hasServiceDebt ? (
              <InspectorGroup
                icon={<ForkKnife size={22} weight="duotone" />}
                title="Đơn hàng"
                defaultExpanded
                badges={<StatusBadge tone="danger">Chưa thu tiền</StatusBadge>}
                summary={
                  serviceDebt.isLoading
                    ? 'Đang tải đơn dịch vụ…'
                    : serviceDebt.error
                      ? 'Không tải được danh sách đơn'
                      : `${serviceDebt.itemCount} món · còn nợ ${formatMoney(serviceDebt.total)}`
                }
                action={
                  // Cùng vị trí nút "Tạo đơn" của nhóm Đơn hàng. Chỉ ĐIỀU HƯỚNG sang /orders (lọc sẵn theo
                  // máy): thu tiền / hủy dòng nợ là money-core, không làm trong drawer.
                  <Button
                    icon={<CallBellIcon size={ICON.size} />}
                    type="button"
                    variant="primary"
                    disabled={isPaused}
                    onClick={() => {
                      setOrderHost(inspectedMachine.hostName)
                      setOrderCustomerName('')
                      navigate('/orders')
                    }}
                  >
                    Thu tiền
                  </Button>
                }
              >
                <MachineServiceDebtList
                  lines={serviceDebt.lines}
                  total={serviceDebt.total}
                  error={serviceDebt.error}
                />
              </InspectorGroup>
            ) : null}

            <InspectorGroup
              icon={<Desktop size={22} weight="duotone" />}
              title="Điều khiển hệ thống"
              summary="Mở máy trạm, khởi động lại, tắt máy, ứng dụng đang chạy"
              action={
                (() => {
                  // Offline -> hanh dong hop ly nhat la Bat may; con lai la Khoi dong lai.
                  const kind: CommandKind = commandDisabledReason(COMMANDS.wakeup, [inspectedMachine], hasRight, isAdmin)
                    ? 'restart'
                    : 'wakeup'
                  const reason = commandDisabledReason(COMMANDS[kind], [inspectedMachine], hasRight, isAdmin)
                  return (
                    <Button
                      type="button"
                      variant={kind === 'restart' ? 'warning-outline' : 'secondary'}
                      disabled={kind === 'wakeup' ? Boolean(reason) : isPaused || Boolean(reason)}
                      title={reason || undefined}
                      icon={COMMAND_ICONS[kind]}
                      onClick={() => openCommand(kind, [inspectedMachine])}
                    >
                      {COMMANDS[kind].label}
                    </Button>
                  )
                })()
              }
            >
              {(() => {
                const commandButton = (kind: CommandKind) => {
                  const definition = COMMANDS[kind]
                  const reason = commandDisabledReason(definition, [inspectedMachine], hasRight, isAdmin)
                  return (
                    <Button
                      key={kind}
                      type="button"
                      variant={kind === 'shutdown' ? 'danger-outline' : kind === 'restart' ? 'warning-outline' : 'secondary'}
                      disabled={kind === 'wakeup' ? Boolean(reason) : isPaused || Boolean(reason)}
                      title={reason || undefined}
                      icon={COMMAND_ICONS[kind]}
                      onClick={() => openCommand(kind, [inspectedMachine])}
                    >
                      {definition.label}
                    </Button>
                  )
                }
                return (
                  <>
                    <div className="ws-action-grid ws-action-grid--nowrap ws-action-grid--noSeparator">
                      {(['wakeup', 'restart', 'shutdown'] as CommandKind[]).map(commandButton)}
                    </div>
                    {/* Ung dung (Dang chay/Dong het) + Man hinh may tram (Xem hinh anh/Dieu khien):
                        2 nhom 2 nut canh nhau, co vach ngan o giua -- cung pattern voi
                        "Dang nhap | Khoa may" o nhom "Phien hien tai" phia tren. */}
                    <div className="ws-action-twin">
                      <span className="ws-action-twin__title ws-action-twin__title--left">Ứng dụng</span>
                      <Button
                        icon={<AppWindow {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={isPaused}
                        onClick={() => openAppsDialog(inspectedMachine)}
                      >
                        Đang chạy
                      </Button>
                      <Button
                        icon={COMMAND_ICONS.closeApp}
                        type="button"
                        variant="secondary"
                        disabled={isPaused || Boolean(commandDisabledReason(COMMANDS.closeApp, [inspectedMachine], hasRight, isAdmin))}
                        title={commandDisabledReason(COMMANDS.closeApp, [inspectedMachine], hasRight, isAdmin) || COMMANDS.closeApp.label}
                        onClick={() => openCommand('closeApp', [inspectedMachine])}
                      >
                        Đóng hết
                      </Button>
                      <span className="ws-action-twin__title ws-action-twin__title--right">Màn hình máy trạm</span>
                      {/* task 2.22r: xem man hinh (anh tinh) + dieu khien tu xa. Quyen R_REMOTE_MACHINE nhu MFC. */}
                      <Button
                        icon={<Eye {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={Boolean(remoteDisabledReason)}
                        title={remoteDisabledReason ?? undefined}
                        onClick={() => setScreenHost(inspectedMachine.hostName)}
                      >
                        Xem hình ảnh
                      </Button>
                      <Button
                        icon={<MonitorArrowUp {...ICON} />}
                        type="button"
                        variant="secondary"
                        disabled={Boolean(remoteDisabledReason)}
                        title={remoteDisabledReason ?? undefined}
                        onClick={() => setRemoteHost(inspectedMachine.hostName)}
                      >
                        Điều khiển
                      </Button>
                    </div>
                  </>
                )
              })()}
            </InspectorGroup>

            <InspectorGroup
              icon={<Info size={22} weight="duotone" />}
              title="Thông tin kỹ thuật"
              summary={
                <span className="ws-tech-summary">
                  <span className="ws-tech-summary__text">Phiên bản {inspectedMachine.version || '—'}</span>
                  <WinLicenseBadge machine={inspectedMachine} />
                </span>
              }
              action={
                !inspectedMachine.verNew ? (
                  <span className="ws-winlic-line">
                    <StatusBadge tone="success" title="Đã mới nhất">
                      <CheckCircle size={14} weight="bold" />
                    </StatusBadge>
                  </span>
                ) : commandDisabledReason(COMMANDS.update, [inspectedMachine], hasRight, isAdmin) ? null : (
                  <Button
                    icon={<ArrowCircleUp size={13} weight="bold" aria-hidden />}
                    type="button"
                    variant="secondary"
                    className="ws-btn-gradient"
                    disabled={isPaused}
                    onClick={() => openCommand('update', [inspectedMachine])}
                  >
                    {COMMANDS.update.label}
                  </Button>
                )
              }
            >
              <dl className="ws-detail-list">
                <div>
                  <dt>Phiên bản</dt>
                  <dd>
                    <div className="ws-detail-value-row">
                      <span>{inspectedMachine.version || '—'}</span>
                      {!inspectedMachine.verNew ? (
                        <StatusBadge tone="success">
                          <CheckCircle size={14} weight="bold" />
                          Đã mới nhất
                        </StatusBadge>
                      ) : (
                        <Button
                          icon={<ArrowCircleUp size={13} weight="bold" aria-hidden />}
                          type="button"
                          variant="secondary"
                          className="ws-btn-gradient"
                          disabled={isPaused || Boolean(commandDisabledReason(COMMANDS.update, [inspectedMachine], hasRight, isAdmin))}
                          title={commandDisabledReason(COMMANDS.update, [inspectedMachine], hasRight, isAdmin) || undefined}
                          onClick={() => openCommand('update', [inspectedMachine])}
                        >
                          {COMMANDS.update.label}
                        </Button>
                      )}
                    </div>
                  </dd>
                </div>
                <div>
                  <dt>Bản quyền Windows</dt>
                  <dd><WinLicenseCell machine={inspectedMachine} /></dd>
                </div>
              </dl>
            </InspectorGroup>

            <InspectorGroup
              icon={<Circuitry size={22} weight="duotone" />}
              title="Phần cứng"
              summary={
                hw ? (
                  <span className="ws-hw-summary">
                    <span className="ws-hw-summary__item">
                      <Cpu size={14} weight="bold" className="ws-hw-summary__icon" />
                      <Thermometer size={14} weight="bold" style={{ color: TONE_TEXT_COLOR[tempTone(hw.cpu.tempC)] }} />
                      <span style={{ color: TONE_TEXT_COLOR[tempTone(hw.cpu.tempC)] }}>{num(hw.cpu.tempC, '°C') ?? '—'}</span>
                    </span>
                    <span className="ws-hw-summary__item">
                      <GraphicsCard size={14} weight="bold" className="ws-hw-summary__icon" />
                      <Thermometer size={14} weight="bold" style={{ color: TONE_TEXT_COLOR[tempTone(hw.gpu.tempC)] }} />
                      <span style={{ color: TONE_TEXT_COLOR[tempTone(hw.gpu.tempC)] }}>{num(hw.gpu.tempC, '°C') ?? '—'}</span>
                    </span>
                    {hwErrorsTitle ? (
                      <span
                        className="ws-hw-summary__item"
                        title={hwErrorsTitle}
                        aria-label={`Thiếu dữ liệu phần cứng: ${hwErrorsTitle}`}
                        style={{ color: TONE_TEXT_COLOR.warning }}
                      >
                        <Warning size={14} weight="fill" />
                      </span>
                    ) : null}
                    {hw.updatedAtSec ? (
                      <span className="ws-hw-summary__time">
                        {new Date(hw.updatedAtSec * 1000).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                          hour12: false,
                        })}
                      </span>
                    ) : null}
                  </span>
                ) : undefined
              }
            >
              <HardwareBlock hostName={inspectedMachine.hostName} />
            </InspectorGroup>
          </div>
        ) : null}
      </Drawer>

      {/* Chỉ mount khi mở: mỗi lần mở lại tự đặt khoảng ngày về hôm nay và không gọi nhật ký lúc đóng. */}
      {activityOpen && inspectedMachine ? (
        <MachineActivityDialog
          hostName={inspectedMachine.hostName}
          open
          onClose={() => setActivityOpen(false)}
        />
      ) : null}

      <Drawer
        open={paymentWaitOpen}
        title="Chờ tính tiền"
        description="Phiên vãng lai đã rời máy nhưng chưa chốt phí."
        onClose={() => setPaymentWaitOpen(false)}
      >
        <div className="ws-wait-panel">
          {paymentWaitQuery.isLoading ? (
            <StateView title="Đang tải phiên chờ" />
          ) : paymentWaitQuery.isError ? (
            <StateView
              title="Không tải được phiên chờ"
              description={(paymentWaitQuery.error as Error).message}
              action={<Button onClick={() => paymentWaitQuery.refetch()}>Thử lại</Button>}
            />
          ) : (paymentWaitQuery.data?.length ?? 0) === 0 ? (
            <StateView
              title="Không có phiên chờ"
              description="Các phiên được đưa vào chờ tính tiền sẽ xuất hiện tại đây."
            />
          ) : (
            <div className="ws-wait-list">
              {(paymentWaitQuery.data ?? []).map((log) => (
                <article key={log.id} className="ws-wait-card">
                  <header>
                    <div>
                      <strong>{log.machineName}</strong>
                      <span>Phiên #{log.id}</span>
                    </div>
                    <StatusBadge tone="warning">Chờ thu</StatusBadge>
                  </header>
                  <dl className="ws-detail-list">
                    <div><dt>Bắt đầu</dt><dd>{formatStartedAt(log.beginTime, 'minutes')}</dd></div>
                    <div><dt>Kết thúc</dt><dd>{formatStartedAt(log.endTime, 'minutes')}</dd></div>
                    <div><dt>Thời gian dùng</dt><dd>{formatDuration(log.totalTimeUsed, 'minutes')}</dd></div>
                    <div><dt>Phí thời gian</dt><dd>{formatMoney(log.totalTimeFee)}</dd></div>
                    <div><dt>Ghi chú</dt><dd>{log.note || '—'}</dd></div>
                  </dl>
                  <div className="ws-action-grid">
                    <Button
                      type="button"
                      variant="primary"
                      disabled={paymentWaitPayoutMutation.isPending}
                      onClick={() => setPayoutWaitLog(log)}
                    >
                      Tính tiền
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={availableMachines.length === 0}
                      title={availableMachines.length === 0 ? 'Không có máy Sẵn sàng' : undefined}
                      onClick={() => {
                        setContinueTarget(availableMachines[0]?.hostName ?? '')
                        setContinueWaitLog(log)
                      }}
                    >
                      Dùng tiếp
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </Drawer>

      <Drawer
        open={wakeupOpen}
        title="Mở máy trạm"
        description="Chức năng này chỉ hoạt động khi máy trạm có mainboard hổ trợ và hệ điều hành đã bật chức năng này."
        onClose={() => setWakeupOpen(false)}
        className="ws-wakeup-drawer"
        size="wide"
      >
        <div className="ws-wait-panel">
          {registeredQuery.isLoading ? (
            <StateView title="Đang tải danh sách máy" />
          ) : registeredQuery.isError ? (
            <StateView
              title="Không tải được danh sách máy"
              description={(registeredQuery.error as Error).message}
              action={<Button onClick={() => registeredQuery.refetch()}>Thử lại</Button>}
            />
          ) : offCandidates.length === 0 ? (
            <StateView
              title="Không có máy đang tắt"
              description="Mọi máy đã đăng ký đều đang kết nối."
            />
          ) : (
            <>
              <div className="ws-wakeup-toolbar">
                <div className="ws-wakeup-toolbar__row">
                  <Button
                    type="button"
                    variant="primary"
                    icon={<Power size={18} weight="bold" aria-hidden="true" />}
                    disabled={!isAdmin || wakeupChecked.size === 0 || wakeupDrawerMutation.isPending}
                    loading={wakeupDrawerMutation.isPending}
                    title={!isAdmin ? 'Chỉ quản trị viên được thực hiện' : undefined}
                    onClick={() => wakeupDrawerMutation.mutate([...wakeupChecked])}
                  >
                    Mở máy trạm ({wakeupChecked.size})
                  </Button>
                  <Button
                    type="button"
                    variant="danger-outline"
                    icon={<TrashSimple size={18} weight="bold" aria-hidden="true" />}
                    disabled={!isAdmin || wakeupChecked.size === 0}
                    title={!isAdmin ? 'Chỉ quản trị viên được thực hiện' : undefined}
                    onClick={() => setDeactivateConfirmOpen(true)}
                  >
                    Xoá máy trạm ({wakeupChecked.size})
                  </Button>
                </div>
                <div className="ws-wakeup-toolbar__row ws-wakeup-toolbar__filter">
                  <div className="ds-field ws-search">
                    <span className="ds-field__label ds-visually-hidden">Tìm nhanh</span>
                    <div className="ds-input-group ds-input-group--search">
                      <div className="ds-search-input">
                        <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
                        <input
                          className="ds-input"
                          type="search"
                          value={wakeupSearch}
                          placeholder="Tìm tên máy hoặc nhóm máy"
                          onChange={(event) => setWakeupSearch(event.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                  <span className="ws-wakeup-toolbar__total">
                    Đã chọn {wakeupChecked.size}/{offCandidates.length} máy
                  </span>
                </div>
              </div>
              {visibleWakeupCandidates.length === 0 ? (
                <StateView
                  title="Không tìm thấy máy phù hợp"
                  description="Thử từ khoá khác."
                />
              ) : (
                <div className="ws-mg-list" onPointerDown={wakeupDrag.onPointerDown}>
                  {wakeupGroups.map((group) => (
                    <WakeupGroupPanel
                      key={group.id}
                      name={group.name}
                      machines={group.machines}
                      checked={wakeupChecked}
                      results={wakeupResultByHost}
                      open={!wakeupClosedGroups[group.id]}
                      onToggleOpen={() => setWakeupClosedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))}
                      onToggleMachine={toggleWakeupChecked}
                      onToggleAll={setWakeupMachinesChecked}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </Drawer>

      <ConfirmAction
        open={deactivateConfirmOpen}
        title="Vô hiệu hoá máy trạm"
        description={`Vô hiệu hoá ${wakeupChecked.size} máy đã chọn? Máy sẽ không còn hiện trong danh sách bật từ xa cho tới khi máy kết nối lại.`}
        confirmLabel="Vô hiệu hoá"
        danger
        pending={deactivateMutation.isPending}
        onCancel={() => setDeactivateConfirmOpen(false)}
        onConfirm={() => deactivateMutation.mutate([...wakeupChecked])}
      />

      <ConfirmAction
        open={Boolean(payoutWaitLog)}
        title="Tính tiền phiên chờ"
        description={payoutWaitLog ? `${payoutWaitLog.machineName} · Phiên #${payoutWaitLog.id}` : undefined}
        confirmLabel="Tính tiền"
        pending={paymentWaitPayoutMutation.isPending}
        onCancel={() => {
          paymentWaitPayoutIntent.clearKey()
          setPayoutWaitLog(null)
        }}
        onConfirm={() => {
          if (payoutWaitLog) paymentWaitPayoutMutation.mutate(payoutWaitLog)
        }}
      >
        <div className="ws-dialog-stack">
          <InlineAlert tone="info">
            Phí sẽ được máy chủ tính lại và chống thu hai lần bằng mã giao dịch hiện tại.
          </InlineAlert>
          {payoutWaitLog ? (
            <dl className="ws-detail-list">
              <div><dt>Phí thời gian snapshot</dt><dd>{formatMoney(payoutWaitLog.totalTimeFee)}</dd></div>
              <div><dt>Người thao tác</dt><dd>{staffName || '—'}</dd></div>
            </dl>
          ) : null}
        </div>
      </ConfirmAction>

      <Dialog
        open={Boolean(continueWaitLog)}
        title="Dùng tiếp trên máy khác"
        description={continueWaitLog ? `${continueWaitLog.machineName} · Phiên #${continueWaitLog.id}` : undefined}
        size="sm"
        onClose={() => {
          if (paymentWaitContinueMutation.isPending) return
          paymentWaitContinueIntent.clearKey()
          setContinueWaitLog(null)
          setContinueTarget('')
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={paymentWaitContinueMutation.isPending}
              onClick={() => {
                paymentWaitContinueIntent.clearKey()
                setContinueWaitLog(null)
                setContinueTarget('')
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={paymentWaitContinueMutation.isPending}
              disabled={!continueTarget}
              onClick={() => paymentWaitContinueMutation.mutate()}
            >
              Chuyển phiên
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <label className="ds-field">
            <span className="ds-field__label">Máy mới đang Sẵn sàng</span>
            <Select
              className="ds-select"
              value={continueTarget}
              onChange={(event) => setContinueTarget(event.target.value)}
            >
              <option value="">Chọn máy</option>
              {availableMachines.map((machine) => (
                <option key={machine.hostName} value={machine.hostName}>
                  {machine.hostName} · {machine.machineGroupName || `Nhóm ${machine.machineGroupId}`}
                </option>
              ))}
            </Select>
          </label>
          <InlineAlert tone="warning">
            Dịch vụ và phiên chờ sẽ được chuyển đúng theo mã phiên; máy cũ không còn giữ phiên.
          </InlineAlert>
        </div>
      </Dialog>

      <ConfirmAction
        open={reloginOpen}
        title="Đăng nhập lại phiên trước"
        description="Khôi phục phiên khách vãng lai đang dở (máy vừa khởi động lại). Không ghi tiền; giờ đã dùng do máy chủ tự tính."
        confirmLabel="Đăng nhập lại"
        pending={reloginMutation.isPending}
        onCancel={() => setReloginOpen(false)}
        onConfirm={() => reloginMutation.mutate()}
      >
        <div className="ws-confirm-targets">
          <span>Đích thực hiện</span>
          <strong>{inspectedMachine?.hostName ?? ''}</strong>
        </div>
      </ConfirmAction>

      <ConfirmAction
        open={Boolean(pendingCommand)}
        title={pendingCommand ? COMMANDS[pendingCommand].label : 'Xác nhận lệnh'}
        description={pendingCommand ? COMMANDS[pendingCommand].description : undefined}
        confirmLabel={pendingCommand ? COMMANDS[pendingCommand].confirmLabel : 'Xác nhận'}
        danger={pendingCommand ? COMMANDS[pendingCommand].danger : false}
        pending={commandMutation.isPending}
        onCancel={() => setPendingCommand(null)}
        onConfirm={() => {
          if (pendingCommand) {
            commandMutation.mutate({
              kind: pendingCommand,
              hostNames: selectedMachines.map((machine) => machine.hostName),
            })
          }
        }}
      >
        <div className="ws-confirm-targets">
          <span>Đích thực hiện</span>
          <strong>{selectedMachines.map((machine) => machine.hostName).join(', ')}</strong>
        </div>
      </ConfirmAction>

      <Dialog
        open={groupDialogOpen}
        title="Đổi nhóm máy"
        description={`Áp dụng cho ${selectedMachines.length} máy đã chọn.`}
        size="sm"
        onClose={() => setGroupDialogOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={groupMutation.isPending} onClick={() => setGroupDialogOpen(false)}>Hủy</Button>
            <Button type="button" variant="primary" loading={groupMutation.isPending} disabled={!targetGroupId} onClick={() => groupMutation.mutate()}>Đổi nhóm</Button>
          </>
        }
      >
        <label className="ds-field">
          <span className="ds-field__label">Nhóm mới</span>
          <Select className="ds-select" value={targetGroupId} onChange={(event) => setTargetGroupId(Number(event.target.value))}>
            <option value={0}>Chọn nhóm máy</option>
            {(groupsQuery.data ?? []).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </Select>
        </label>
      </Dialog>

      <Dialog
        open={noteDialogOpen}
        title="Ghi chú và giữ máy"
        description={`Áp dụng cho ${noteTargets.length} máy: ${noteTargets.join(', ')}`}
        size="sm"
        onClose={() => setNoteDialogOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={noteMutation.isPending} onClick={() => setNoteDialogOpen(false)}>Hủy</Button>
            <Button type="button" variant="primary" loading={noteMutation.isPending} onClick={() => noteMutation.mutate()}>Lưu thay đổi</Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <label className="ds-field">
            <span className="ds-field__label">Ghi chú</span>
            <textarea className="ds-input ws-note-input" maxLength={100} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <label className="ws-check"><input type="checkbox" checked={lockLogin} onChange={(event) => setLockLogin(event.target.checked)} /> Giữ máy, không cho khách đăng nhập</label>
          <label className="ws-check"><input type="checkbox" checked={showLockScreen} onChange={(event) => setShowLockScreen(event.target.checked)} /> Hiện ghi chú trên màn hình khóa</label>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(moneyAction)}
        title={
          moneyAction === 'deposit' ? 'Nạp tiền hội viên'
            : moneyAction === 'giveFree' ? 'Tặng tiền'
              : moneyAction === 'credit' ? 'Cho mượn tiền'
                : moneyAction === 'suspend' ? 'Đưa phiên vào chờ tính tiền'
                  : moneyAction === 'payDebit' ? 'Thanh toán phí chuyển đến'
                    : 'Tính tiền phiên máy'
        }
        description={inspectedMachine ? `${inspectedMachine.hostName} · ${inspectedMachine.userName || 'Khách vãng lai'}` : undefined}
        size="sm"
        onClose={closeMoneyDialog}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={moneyMutation.isPending || depositQrActive}
              onClick={closeMoneyDialog}
            >
              Hủy
            </Button>
            {moneyAction !== 'deposit' || depositMethod !== 'qr' ? (
              <Button
                type="button"
                variant="primary"
                loading={moneyMutation.isPending}
                disabled={
                  (moneyAction === 'deposit' &&
                    !canSubmitDeposit(
                      depositMethod,
                      moneyAmount,
                      hasRight(RIGHTS.INPUT_NEGATIVE_MONEY),
                    )) ||
                  (moneyAction === 'giveFree' && (!moneyAmount || moneyAmount <= 0)) ||
                  (moneyAction === 'credit' && (!moneyAmount || moneyAmount <= 0))
                }
                onClick={() => moneyMutation.mutate()}
              >
                {moneyAction === 'deposit'
                  ? moneyAmount && moneyAmount < 0
                    ? depositMethod === 'transfer'
                      ? 'Xác nhận rút chuyển khoản'
                      : 'Xác nhận rút tiền mặt'
                    : depositMethod === 'transfer'
                      ? 'Xác nhận nạp chuyển khoản'
                      : 'Xác nhận nạp tiền mặt'
                  : 'Xác nhận giao dịch'}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="ws-dialog-stack">
          {moneyAction === 'deposit' && exactUser ? (
            <>
              <dl className="ws-detail-list">
                <div><dt>Người nhận</dt><dd>{exactUser.userName}</dd></div>
                <div><dt>Số dư trước</dt><dd>{formatMoney(exactUser.moneyMain)}</dd></div>
              </dl>
              <DepositAmountPanel
                value={moneyAmount}
                disabled={moneyMutation.isPending || depositQrActive}
                allowNegative={hasRight(RIGHTS.INPUT_NEGATIVE_MONEY)}
                onIntentChange={moneyIntent.clearKey}
                onChange={setMoneyAmount}
              />
              <DepositMethodSelector
                value={depositMethod}
                disabled={moneyMutation.isPending || depositQrActive}
                onChange={(method) => {
                  moneyIntent.clearKey()
                  setDepositMethod(method)
                }}
              />
              {depositMethod === 'cash' ? (
                moneyAmount && moneyAmount < 0 ? (
                  <InlineAlert tone="info">
                    Số tiền âm là thao tác rút; máy chủ vẫn kiểm tra quyền và số dư khả dụng.
                  </InlineAlert>
                ) : null
              ) : depositMethod === 'qr' ? (
                <DepositQrFlow
                  userId={exactUser.userId}
                  amount={moneyAmount}
                  disabled={moneyMutation.isPending}
                  onActiveChange={setDepositQrActive}
                  onDone={({ amount: paid }) =>
                    depositPrint.print({
                      username: exactUser.userName,
                      amount: paid,
                      method: 'qr',
                      machine: inspectedMachine?.hostName,
                    })
                  }
                />
              ) : (
                <InlineAlert tone="info">
                  {moneyAmount && moneyAmount < 0
                    ? 'Số tiền âm ghi nhận khoản rút/hoàn qua chuyển khoản; máy chủ vẫn kiểm tra quyền và số dư.'
                    : 'Chỉ xác nhận sau khi đã đối soát khoản chuyển. Giao dịch được ghi đúng loại Chuyển khoản trên máy chủ.'}
                </InlineAlert>
              )}
              {depositPrint.optionBlock}
              <div className="ws-money-preview">
                <span>Số dư dự kiến sau giao dịch</span>
                <strong>{formatMoney(exactUser.moneyMain + (moneyAmount ?? 0))}</strong>
              </div>
              <div className="ws-operator">
                <span>Phương thức</span>
                <strong>{getDepositMethodOption(depositMethod).label}</strong>
              </div>
            </>
          ) : moneyAction === 'giveFree' ? (
            <>
              <dl className="ws-detail-list">
                <div><dt>Người nhận</dt><dd>{exactUser?.userName ?? inspectedMachine?.userName ?? '—'}</dd></div>
                {exactUser ? (
                  <div><dt>Số dư tặng trước</dt><dd>{formatMoney(exactUser.moneySub)}</dd></div>
                ) : null}
              </dl>
              <MoneyInput
                label="Số tiền"
                value={moneyAmount}
                min={1_000}
                onChange={(value) => {
                  moneyIntent.clearKey()
                  setMoneyAmount(value)
                }}
              />
              {exactUser ? (
                <div className="ws-money-preview">
                  <span>Số dư dự kiến sau giao dịch</span>
                  <strong>{formatMoney(exactUser.moneySub + (moneyAmount ?? 0))}</strong>
                </div>
              ) : null}
            </>
          ) : moneyAction === 'credit' ? (
            <>
              <dl className="ws-detail-list">
                <div><dt>Người mượn</dt><dd>{exactUser?.userName ?? inspectedMachine?.userName ?? '—'}</dd></div>
                {exactUser ? (
                  <div><dt>Nợ hiện tại</dt><dd>{formatMoney(exactUser.debit)}</dd></div>
                ) : null}
              </dl>
              <MoneyInput
                label="Số tiền cho mượn"
                value={moneyAmount}
                min={1_000}
                onChange={(value) => {
                  moneyIntent.clearKey()
                  setMoneyAmount(value)
                }}
                hint="Máy chủ kiểm tra hạn mức tín dụng (CreditLimit) trước khi ghi nợ."
              />
              {exactUser ? (
                <div className="ws-money-preview">
                  <span>Nợ dự kiến sau giao dịch</span>
                  <strong>{formatMoney(exactUser.debit + (moneyAmount ?? 0))}</strong>
                </div>
              ) : null}
            </>
          ) : moneyAction === 'suspend' ? (
            <InlineAlert tone="warning">
              Phiên trả sau sẽ rời máy hiện tại và xuất hiện trong danh sách Chờ tính tiền.
            </InlineAlert>
          ) : null}
          {/* Nạp tiền KHÔNG có ô ghi chú (parity MFC); ghi chú của phiếu in cấu hình ở khối "In phiếu nạp tiền". */}
          {moneyAction !== 'giveFree' && moneyAction !== 'credit' && moneyAction !== 'deposit' ? (
            <label className="ds-field">
              <span className="ds-field__label">Ghi chú (không bắt buộc)</span>
              <input className="ds-input" maxLength={100} value={moneyNote} onChange={(event) => setMoneyNote(event.target.value)} />
            </label>
          ) : null}
          <div className="ws-operator">
            <span>Người thao tác</span>
            <strong>{staffName || '—'}</strong>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={anonymInfoOpen}
        title="Thông tin khách vãng lai"
        description={inspectedMachine ? inspectedMachine.hostName : undefined}
        size="sm"
        onClose={() => {
          if (anonymUpdateMutation.isPending || anonymAssignMutation.isPending || anonymCreateAssignMutation.isPending) return
          setAnonymInfoOpen(false)
        }}
        footer={
          assignedAnonymId ? (
            <>
              <Button type="button" variant="secondary" disabled={anonymUpdateMutation.isPending} onClick={() => setAnonymInfoOpen(false)}>
                Hủy
              </Button>
              <Button type="button" variant="primary" loading={anonymUpdateMutation.isPending} onClick={() => anonymUpdateMutation.mutate()}>
                Lưu
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" disabled={anonymCreateAssignMutation.isPending} onClick={() => setAnonymInfoOpen(false)}>
                Hủy
              </Button>
              <Button type="button" variant="primary" loading={anonymCreateAssignMutation.isPending} onClick={() => anonymCreateAssignMutation.mutate()}>
                Tạo &amp; gán
              </Button>
            </>
          )
        }
      >
        <div className="ws-dialog-stack">
          {anonymDraftError ? <InlineAlert tone="danger">{anonymDraftError}</InlineAlert> : null}

          {!assignedAnonymId ? (
            <>
              <label className="ds-field">
                <span className="ds-field__label">Tìm khách đã có hồ sơ</span>
                <div className="ds-input-group ds-input-group--search">
                  <div className="ds-search-input">
                    <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
                    <input
                      className="ds-input"
                      type="search"
                      value={anonymSearch}
                      placeholder="Nhập họ tên cần tìm..."
                      onChange={(event) => setAnonymSearch(event.target.value)}
                    />
                  </div>
                </div>
              </label>
              {anonymSearchQuery.isLoading ? (
                <p className="ws-muted">Đang tìm…</p>
              ) : (anonymSearchQuery.data ?? []).length === 0 ? (
                <p className="ws-muted">Không tìm thấy hồ sơ phù hợp.</p>
              ) : (
                <div className="ws-wait-list">
                  {(anonymSearchQuery.data ?? []).map((customer) => (
                    <article key={customer.id} className="ws-wait-card">
                      <header>
                        <div>
                          <strong>{customer.name}</strong>
                          <span>CCCD {maskIdCard(customer.idCard)}</span>
                        </div>
                      </header>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={anonymAssignMutation.isPending}
                        onClick={() => anonymAssignMutation.mutate(customer.id)}
                      >
                        Chọn
                      </Button>
                    </article>
                  ))}
                </div>
              )}
              <InlineAlert tone="info">Hoặc tạo hồ sơ mới rồi gán cho máy này:</InlineAlert>
            </>
          ) : null}

          <label className="ds-field">
            <span className="ds-field__label">Họ tên</span>
            <input
              className="ds-input"
              type="text"
              maxLength={255}
              value={anonymDraft.name}
              onChange={(event) => setAnonymDraft((current) => ({ ...current, name: event.target.value }))}
            />
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Số CCCD</span>
            <input
              className="ds-input"
              type="text"
              inputMode="numeric"
              maxLength={255}
              value={anonymDraft.idCard}
              onChange={(event) => setAnonymDraft((current) => ({ ...current, idCard: event.target.value }))}
            />
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Địa chỉ</span>
            <textarea
              className="ds-input ws-note-input"
              maxLength={255}
              value={anonymDraft.address}
              onChange={(event) => setAnonymDraft((current) => ({ ...current, address: event.target.value }))}
            />
          </label>
        </div>
      </Dialog>

      <Dialog
        open={changePcOpen}
        title="Chuyển hoặc hoán đổi máy"
        description={inspectedMachine ? `Phiên hiện tại tại ${inspectedMachine.hostName}` : undefined}
        size="sm"
        onClose={() => {
          if (changePcMutation.isPending) return
          changePcIntent.clearKey()
          setChangePcOpen(false)
          setChangePcTarget('')
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={changePcMutation.isPending}
              onClick={() => {
                changePcIntent.clearKey()
                setChangePcOpen(false)
                setChangePcTarget('')
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={changePcMutation.isPending}
              disabled={!changePcTarget}
              onClick={() => changePcMutation.mutate()}
            >
              {changePcMode === 'change' ? 'Chuyển phiên' : 'Hoán đổi máy'}
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <fieldset className="ws-choice-group">
            <legend>Kiểu chuyển</legend>
            <label>
              <input
                type="radio"
                name="change-pc-mode"
                value="change"
                checked={changePcMode === 'change'}
                onChange={() => {
                  changePcIntent.clearKey()
                  setChangePcMode('change')
                  setChangePcTarget('')
                }}
              />
              <span>
                <strong>Chuyển sang máy trống</strong>
                <small>Máy đích phải ở trạng thái Sẵn sàng.</small>
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="change-pc-mode"
                value="swap"
                checked={changePcMode === 'swap'}
                onChange={() => {
                  changePcIntent.clearKey()
                  setChangePcMode('swap')
                  setChangePcTarget('')
                }}
              />
              <span>
                <strong>Hoán đổi hai máy</strong>
                <small>Máy đích phải có phiên đang chơi.</small>
              </span>
            </label>
          </fieldset>
          <label className="ds-field">
            <span className="ds-field__label">
              {changePcMode === 'change' ? 'Máy trống đích' : 'Máy đang chơi cần hoán đổi'}
            </span>
            <Select
              className="ds-select"
              value={changePcTarget}
              onChange={(event) => {
                changePcIntent.clearKey()
                setChangePcTarget(event.target.value)
              }}
            >
              <option value="">Chọn máy đích</option>
              {changePcTargets.map((machine) => (
                <option key={machine.hostName} value={machine.hostName}>
                  {machine.hostName} · {machine.userName || machine.machineGroupName || 'Không có khách'}
                </option>
              ))}
            </Select>
          </label>
          {changePcTargets.length === 0 ? (
            <InlineAlert tone="warning">
              Không có máy phù hợp với kiểu chuyển đang chọn.
            </InlineAlert>
          ) : null}
          <InlineAlert tone="info">
            Máy chủ sẽ chuyển phiên, dịch vụ và nhật ký liên quan trong một luồng được tuần tự hóa.
          </InlineAlert>
        </div>
      </Dialog>

      <Dialog
        open={prepaidOpen}
        title="Chuyển phiên sang trả trước"
        description={inspectedMachine ? `${inspectedMachine.hostName} · Khách vãng lai trả sau` : undefined}
        size="sm"
        onClose={() => {
          if (prepaidMutation.isPending) return
          prepaidIntent.clearKey()
          setPrepaidOpen(false)
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={prepaidMutation.isPending}
              onClick={() => {
                prepaidIntent.clearKey()
                setPrepaidOpen(false)
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={prepaidMutation.isPending}
              disabled={!prepaidAmount || prepaidAmount <= 0}
              onClick={() => prepaidMutation.mutate()}
            >
              Chuyển sang trả trước
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <MoneyInput
            label="Số tiền trả trước"
            value={prepaidAmount}
            min={1_000}
            onChange={(value) => {
              prepaidIntent.clearKey()
              setPrepaidAmount(value)
            }}
            hint="Máy chủ quy đổi số tiền thành thời gian theo bảng giá hiện hành."
          />
          <div className="ws-operator">
            <span>Người thao tác</span>
            <strong>{staffName || '—'}</strong>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={anonymLoginOpen !== null}
        title={anonymLoginOpen === 'prepaid' ? 'Đăng nhập khách (trả tiền trước)' : 'Đăng nhập khách (trả tiền sau)'}
        description={inspectedMachine ? `${inspectedMachine.hostName} · Khách vãng lai` : undefined}
        size="sm"
        onClose={() => {
          if (anonymLoginMutation.isPending) return
          anonymLoginIntent.clearKey()
          setAnonymLoginOpen(null)
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={anonymLoginMutation.isPending}
              onClick={() => {
                anonymLoginIntent.clearKey()
                setAnonymLoginOpen(null)
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={anonymLoginMutation.isPending}
              disabled={
                !loginPriceId ||
                (anonymLoginOpen === 'prepaid' && (!loginChargeMoney || loginChargeMoney <= 0))
              }
              onClick={() => anonymLoginMutation.mutate()}
            >
              {anonymLoginOpen === 'prepaid' ? 'Đăng nhập trả trước' : 'Đăng nhập trả sau'}
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <label className="ds-field">
            <span className="ds-field__label">Nhóm giá</span>
            <Select
              className="ds-select"
              value={loginPriceId}
              onChange={(event) => {
                setLoginPriceId(event.target.value ? Number(event.target.value) : '')
                setLoginPriceAppRentId('')
              }}
            >
              <option value="">Chọn nhóm giá</option>
              {(loginOptionsQuery.data?.prices ?? []).map((price) => (
                <option key={price.priceId} value={price.priceId}>
                  {price.priceType} · {formatMoney(price.price)}
                </option>
              ))}
            </Select>
          </label>
          {(loginOptionsQuery.data?.priceAppRents.length ?? 0) > 0 ? (
            <label className="ds-field">
              <span className="ds-field__label">Gói ứng dụng thuê</span>
              <Select
                className="ds-select"
                value={loginPriceAppRentId}
                onChange={(event) =>
                  setLoginPriceAppRentId(event.target.value ? Number(event.target.value) : '')
                }
              >
                <option value="">Không áp dụng</option>
                {loginOptionsQuery.data?.priceAppRents.map((rent) => (
                  <option key={rent.id} value={rent.id}>
                    {rent.name} · {formatMoney(rent.price)}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {anonymLoginOpen === 'prepaid' ? (
            <MoneyInput
              label="Số tiền trả trước"
              value={loginChargeMoney}
              min={1_000}
              onChange={setLoginChargeMoney}
              hint="Máy chủ quy đổi số tiền thành thời gian theo bảng giá hiện hành."
            />
          ) : null}
          <div className="ws-operator">
            <span>Người thao tác</span>
            <strong>{staffName || '—'}</strong>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={messageDialogOpen}
        title="Nhắn tin tới máy trạm"
        description={`Gửi tới ${messageTargets.length} máy: ${messageTargets.join(', ')}`}
        size="sm"
        onClose={() => {
          if (messageMutation.isPending) return
          setMessageDialogOpen(false)
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={messageMutation.isPending}
              onClick={() => setMessageDialogOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={messageMutation.isPending}
              disabled={!messageText.trim()}
              onClick={() => messageMutation.mutate()}
            >
              Gửi tin nhắn
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          <label className="ds-field">
            <span className="ds-field__label">Nội dung (tối đa 500 ký tự)</span>
            <textarea
              className="ds-input ws-note-input"
              maxLength={500}
              value={messageText}
              onChange={(event) => setMessageText(event.target.value)}
            />
          </label>
          <InlineAlert tone="info">
            Tin nhắn hiện ngay trên màn hình máy khách đang online; máy ngoại tuyến sẽ báo
            "offline" trong kết quả. Không hiện lại trong cửa sổ chat giao diện cơ bản của thu ngân.
          </InlineAlert>
        </div>
      </Dialog>

      {screenHost ? <ScreenCaptureDialog hostName={screenHost} onClose={() => setScreenHost(null)} /> : null}
      {remoteHost ? (
        <RemoteDesktopDialog
          hostName={remoteHost}
          onClose={() => setRemoteHost(null)}
          onNoVncReady={(session) => {
            setRemoteHost(null)
            setNoVncSession(session)
          }}
        />
      ) : null}
      {noVncSession && noVncSession.ticket && noVncSession.password ? (
        <NoVncViewer
          key={noVncSession.ticket}
          hostName={noVncSession.hostName}
          ticket={noVncSession.ticket}
          password={noVncSession.password}
          mode={noVncSession.mode}
          startedAt={noVncSession.startedAt}
          onClose={() => setNoVncSession(null)}
        />
      ) : null}

      <Dialog
        open={appsDialogOpen}
        title="Ứng dụng đang chạy"
        description={inspectedMachine?.hostName}
        size="md"
        onClose={() => {
          if (closeAppMutation.isPending) return
          setAppsDialogOpen(false)
        }}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              loading={appsQueryMutation.isPending}
              onClick={() => inspectedMachine && appsQueryMutation.mutate(inspectedMachine.hostName)}
            >
              Làm mới
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={closeAppMutation.isPending}
              disabled={!hasRight(RIGHTS.CLOSE_ALL_APPS) || !appsList || appsList.length === 0}
              title={!hasRight(RIGHTS.CLOSE_ALL_APPS) ? `Thiếu quyền ${RIGHTS.CLOSE_ALL_APPS}` : undefined}
              onClick={() => closeAppMutation.mutate({ all: true })}
            >
              Đóng tất cả
            </Button>
          </>
        }
      >
        <div className="ws-dialog-stack">
          {appsQueryMutation.isPending ? <StateView title="Đang lấy danh sách ứng dụng…" /> : null}
          {appsError ? (
            <StateView
              title="Không lấy được danh sách"
              description={appsError}
              action={
                <Button
                  onClick={() => inspectedMachine && appsQueryMutation.mutate(inspectedMachine.hostName)}
                >
                  Thử lại
                </Button>
              }
            />
          ) : null}
          {!appsQueryMutation.isPending && !appsError && appsList && appsList.length === 0 ? (
            <StateView title="Không có ứng dụng nào đang chạy" />
          ) : null}
          {appsList && appsList.length > 0 ? (
            <ul className="ws-apps-list">
              {appsList.map((app) => (
                <li key={app.pid} className="ws-apps-list__row">
                  <div>
                    <strong>{app.title || `PID ${app.pid}`}</strong>
                    <small>{app.filePath || '—'}</small>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!app.closable || !hasRight(RIGHTS.CLOSE_ALL_APPS) || closeAppMutation.isPending}
                    title={
                      !app.closable
                        ? 'Máy chủ chặn đóng ứng dụng này'
                        : !hasRight(RIGHTS.CLOSE_ALL_APPS)
                          ? `Thiếu quyền ${RIGHTS.CLOSE_ALL_APPS}`
                          : undefined
                    }
                    onClick={() => closeAppMutation.mutate({ app })}
                  >
                    Đóng
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Dialog>

      {/* Gọi món hộ từ drawer chi tiết máy: máy đang xem được chọn sẵn. "In phiếu" ẩn hộp thoại gọi món
          trong lúc in (không xếp chồng 2 modal) nhưng giữ state — cùng cách trang /orders làm. */}
      <StaffOrderDialog
        open={staffOrderOpen && printDetailIds === null}
        presetHostName={inspectorHost}
        defaultMode="machine"
        onClose={() => setStaffOrderOpen(false)}
        onPrint={(detailIds) => setPrintDetailIds(detailIds)}
      />
      <PrintTicketDialog detailIds={printDetailIds} onClose={() => setPrintDetailIds(null)} />
      {depositPrint.retryDialog}
    </section>
  )
}
