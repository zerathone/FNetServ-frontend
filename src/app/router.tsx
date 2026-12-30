import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AdminRoute } from '../components/AdminRoute'
import { AuthGuard } from '../components/AuthGuard'
import { DebugMonitor } from '../components/DebugMonitor'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { MainLayout } from '../layouts/MainLayout'

const LoginPage = lazy(() =>
  import('../pages/LoginPage').then((module) => ({ default: module.LoginPage })),
)
const WorkstationsPage = lazy(() =>
  import('../features/workstations/WorkstationWorkspace').then((module) => ({
    default: module.WorkstationWorkspace,
  })),
)
const OrderQueuePage = lazy(() =>
  import('../features/orders/OrderWorkspace').then((module) => ({
    default: module.OrderWorkspace,
  })),
)
const LegacyOrderQueuePage = lazy(() =>
  import('../pages/OrderQueuePage').then((module) => ({
    default: module.OrderQueuePage,
  })),
)
const PaymentPage = lazy(() =>
  import('../features/checkout/CheckoutWorkspace').then((module) => ({
    default: module.CheckoutWorkspace,
  })),
)
const CardSalePage = lazy(() =>
  import('../features/checkout/CardSaleWorkspace').then((module) => ({
    default: module.CardSaleWorkspace,
  })),
)
const UsersPage = lazy(() =>
  import('../features/customers/CustomerWorkspace').then((module) => ({
    default: module.CustomerWorkspace,
  })),
)
const LegacyUsersPage = lazy(() =>
  import('../pages/UsersPage').then((module) => ({ default: module.UsersPage })),
)
const VoucherLogPage = lazy(() =>
  import('../features/transactions/TransactionWorkspace').then((module) => ({
    default: module.TransactionWorkspace,
  })),
)
const SystemLogPage = lazy(() =>
  import('../pages/SystemLogPage').then((module) => ({ default: module.SystemLogPage })),
)
const AppsPage = lazy(() =>
  import('../pages/AppsPage').then((module) => ({ default: module.AppsPage })),
)
const CardsPage = lazy(() =>
  import('../features/cards/CardWorkspace').then((module) => ({
    default: module.CardWorkspace,
  })),
)
const AnonymsPage = lazy(() =>
  import('../features/anonyms/AnonymWorkspace').then((module) => ({
    default: module.AnonymWorkspace,
  })),
)
const ServicesPage = lazy(() =>
  import('../features/services/ServiceCatalogWorkspace').then((module) => ({
    default: module.ServiceCatalogWorkspace,
  })),
)
const InventoryPage = lazy(() =>
  import('../features/inventory/InventoryWorkspace').then((module) => ({
    default: module.InventoryWorkspace,
  })),
)
const CombosPage = lazy(() =>
  import('../features/combos/ComboWorkspace').then((module) => ({
    default: module.ComboWorkspace,
  })),
)
const ReportsPage = lazy(() =>
  import('../pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
)
const DynamicReportPage = lazy(() =>
  import('../pages/DynamicReportPage').then((module) => ({ default: module.DynamicReportPage })),
)
const ReportRoutePage = lazy(() =>
  import('../features/reports/ReportRoutePage').then((module) => ({ default: module.ReportRoutePage })),
)
const PrinterSettingsPage = lazy(() =>
  import('../pages/PrinterSettingsPage').then((module) => ({
    default: module.PrinterSettingsPage,
  })),
)
const SettingsPage = lazy(() =>
  import('../pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)
const ServerLogPage = lazy(() =>
  import('../pages/ServerLogPage').then((module) => ({ default: module.ServerLogPage })),
)
const WebHistoryPage = lazy(() =>
  import('../pages/WebHistoryPage').then((module) => ({ default: module.WebHistoryPage })),
)
const MachineGroupsPage = lazy(() =>
  import('../pages/MachineGroupsPage').then((module) => ({
    default: module.MachineGroupsPage,
  })),
)
const UserGroupsPage = lazy(() =>
  import('../pages/UserGroupsPage').then((module) => ({ default: module.UserGroupsPage })),
)
const StaffRightsPage = lazy(() =>
  import('../pages/StaffRightsPage').then((module) => ({ default: module.StaffRightsPage })),
)
const StaffRolesPage = lazy(() =>
  import('../pages/StaffRolesPage').then((module) => ({ default: module.StaffRolesPage })),
)
const WebBlockPage = lazy(() =>
  import('../pages/WebBlockPage').then((module) => ({ default: module.WebBlockPage })),
)
const PromotionPage = lazy(() =>
  import('../pages/PromotionPage').then((module) => ({ default: module.PromotionPage })),
)
const ComponentCatalogPage = lazy(() =>
  import('../pages/ComponentCatalogPage').then((module) => ({
    default: module.ComponentCatalogPage,
  })),
)
const HealthMonitorPage = lazy(() =>
  import('../features/health-monitor/HealthMonitorPage').then((module) => ({
    default: module.HealthMonitorPage,
  })),
)
const CustomerQrDisplay = lazy(() =>
  import('../features/payments/CustomerQrDisplay').then((module) => ({
    default: module.CustomerQrDisplay,
  })),
)
const OnlineBookingPage = lazy(() =>
  import('../features/online-booking/OnlineBookingWorkspace').then((module) => ({
    default: module.OnlineBookingWorkspace,
  })),
)
const NotificationSettingsPage = lazy(() =>
  import('../features/notifications/NotificationSettingsPage').then((module) => ({
    default: module.NotificationSettingsPage,
  })),
)
const OnlineBookingSettingsPage = lazy(() =>
  import('../features/online-booking/OnlineBookingSettingsPage').then((module) => ({
    default: module.OnlineBookingSettingsPage,
  })),
)

const ShiftsPage = lazy(() =>
  import('../features/shifts/ShiftsPage').then((module) => ({
    default: module.ShiftsPage,
  })),
)

function RouteLoading() {
  return (
    <div className="route-loading" role="status" aria-label="Đang tải trang">
      <span className="route-loading__spinner" aria-hidden="true" />
    </div>
  )
}

function ProtectedRoutes() {
  return (
    <MainLayout>
      <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route path="/" element={<Navigate to="/workstations" replace />} />
          <Route path="/workstations" element={<WorkstationsPage />} />
          {/* Theo dõi hoạt động: có cả ở Thu ngân lẫn Quản lý → NGOÀI AdminRoute (như /workstations). */}
          <Route path="/health_monitor" element={<HealthMonitorPage />} />
          <Route path="/orders" element={<OrderQueuePage />} />
          {/* OB-5: trang Quản lý đặt máy trước — thu ngân có quyền R_ONLINE_BOOK_APPROVE/CANCEL hoặc
              admin; trang tự kiểm quyền (ẩn nút), server là lớp chặn thật. NGOÀI AdminRoute như /orders. */}
          <Route path="/online-booking" element={<OnlineBookingPage />} />
          {/* Ca làm việc (task work-shift S3/F2): admin hoặc nhân viên có quyền "Xem mọi ca" → NGOÀI AdminRoute như
              /online-booking; trang tự kiểm quyền (ẩn khi thiếu), server là lớp chặn thật (403). */}
          <Route path="/shifts" element={<ShiftsPage />} />
          {/* Thiết lập thông báo nổi/âm báo: tuỳ chọn theo trình duyệt (localStorage), thu ngân nào cũng
              chỉnh được → NGOÀI AdminRoute. Mở từ footer hộp thông báo (chuông). */}
          <Route path="/notification-settings" element={<NotificationSettingsPage />} />
          <Route path="/combo_sale" element={<PaymentPage />} />
          <Route path="/payments" element={<Navigate to="/combo_sale" replace />} />
          <Route path="/card-sale" element={<CardSalePage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/logs/voucher" element={<VoucherLogPage />} />
          <Route path="/logs/system" element={<SystemLogPage />} />
          {/* Nhật ký website: có trong menu Thu ngân như Nhật ký hệ thống → NGOÀI AdminRoute (GET /logs/webhistory
              server không chặn riêng admin, cùng cơ chế /logs/system; xoá nhật ký vẫn chỉ admin ở server). */}
          <Route path="/logs/webhistory" element={<WebHistoryPage />} />
          {/* Báo cáo gộp (task web-report-params): NGOÀI AdminRoute — nhân viên có quyền vẫn vào được;
              trang tự kiểm quyền (ReportPage), server là lớp chặn dự phòng. */}
          <Route path="/analysis/:slug" element={<ReportRoutePage />} />

          <Route element={<AdminRoute />}>
            <Route path="/analysis/dashboard/:slug" element={<ReportRoutePage dashboard />} />
            <Route path="/apps" element={<AppsPage />} />
            <Route path="/cards" element={<CardsPage />} />
            <Route path="/anonyms" element={<AnonymsPage />} />
            <Route path="/services" element={<ServicesPage />} />
            {/* topping-kho / T3f: nguyên liệu + sổ kho + chốt kỳ (tab trong ?tab=); tồn kho hàng hóa ở /services?tab=stock. */}
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/combos" element={<CombosPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/dynamic-reports" element={<DynamicReportPage />} />
            <Route path="/printers" element={<PrinterSettingsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/logs/server" element={<ServerLogPage />} />
            <Route path="/machine-groups" element={<MachineGroupsPage />} />
            {/* OB-5: trang Thiết lập đặt máy trước — CHỈ admin (design §12.6, không có quyền riêng). */}
            <Route path="/online-booking/settings" element={<OnlineBookingSettingsPage />} />
            <Route path="/user-groups" element={<UserGroupsPage />} />
            {/* Nhãn hội viên (Nguồn khách, task labels-3) đã gộp thành tab của trang Nhóm người dùng; giữ đường dẫn cũ cho liên kết/đánh dấu cũ. */}
            <Route path="/labels" element={<Navigate to="/user-groups?tab=labels" replace />} />
            <Route path="/users/legacy" element={<LegacyUsersPage />} />
            <Route path="/orders/legacy" element={<LegacyOrderQueuePage />} />
            <Route path="/staff-rights" element={<StaffRightsPage />} />
            {/* task staff-roles (SR-3): vai trò nhân viên — CHỈ admin (server cũng chặn isAdmin); cờ tắt ⇒ trang tự báo "chưa được bật". */}
            <Route path="/staff-roles" element={<StaffRolesPage />} />
            <Route path="/promotions" element={<PromotionPage />} />
            <Route path="/webblock" element={<WebBlockPage />} />
            <Route path="/ui-catalog" element={<ComponentCatalogPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/workstations" replace />} />
        </Routes>
      </Suspense>
    </MainLayout>
  )
}

export function AppRouter() {
  return (
    <>
      <ErrorBoundary>
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/customer-qr" element={<CustomerQrDisplay />} />
            <Route element={<AuthGuard />}>
              <Route path="/*" element={<ProtectedRoutes />} />
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
      <DebugMonitor />
    </>
  )
}
