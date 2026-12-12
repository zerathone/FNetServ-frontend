// task manage-shell — danh mục trang vai trò Quản lý: nhãn/icon/nhóm (phản chiếu `workspaces[management]` của MainLayout, KHÔNG import
// MainLayout vì kéo theo chat/license/poller) + component trang (lazy). Trạng thái open/locked/hidden KHÔNG nằm ở đây — do
// `manageShellPolicy.gateOf` quyết định; file này chỉ là dữ liệu hiển thị. `Record<ManagePath, …>` ép TS báo lỗi nếu lệch `MANAGE_PATHS`.

import { lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import {
  AppWindow, BellRinging, CalendarCheck, ClipboardText, CreditCard, Desktop, DesktopTower, Detective, FileText, Gear,
  Globe, Heartbeat, Palette, Printer, SealPercent, ShieldCheck, ShieldWarning, Storefront, TerminalWindow, Ticket,
  UserGear, Users, UsersThree, Warehouse,
} from '@phosphor-icons/react'
import { MANAGE_PATHS, type ManagePath } from './manageRoutes'

export type ManageGroupId = 'mg-customer' | 'mg-sales' | 'mg-machine' | 'mg-log' | 'mg-config'

export const MANAGE_GROUP_LABELS: Record<ManageGroupId, string> = {
  'mg-customer': 'Khách hàng & tài khoản',
  'mg-sales': 'Dịch vụ & bán hàng',
  'mg-machine': 'Máy trạm & ứng dụng',
  'mg-log': 'Nhật ký',
  'mg-config': 'Cấu hình hệ thống',
}

export const MANAGE_GROUP_BADGES: Record<ManageGroupId, string> = {
  'mg-customer': 'KH',
  'mg-sales': 'DV',
  'mg-machine': 'MÁY',
  'mg-log': 'NK',
  'mg-config': 'CH',
}

export type ManagePageDef = {
  label: string
  shortLabel: string
  icon: ReactNode
  group: ManageGroupId
  Component: LazyExoticComponent<ComponentType>
  /** Chỉ hiện khi chế độ ca bật (INT_SHIFT_MODE ≥ 1). */
  shiftOnly?: boolean
  /** Ẩn khi cờ "Bán kèm + kho nguyên liệu" (-2003) CHẮC CHẮN đang tắt (trước khi tính khóa). */
  materialOnly?: boolean
  /** Bản production vốn không thấy (như MainLayout). */
  devOnly?: boolean
  /** Mô tả thêm chỉ để tìm kiếm khớp. */
  description?: string
}

const lz = <T extends ComponentType>(load: () => Promise<{ default: T }>) => lazy(load) as LazyExoticComponent<ComponentType>

const UsersPage = lz(() => import('../../pages/UsersPage').then((m) => ({ default: m.UsersPage })))
const CardsPage = lz(() => import('../../features/cards/CardWorkspace').then((m) => ({ default: m.CardWorkspace })))
const AnonymsPage = lz(() => import('../../features/anonyms/AnonymWorkspace').then((m) => ({ default: m.AnonymWorkspace })))
const UserGroupsPage = lz(() => import('../../pages/UserGroupsPage').then((m) => ({ default: m.UserGroupsPage })))
const StaffRightsPage = lz(() => import('../../pages/StaffRightsPage').then((m) => ({ default: m.StaffRightsPage })))
const StaffRolesPage = lz(() => import('../../pages/StaffRolesPage').then((m) => ({ default: m.StaffRolesPage })))
const ServicesPage = lz(() =>
  import('../../features/services/ServiceCatalogWorkspace').then((m) => ({ default: m.ServiceCatalogWorkspace })),
)
const InventoryPage = lz(() => import('../../features/inventory/InventoryWorkspace').then((m) => ({ default: m.InventoryWorkspace })))
const CombosPage = lz(() => import('../../features/combos/ComboWorkspace').then((m) => ({ default: m.ComboWorkspace })))
const PromotionPage = lz(() => import('../../pages/PromotionPage').then((m) => ({ default: m.PromotionPage })))
const OnlineBookingSettingsPage = lz(() =>
  import('../../features/online-booking/OnlineBookingSettingsPage').then((m) => ({ default: m.OnlineBookingSettingsPage })),
)
const ShiftsPage = lz(() => import('../../features/shifts/ShiftsPage').then((m) => ({ default: m.ShiftsPage })))
const WorkstationsPage = lz(() =>
  import('../../features/workstations/WorkstationWorkspace').then((m) => ({ default: m.WorkstationWorkspace })),
)
const MachineGroupsPage = lz(() => import('../../pages/MachineGroupsPage').then((m) => ({ default: m.MachineGroupsPage })))
const HealthMonitorPage = lz(() =>
  import('../../features/health-monitor/HealthMonitorPage').then((m) => ({ default: m.HealthMonitorPage })),
)
const AppsPage = lz(() => import('../../pages/AppsPage').then((m) => ({ default: m.AppsPage })))
const WebBlockPage = lz(() => import('../../pages/WebBlockPage').then((m) => ({ default: m.WebBlockPage })))
const VoucherLogPage = lz(() =>
  import('../../features/transactions/TransactionWorkspace').then((m) => ({ default: m.TransactionWorkspace })),
)
const SystemLogPage = lz(() => import('../../pages/SystemLogPage').then((m) => ({ default: m.SystemLogPage })))
const ServerLogPage = lz(() => import('../../pages/ServerLogPage').then((m) => ({ default: m.ServerLogPage })))
const WebHistoryPage = lz(() => import('../../pages/WebHistoryPage').then((m) => ({ default: m.WebHistoryPage })))
const SettingsPage = lz(() => import('../../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const PrinterSettingsPage = lz(() => import('../../pages/PrinterSettingsPage').then((m) => ({ default: m.PrinterSettingsPage })))
const NotificationSettingsPage = lz(() =>
  import('../../features/notifications/NotificationSettingsPage').then((m) => ({ default: m.NotificationSettingsPage })),
)
const ComponentCatalogPage = lz(() =>
  import('../../pages/ComponentCatalogPage').then((m) => ({ default: m.ComponentCatalogPage })),
)

const I = 24
const d = 'duotone' as const

export const MANAGE_PAGES: Readonly<Record<ManagePath, ManagePageDef>> = {
  '/users/legacy': { label: 'Tài khoản', shortLabel: 'HV', icon: <Users size={I} weight={d} />, group: 'mg-customer', Component: UsersPage },
  '/cards': { label: 'Thẻ nạp', shortLabel: 'Thẻ', icon: <CreditCard size={I} weight={d} />, group: 'mg-customer', Component: CardsPage },
  '/anonyms': { label: 'Khách vãng lai', shortLabel: 'Khách', icon: <Detective size={I} weight={d} />, group: 'mg-customer', Component: AnonymsPage },
  '/user-groups': { label: 'Nhóm người dùng', shortLabel: 'Nhóm', icon: <UsersThree size={I} weight={d} />, group: 'mg-customer', Component: UserGroupsPage },
  '/staff-rights': { label: 'Phân quyền nhân viên', shortLabel: 'Quyền', icon: <ShieldCheck size={I} weight={d} />, group: 'mg-customer', Component: StaffRightsPage },
  '/staff-roles': { label: 'Vai trò nhân viên', shortLabel: 'Vai trò', icon: <UserGear size={I} weight={d} />, group: 'mg-customer', Component: StaffRolesPage },
  '/services': { label: 'Dịch vụ & hàng hóa', shortLabel: 'DV', icon: <Storefront size={I} weight={d} />, group: 'mg-sales', Component: ServicesPage },
  '/inventory': { label: 'Nguyên liệu', shortLabel: 'Nguyên liệu', icon: <Warehouse size={I} weight={d} />, group: 'mg-sales', Component: InventoryPage, materialOnly: true },
  '/combos': { label: 'COMBO', shortLabel: 'CB', icon: <Ticket size={I} weight={d} />, group: 'mg-sales', Component: CombosPage },
  '/promotions': { label: 'Khuyến mãi', shortLabel: 'KM', icon: <SealPercent size={I} weight={d} />, group: 'mg-sales', Component: PromotionPage },
  '/online-booking/settings': { label: 'Đặt máy online', shortLabel: 'Đặt máy', icon: <CalendarCheck size={I} weight={d} />, group: 'mg-sales', Component: OnlineBookingSettingsPage },
  '/shifts': { label: 'Ca làm việc', shortLabel: 'Ca', icon: <ClipboardText size={I} weight={d} />, group: 'mg-sales', Component: ShiftsPage, shiftOnly: true, description: 'doanh thu theo ca, đối soát, đóng ca' },
  '/workstations': { label: 'Máy trạm', shortLabel: 'Máy', icon: <Desktop size={I} weight={d} />, group: 'mg-machine', Component: WorkstationsPage },
  '/machine-groups': { label: 'Nhóm máy', shortLabel: 'Nhóm', icon: <DesktopTower size={I} weight={d} />, group: 'mg-machine', Component: MachineGroupsPage },
  '/health_monitor': { label: 'Theo dõi hoạt động', shortLabel: 'Theo dõi', icon: <Heartbeat size={I} weight={d} />, group: 'mg-machine', Component: HealthMonitorPage },
  '/apps': { label: 'Ứng dụng', shortLabel: 'App', icon: <AppWindow size={I} weight={d} />, group: 'mg-machine', Component: AppsPage },
  '/webblock': { label: 'Khống chế Web/App', shortLabel: 'Web', icon: <ShieldWarning size={I} weight={d} />, group: 'mg-machine', Component: WebBlockPage },
  '/logs/voucher': { label: 'Nhật ký giao dịch', shortLabel: 'GD', icon: <FileText size={I} weight={d} />, group: 'mg-log', Component: VoucherLogPage },
  '/logs/system': { label: 'Nhật ký hệ thống', shortLabel: 'HT', icon: <TerminalWindow size={I} weight={d} />, group: 'mg-log', Component: SystemLogPage },
  '/logs/server': { label: 'Nhật ký máy chủ', shortLabel: 'SV', icon: <TerminalWindow size={I} weight={d} />, group: 'mg-log', Component: ServerLogPage },
  '/logs/webhistory': { label: 'Nhật ký duyệt web', shortLabel: 'Web', icon: <Globe size={I} weight={d} />, group: 'mg-log', Component: WebHistoryPage },
  '/settings': { label: 'Cài đặt', shortLabel: 'Đặt', icon: <Gear size={I} weight={d} />, group: 'mg-config', Component: SettingsPage },
  '/printers': { label: 'Máy in', shortLabel: 'In', icon: <Printer size={I} weight={d} />, group: 'mg-config', Component: PrinterSettingsPage },
  '/notification-settings': { label: 'Thiết lập thông báo', shortLabel: 'TB', icon: <BellRinging size={I} weight={d} />, group: 'mg-config', Component: NotificationSettingsPage },
  '/ui-catalog': { label: 'Danh mục giao diện', shortLabel: 'UI', icon: <Palette size={I} weight={d} />, group: 'mg-config', Component: ComponentCatalogPage, devOnly: true },
}

/** Theo thứ tự menu. */
export const MANAGE_PAGE_LIST: ReadonlyArray<{ to: ManagePath } & ManagePageDef> = MANAGE_PATHS.map((to) => ({
  to,
  ...MANAGE_PAGES[to],
}))
