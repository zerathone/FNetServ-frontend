import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowsClockwise,
  Broom,
  Coins,
  MagnifyingGlass,
  Printer,
  SlidersHorizontal,
  UserPlus,
  X,
} from '@phosphor-icons/react'
import { getComboCards, getUserCounts, getUsers, usersApi, type UserAccount, type UserSearchField } from '../api/users'
import {
  Button,
  ConfirmAction,
  Dialog,
  Drawer,
  InlineAlert,
  ListPagination,
  ListToolbar,
  MoneyInput,
  PageHeader,
  RefreshButton,
  Select,
  StatusBadge,
} from '../design-system/components'
import { AutoGenerateMemberDialog } from '../features/customers/AutoGenerateMemberDialog'
import { BirthdayFilter, type BirthdayChoice } from '../features/customers/BirthdayFilter'
import { birthdayMonthOptions } from '../features/customers/birthdayModel'
import { ComboCardInspector } from '../features/customers/ComboCardInspector'
import { ComboCardTable } from '../features/customers/ComboCardTable'
import { comboCardToSeed } from '../features/customers/comboCardModel'
import { CreateUserDialog } from '../features/customers/CreateUserDialog'
import { CustomerInspector } from '../features/customers/CustomerInspector'
import { UserAdvancedSearchDrawer } from '../features/customers/UserAdvancedSearchDrawer'
import { UserCleanupDialog } from '../features/customers/UserCleanupDialog'
import {
  MEMBER_GROUP_TYPE_CODE,
  USER_ADMIN_RIGHTS,
  advColumnLabel,
  advHasCriteria,
  describeAdvFilter,
  describeChangeGroupError,
  describeDeleteError,
  describeFilterError,
  isCountMismatch,
  isRbacDenied,
  type AdvFilter,
} from '../features/customers/userAdminModel'
import { getUserGroups } from '../api/user-groups'
import { CredentialFilePrintDialog } from '../features/printers/CredentialFilePrintDialog'
import { DepositAmountPanel } from '../features/payments/DepositAmountPanel'
import { DepositMethodSelector } from '../features/payments/DepositMethodSelector'
import { DepositQrFlow } from '../features/payments/DepositQrFlow'
import { useDepositReceiptPrint } from '../features/payments/useDepositReceiptPrint'
import {
  canSubmitDeposit,
  getDepositMethodOption,
  toDepositApiPaymentMethod,
  type DepositMethod,
} from '../features/payments/depositModel'
import { fingerprintIntent, useIdempotentIntent } from '../lib/idempotency'
import { invalidateMoneyQueries } from '../lib/fintechQueries'
import { getBrowserPreferences, updateBrowserPreferences } from '../preferences/preferenceStore'
import { useAuthStore } from '../store/auth'
import { pushToast } from '../store/toast'
import '../features/customers/customers.css'


type CustomerAction = 'deposit' | 'give' | 'credit' | 'payDebt' | 'transfer'

const RIGHTS = {
  GIVE_MONEY: 11,
  MONEY_TRANSFER: 25,
  INPUT_NEGATIVE_MONEY: 26,
} as const

// FIXBUG 2026-09-23: tìm theo ĐÚNG 1 trường. Gộp 3 trường = 3 lượt quét bảng hội viên ở BE.
// Tab staff/combo BE lọc in-memory theo tên đã giải mã, không nhận tham số `qby`.
const SEARCH_FIELD_LABELS: Record<UserSearchField, string> = {
  username: 'Đăng nhập',
  phone: 'Số điện thoại',
  idnumber: 'CCCD',
}
const SEARCH_FIELD_PLACEHOLDERS: Record<UserSearchField, string> = {
  username: 'Nhập từ đầu tên đăng nhập...',
  phone: 'Nhập từ đầu số điện thoại...',
  idnumber: 'Nhập từ đầu số CCCD...',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatMoney(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return `${new Intl.NumberFormat('vi-VN').format(value)} đ`
}

function maskSensitive(value: string | undefined) {
  if (!value) return '—'
  const normalized = value.trim()
  if (normalized.length <= 7) return normalized
  return `${normalized.slice(0, 3)}${'•'.repeat(Math.min(5, normalized.length - 7))}${normalized.slice(-4)}`
}

function displayName(user: UserAccount) {
  return `${user.lastName || ''} ${user.firstName || ''}`.trim() || 'Chưa cập nhật'
}

function debtAmount(user: UserAccount) {
  return Math.max(user.debit || 0, Math.abs(Math.min(0, user.moneyRemain || 0)))
}

function actionTitle(action: CustomerAction | null) {
  switch (action) {
    case 'deposit':  return 'Nạp tiền hội viên'
    case 'give':     return 'Tặng tiền hội viên'
    case 'credit':   return 'Cho mượn tiền'
    case 'payDebt':  return 'Thanh toán nợ'
    case 'transfer': return 'Chuyển tiền hội viên'
    default:         return 'Giao dịch hội viên'
  }
}

// ─── Column definitions ───────────────────────────────────────────────────────
type CustomerColumn =
  | 'userName' | 'name' | 'idNumber' | 'phone'
  | 'moneyPaid' | 'moneyUsed' | 'moneyRemain' | 'moneyMain' | 'moneySub'
  | 'groupName' | 'email' | 'note'

const CUSTOMER_COLUMNS: Array<{
  id: CustomerColumn; label: string; required?: boolean; width: string; money?: boolean
}> = [
  { id: 'userName',    label: 'Tên đăng nhập',   required: true, width: 'minmax(10rem, 1.15fr)' },
  { id: 'name',        label: 'Tên',              required: true, width: 'minmax(10rem, 1.2fr)' },
  { id: 'idNumber',    label: 'Số CCCD',                         width: '8.5rem' },
  { id: 'phone',       label: 'Điện thoại',                      width: '8.5rem' },
  { id: 'moneyPaid',   label: 'Số tiền nạp',                     width: '8rem',  money: true },
  { id: 'moneyUsed',   label: 'Số tiền đã dùng',                 width: '8rem',  money: true },
  { id: 'moneyRemain', label: 'Số tiền còn lại',                 width: '8.5rem',money: true },
  { id: 'moneyMain',   label: 'Tài khoản chính',                 width: '8.5rem',money: true },
  { id: 'moneySub',    label: 'Khuyến mãi',                      width: '8rem',  money: true },
  { id: 'groupName',   label: 'Nhóm người dùng',                 width: 'minmax(8rem, 1fr)' },
  { id: 'email',       label: 'Email',                           width: 'minmax(12rem, 1.35fr)' },
  { id: 'note',        label: 'Ghi chú',                         width: 'minmax(11rem, 1.25fr)' },
]

const DEFAULT_COLUMNS: CustomerColumn[] = [
  'userName', 'name', 'idNumber', 'phone',
  'moneyRemain', 'moneyMain', 'moneySub',
  'groupName', 'email', 'note',
]

/** Tab Nhân viên không có ví/nhóm hội viên → ẩn các cột này (chốt 2026-11-24). */
const STAFF_HIDDEN_COLUMNS: readonly CustomerColumn[] = ['moneyRemain', 'moneyMain', 'moneySub', 'groupName']

function columnValue(user: UserAccount, col: CustomerColumn): string | number {
  switch (col) {
    case 'userName':    return user.userName
    case 'name':        return displayName(user)
    case 'idNumber':    return user.idNumber || ''
    case 'phone':       return user.phone || ''
    case 'moneyPaid':   return user.moneyPaid
    case 'moneyUsed':   return user.moneyUsed
    case 'moneyRemain': return user.moneyRemain
    case 'moneyMain':   return user.moneyMain
    case 'moneySub':    return user.moneySub
    case 'groupName':   return user.groupName || ''
    case 'email':       return user.email || ''
    case 'note':        return user.note || ''
  }
}

function columnDisplay(user: UserAccount, col: CustomerColumn) {
  switch (col) {
    case 'userName':    return user.userName
    case 'name':        return `${user.lastName || ''} ${user.firstName || ''}`.trim() || '—'
    case 'idNumber':    return maskSensitive(user.idNumber)
    case 'phone':       return maskSensitive(user.phone)
    case 'moneyPaid':   return formatMoney(user.moneyPaid)
    case 'moneyUsed':   return formatMoney(user.moneyUsed)
    case 'moneyRemain': return formatMoney(user.moneyRemain)
    case 'moneyMain':   return formatMoney(user.moneyMain)
    case 'moneySub':    return formatMoney(user.moneySub)
    case 'groupName':   return user.groupName || '—'
    case 'email':       return maskSensitive(user.email)
    case 'note':        return user.note || '—'
  }
}

/** Cột hiển thị lưu chung với trang Tài khoản (`/users`) — cùng một tùy chọn trình duyệt. */
function readVisibleColumns(): CustomerColumn[] {
  const valid = new Set(CUSTOMER_COLUMNS.map((col) => col.id))
  const saved = getBrowserPreferences().customerColumns ?? []
  const optional = saved.filter((id): id is CustomerColumn => valid.has(id as CustomerColumn))
  return Array.from(
    new Set<CustomerColumn>(['userName', 'name', ...(optional.length ? optional : DEFAULT_COLUMNS)]),
  )
}

type UserType = 'member' | 'staff' | 'combo'

export function UsersPage() {
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const routeSearch = searchParams.get('search')?.trim() ?? ''

  // ── Auth ────────────────────────────────────────────────────────────────────
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const hasRight = useAuthStore((state) => state.hasRight)
  const staffName = useAuthStore((state) => state.staffName)

  // ── List state ──────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<UserType>('member')
  const [searchTerm, setSearchTerm] = useState(routeSearch)
  const [searchQuery, setSearchQuery] = useState(routeSearch)
  // `searchField` PHẢI nằm trong queryKey: thiếu nó thì đổi trường tìm sẽ ăn cache của
  // trường trước → hiển thị kết quả sai mà không có lỗi nào báo.
  const [searchField, setSearchField] = useState<UserSearchField>('username')
  // Bộ lọc sinh nhật gộp: `birthdayChoice` = đang CHỌN gì ('week' hoặc số tháng 1..12), `birthdayActive` = có đang lọc danh sách không.
  const [birthdayChoice, setBirthdayChoice] = useState<BirthdayChoice>('week')
  const [birthdayActive, setBirthdayActive] = useState(false)
  const [page, setPage] = useState(0)
  const limit = 50

  useEffect(() => {
    setActiveTab('member')
    setSearchTerm(routeSearch)
    setSearchQuery(routeSearch)
    setPage(0)
    setAdvFilter(null)
    setAdvPage(0)
  }, [routeSearch])

  // ── Sort + Column state ─────────────────────────────────────────────────────
  // null = thứ tự server: hội viên mới tạo gần nhất lên đầu (UserId giảm dần), phân trang cũng theo thứ tự này.
  const [sortColumn, setSortColumn] = useState<CustomerColumn | null>(null)
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const [visibleColumns, setVisibleColumns] = useState<CustomerColumn[]>(readVisibleColumns)
  const [columnMenuOpen, setColumnMenuOpen] = useState(false)

  // ── Legacy-only feature modals ──────────────────────────────────────────────
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false)
  const [isFilePrintOpen, setIsFilePrintOpen] = useState(false)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isCleanModalOpen, setIsCleanModalOpen] = useState(false)

  // ── Tìm kiếm nâng cao: snapshot bộ lọc đã bấm "Tìm" (null = đang dùng tìm nhanh) ──
  const [isAdvOpen, setIsAdvOpen] = useState(false)
  const [advFilter, setAdvFilter] = useState<AdvFilter | null>(null)
  const [advPage, setAdvPage] = useState(0)
  const canDeleteUsers = hasRight(USER_ADMIN_RIGHTS.DELETE_USER)
  const canChangeGroup = hasRight(USER_ADMIN_RIGHTS.USERGROUP_MODIFY_USER)

  // ── Đổi nhóm hàng loạt ──────────────────────────────────────────────────────
  type PendingGroup = { groupId: number; groupName: string; count: number }
  const [groupId, setGroupId] = useState('')
  const [pendingGroup, setPendingGroup] = useState<PendingGroup | null>(null)

  const groupsQuery = useQuery({
    queryKey: ['user-groups', 'users-page'],
    queryFn: getUserGroups,
    enabled: canChangeGroup,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
  const memberGroups = (groupsQuery.data ?? []).filter(
    (g) => g.typeCode === MEMBER_GROUP_TYPE_CODE,
  )
  const selectedGroup = memberGroups.find((g) => String(g.id) === String(groupId))

  const refreshAfterGroupChange = () => {
    void queryClient.invalidateQueries({ queryKey: ['users-adv'] })
    void queryClient.invalidateQueries({ queryKey: ['users', 'member'] })
  }

  const previewGroupMutation = useMutation({
    mutationFn: (target: { groupId: number; groupName: string }) =>
      usersApi.changeGroupBulk(advFilter as AdvFilter, target.groupId, false),
    onSuccess: (result, target) => {
      if (result.changed) {
        pushToast('Phản hồi xem trước không hợp lệ, chưa đổi nhóm.', 'error')
        return
      }
      setPendingGroup({ ...target, count: result.count })
    },
    onError: (error) => {
      if (!isRbacDenied(error)) pushToast(describeChangeGroupError(error), 'error')
    },
  })

  const changeGroupMutation = useMutation({
    mutationFn: (target: PendingGroup) =>
      usersApi.changeGroupBulk(advFilter as AdvFilter, target.groupId, true, target.count),
    onSuccess: (result, target) => {
      setPendingGroup(null)
      if (!result.changed) {
        pushToast('Máy chủ chưa đổi nhóm (mới chỉ xem trước).', 'error')
        return
      }
      pushToast(`Đã đổi nhóm ${result.count} tài khoản sang "${target.groupName}".`, 'success')
      refreshAfterGroupChange()
    },
    onError: (error) => {
      setPendingGroup(null)
      if (isRbacDenied(error)) return
      pushToast(describeChangeGroupError(error), 'error')
      if (isCountMismatch(error)) refreshAfterGroupChange()
    },
  })

  // ── Customer selection (seed pattern: sync với query sau refetch) ────────────
  const [selectedSeed, setSelectedSeed] = useState<UserAccount | null>(null)

  // ── Transaction state (aligned với CustomerWorkspace) ───────────────────────
  const [action, setAction] = useState<CustomerAction | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [depositMethod, setDepositMethod] = useState<DepositMethod>('cash')
  const [qrActive, setQrActive] = useState(false)
  const [recipientInput, setRecipientInput] = useState('')
  const [recipientQuery, setRecipientQuery] = useState('')
  const [recipient, setRecipient] = useState<UserAccount | null>(null)
  const [deleteRequested, setDeleteRequested] = useState(false)

  const transactionIntent = useIdempotentIntent('users-page-legacy')
  const depositPrint = useDepositReceiptPrint()

  // ── Queries ─────────────────────────────────────────────────────────────────
  const isAdvMode = advFilter !== null
  // Chip "Sinh nhật tuần này / tháng N": lọc ở server (cả phân trang) — chỉ có nghĩa với hội viên/nhân viên, và chỉ ở chế độ tìm nhanh.
  const birthdayFilter =
    birthdayActive && activeTab !== 'combo' && !isAdvMode
      ? birthdayChoice === 'week' ? ('week' as const) : ('month' as const)
      : undefined
  const birthdayMonthArg = typeof birthdayChoice === 'number' ? birthdayChoice : undefined
  const quickQuery = useQuery({
    // `searchField` và `birthdayFilter` PHẢI nằm trong queryKey (xem ghi chú ở searchField).
    queryKey: ['users', activeTab, page, searchQuery, searchField, birthdayFilter ?? '', birthdayFilter === 'month' ? (birthdayMonthArg ?? 0) : 0],
    queryFn: () =>
      getUsers(
        activeTab,
        limit,
        page * limit,
        searchQuery || undefined,
        activeTab === 'member' ? searchField : undefined,
        birthdayFilter,
        birthdayFilter === 'month' ? birthdayMonthArg : undefined,
      ),
    enabled: !isAdvMode && activeTab !== 'combo',
  })

  // Badge tổng số trên tab + số sinh nhật: MỘT request nhẹ cho cả 3 tab. Key nằm dưới ['users'] ⇒ thêm/xóa/đổi tài khoản
  // vốn đã invalidate ['users'] sẽ tự làm mới số. Server cũ chưa có /users/counts ⇒ lỗi âm thầm, badge ẩn.
  const countsQuery = useQuery({
    queryKey: ['users', 'counts'],
    queryFn: getUserCounts,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const birthdayWeekCount = activeTab === 'combo' ? 0 : (countsQuery.data?.birthdayWeek?.[activeTab] ?? 0)
  // Dropdown tháng: bắt đầu từ tháng hiện tại (của máy chủ), tăng dần 12 tháng; mỗi tháng kèm số tài khoản của tab đang xem.
  const birthdayMonths = countsQuery.data?.birthdayMonths
  const birthdayMonthOptionList = useMemo(
    () => birthdayMonthOptions(birthdayMonths?.current ?? 0, activeTab === 'combo' ? undefined : birthdayMonths?.[activeTab]),
    [birthdayMonths, activeTab],
  )

  // Tab Thẻ Combo: dữ liệu khác hội viên (hạn dùng, khung giờ, máy) ⇒ API + bảng riêng, cột như MFC.
  const isComboTab = activeTab === 'combo'
  const comboQuery = useQuery({
    queryKey: ['users', 'combo', page, searchQuery],
    queryFn: () => getComboCards(limit, page * limit, searchQuery || undefined),
    enabled: isComboTab && !isAdvMode,
  })
  const comboRows = useMemo(() => comboQuery.data?.items ?? [], [comboQuery.data])

  // Query nâng cao có thể quét toàn bảng PaymentTb (LAPSE) và giữ khoá MyISAM chặn luồng ghi tiền:
  // chỉ chạy khi bấm "Tìm"/đổi trang; không refetch khi focus/mount, không retry, cache 60s.
  const advQuery = useQuery({
    queryKey: ['users-adv', advFilter, advPage],
    queryFn: () => usersApi.searchAdv(advFilter as AdvFilter, limit, advPage * limit),
    enabled: isAdvMode && activeTab === 'member',
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    placeholderData: keepPreviousData,
  })

  const activeQuery = isAdvMode ? advQuery : quickQuery
  const { data, isLoading: baseLoading, isError: baseError, error: baseErrorValue } = activeQuery
  const isLoading = isComboTab ? comboQuery.isLoading : baseLoading
  const isFetching = isComboTab ? comboQuery.isFetching : activeQuery.isFetching
  const isError = isComboTab ? comboQuery.isError : baseError
  const error = isComboTab ? comboQuery.error : baseErrorValue
  const advTotal = advQuery.data?.total ?? 0
  const currentPage = isAdvMode ? advPage : page

  // ── Derived: đổi nhóm (dùng advTotal nên phải đặt sau query) ────────────────
  const hasCriteria = advHasCriteria(advFilter)
  const groupBlockReason = !canChangeGroup
    ? `Thiếu quyền ${USER_ADMIN_RIGHTS.USERGROUP_MODIFY_USER} để đổi nhóm.`
    : !advFilter
      ? 'Hãy dùng tìm kiếm nâng cao trước; đổi nhóm áp dụng cho kết quả đó.'
      : advTotal === 0
        ? 'Lần tìm gần nhất không có kết quả.'
        : !hasCriteria
          ? 'Cần ít nhất một điều kiện lọc (sắp xếp không tính).'
          : null

  const users = useMemo(() => (isComboTab ? [] : (data?.items ?? [])), [isComboTab, data])
  const listCount = isComboTab ? comboRows.length : users.length

  // Sync selected user: nếu list refetch thì selected nhận object mới (số dư cập nhật).
  // Thẻ combo: lấy hàng mới nhất từ danh sách (tên đăng nhập/ghi chú đổi sau khi sửa tài khoản phải cập nhật theo).
  const selectedComboRow = isComboTab ? comboRows.find((row) => row.userId === selectedSeed?.userId) : undefined
  const selected =
    (selectedComboRow ? comboCardToSeed(selectedComboRow) : users.find((u) => u.userId === selectedSeed?.userId)) ??
    selectedSeed

  const recipientResults = useQuery({
    queryKey: ['users', 'member', 'transfer-recipient', recipientQuery],
    queryFn: () => getUsers('member', 12, 0, recipientQuery),
    enabled: action === 'transfer' && recipientQuery.length > 0,
  })

  // Chế độ nâng cao: hiện đủ cột như MFC (kể cả đã nạp/đã dùng) và đổi nhãn khi bật LAPSE.
  const displayedColumns = useMemo(
    () =>
      CUSTOMER_COLUMNS.filter(
        (col) =>
          (isAdvMode || visibleColumns.includes(col.id)) &&
          !(activeTab === 'staff' && STAFF_HIDDEN_COLUMNS.includes(col.id)),
      ).map((col) => ({
        ...col,
        label: isAdvMode ? advColumnLabel(col.id, col.label, advFilter) : col.label,
      })),
    [visibleColumns, isAdvMode, advFilter, activeTab],
  )

  // Cột áp dụng cho tab đang xem: nhân viên bỏ cột ví/nhóm (cả ở bảng lẫn menu "Cột hiển thị").
  const tabColumns = useMemo(
    () =>
      activeTab === 'staff'
        ? CUSTOMER_COLUMNS.filter((col) => !STAFF_HIDDEN_COLUMNS.includes(col.id))
        : CUSTOMER_COLUMNS,
    [activeTab],
  )

  const sortedUsers = useMemo(() => {
    // Nâng cao: giữ NGUYÊN thứ tự server (sắp xếp toàn cục theo đã nạp/còn lại); sort client chỉ
    // xáo trong 1 trang và che mất thứ tự đó.
    if (isAdvMode) return users
    const direction = sortDirection === 'asc' ? 1 : -1
    // Chưa chọn cột (hoặc cột đang sắp xếp bị ẩn, vd chuyển sang tab Nhân viên):
    //  - Hội viên: giữ thứ tự server (mới tạo gần nhất trước) — sắp xếp phía client chỉ trong 1 trang sẽ làm lệch phân trang.
    //  - Nhân viên: server không có thứ tự ổn định ⇒ Tên đăng nhập tăng dần.
    const sortBy: CustomerColumn | null =
      sortColumn && displayedColumns.some((c) => c.id === sortColumn)
        ? sortColumn
        : activeTab === 'staff' ? 'userName' : null
    if (!sortBy) return users
    return [...users].sort((a, b) => {
      const av = columnValue(a, sortBy)
      const bv = columnValue(b, sortBy)
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * direction
      return String(av).localeCompare(String(bv), 'vi', { numeric: true, sensitivity: 'base' }) * direction
    })
  }, [users, sortColumn, sortDirection, isAdvMode, displayedColumns, activeTab])

  const tableGridStyle = useMemo(
    () => ({ '--customer-table-columns': displayedColumns.map((c) => c.width).join(' ') }) as CSSProperties,
    [displayedColumns],
  )

  // ── Mutations ───────────────────────────────────────────────────────────────

  /** Giao dịch thống nhất: deposit / give / credit / payDebt / transfer */
  const transactionMutation = useMutation({
    mutationFn: async () => {
      if (!selected || !action || !amount) {
        throw new Error('Giao dịch hoặc số tiền không hợp lệ')
      }
      if (action !== 'deposit' && amount <= 0) {
        throw new Error('Số tiền giao dịch phải lớn hơn 0')
      }
      const intent = {
        action,
        userId: selected.userId,
        amount,
        depositMethod: action === 'deposit' ? depositMethod : undefined,
        recipientId: recipient?.userId ?? 0,
      }
      const idem = transactionIntent.getKey(fingerprintIntent(intent))
      switch (action) {
        case 'deposit':
          if (!canSubmitDeposit(depositMethod, amount, hasRight(RIGHTS.INPUT_NEGATIVE_MONEY))) {
            throw new Error('Số tiền hoặc phương thức nạp không hợp lệ')
          }
          return usersApi.deposit({
            userId: selected.userId,
            chargeMoney: amount,
            paymentMethod: toDepositApiPaymentMethod(depositMethod),
            idem,
          })
        case 'give':
          return usersApi.giveFree({ userId: selected.userId, giveMoney: amount, idem })
        case 'credit':
          return usersApi.credit({ userId: selected.userId, borrowMoney: amount, idem })
        case 'payDebt':
          return usersApi.payDebt({ userId: selected.userId, amount, idem })
        case 'transfer':
          if (!recipient || recipient.userId === selected.userId) {
            throw new Error('Hãy chọn một hội viên nhận khác người gửi')
          }
          return usersApi.transfer({
            fromUserId: selected.userId,
            toUserId: recipient.userId,
            transferMoney: amount,
            idem,
          })
      }
    },
    onSuccess: () => {
      // In phiếu nạp (nếu bật) TRƯỚC khi state bị xoá. Tiền đã ghi — in lỗi không ảnh hưởng giao dịch.
      if (action === 'deposit' && selected) {
        depositPrint.print({ username: selected.userName, amount, method: depositMethod })
      }
      transactionIntent.clearKey()
      setAction(null)
      setAmount(null)
      setDepositMethod('cash')
      setQrActive(false)
      setRecipient(null)
      setRecipientInput('')
      setRecipientQuery('')
      pushToast('Giao dịch đã hoàn tất và dữ liệu đang được làm mới.', 'success')
      void invalidateMoneyQueries(queryClient)
    },
    onError: (err) => pushToast(err.message, 'error'),
  })

  /** Xóa đơn lẻ — cho admin qua nút Xóa tài khoản trong CustomerInspector */
  const deleteUserMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('Chưa chọn tài khoản cần xóa')
      return usersApi.deleteUser(selected.userId)
    },
    onSuccess: () => {
      setDeleteRequested(false)
      setSelectedSeed(null)
      pushToast('Đã xóa tài khoản hội viên và giữ lại lịch sử giao dịch.', 'success')
      void queryClient.invalidateQueries({ queryKey: ['users'] })
      void queryClient.invalidateQueries({ queryKey: ['users-adv'] })
    },
    onError: (err) => {
      setDeleteRequested(false)
      if (!isRbacDenied(err)) pushToast(describeDeleteError(err), 'error')
    },
  })

  // ── Handlers ────────────────────────────────────────────────────────────────
  const toggleSort = (col: CustomerColumn) => {
    if (sortColumn !== col) {
      setSortColumn(col)
      setSortDirection('asc')
    } else if (sortDirection === 'asc') {
      setSortDirection('desc')
    } else {
      // Lần bấm thứ ba trả về thứ tự server (mới tạo gần nhất trước), giống bảng Thẻ combo.
      setSortColumn(null)
      setSortDirection('asc')
    }
  }

  const toggleColumn = (col: CustomerColumn) => {
    if (CUSTOMER_COLUMNS.find((item) => item.id === col)?.required) return
    setVisibleColumns((current) =>
      current.includes(col) ? current.filter((item) => item !== col) : [...current, col],
    )
  }

  const chooseBirthday = (choice: BirthdayChoice) => {
    setBirthdayChoice(choice)
    setBirthdayActive(true) // chọn một mục trong danh sách = bật lọc theo mục đó
    // Lọc sinh nhật là của chế độ tìm nhanh: loại trừ với tìm nâng cao.
    setAdvFilter(null)
    setAdvPage(0)
    setPage(0)
    setSelectedSeed(null)
  }

  const toggleBirthday = () => {
    setBirthdayActive((current) => !current)
    setAdvFilter(null)
    setAdvPage(0)
    setPage(0)
    setSelectedSeed(null)
  }

  useEffect(() => {
    updateBrowserPreferences({ customerColumns: visibleColumns })
  }, [visibleColumns])

  useEffect(() => {
    if (!columnMenuOpen) return
    const closeMenu = () => setColumnMenuOpen(false)
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu()
    }
    window.addEventListener('click', closeMenu)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('click', closeMenu)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [columnMenuOpen])

  const openAction = (nextAction: CustomerAction) => {
    if (!selected) return
    if (nextAction === 'give' && !hasRight(RIGHTS.GIVE_MONEY)) {
      pushToast(`Thiếu quyền ${RIGHTS.GIVE_MONEY} để tặng tiền.`, 'info')
      return
    }
    if (nextAction === 'transfer' && !hasRight(RIGHTS.MONEY_TRANSFER)) {
      pushToast(`Thiếu quyền ${RIGHTS.MONEY_TRANSFER} để chuyển tiền.`, 'info')
      return
    }
    transactionIntent.clearKey()
    setAmount(
      nextAction === 'payDebt'
        ? debtAmount(selected) || null
        : nextAction === 'deposit'
          ? null
          : 10_000,
    )
    setDepositMethod('cash')
    setQrActive(false)
    setRecipient(null)
    setRecipientInput('')
    setRecipientQuery('')
    setAction(nextAction)
  }

  const closeAction = () => {
    if (transactionMutation.isPending) return
    if (qrActive) {
      pushToast('Hãy hủy giao dịch QR đang chờ trước khi đóng cửa sổ.', 'info')
      return
    }
    transactionIntent.clearKey()
    setAction(null)
    setAmount(null)
    setDepositMethod('cash')
    setQrActive(false)
    setRecipient(null)
    setRecipientInput('')
    setRecipientQuery('')
  }

  /** Tạo hội viên xong → mở luôn form nạp tiền cho đúng tài khoản đó */
  const openDepositForNewAccount = async (account: { username: string; kind: 'member' | 'staff' }) => {
    if (account.kind !== 'member') return
    try {
      const result = await getUsers('member', 5, 0, account.username)
      const created =
        result.items.find((u) => u.userName.toLowerCase() === account.username.toLowerCase()) ??
        result.items[0]
      if (!created) throw new Error('Không tìm thấy tài khoản vừa tạo')
      transactionIntent.clearKey()
      setAmount(null)
      setDepositMethod('cash')
      setQrActive(false)
      setRecipient(null)
      setRecipientInput('')
      setRecipientQuery('')
      setSelectedSeed(created)
      setAction('deposit')
    } catch (err) {
      pushToast(
        `Đã tạo tài khoản nhưng chưa mở được form nạp tiền: ${(err as Error).message}`,
        'error',
      )
    }
  }

  // ── Balance preview ──────────────────────────────────────────────────────────
  const balanceBefore = selected
    ? action === 'give'
      ? selected.moneySub
      : action === 'payDebt'
        ? debtAmount(selected)
        : selected.moneyMain
    : 0
  const balanceAfter =
    action === 'payDebt'
      ? Math.max(0, balanceBefore - (amount ?? 0))
      : action === 'transfer'
        ? balanceBefore - (amount ?? 0)
        : balanceBefore + (amount ?? 0)

  return (
    <section className="customer-workspace">

      {/* ── Page Header ───────────────────────────────────────────────────────── */}
      <PageHeader
        eyebrow="Thu ngân"
        title="Quản lý Tài khoản"
        actions={
          <>
            {activeTab === 'member' && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  icon={<Printer size={18} weight="bold" aria-hidden="true" />}
                  onClick={() => setIsFilePrintOpen(true)}
                >
                  In từ file
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  icon={<ArrowsClockwise size={18} weight="bold" aria-hidden="true" />}
                  onClick={() => setIsGenerateModalOpen(true)}
                >
                  Tạo hàng loạt
                </Button>
                <Button
                  type="button"
                  variant={isAdvMode ? 'primary' : 'secondary'}
                  icon={<SlidersHorizontal size={18} weight="bold" aria-hidden="true" />}
                  onClick={() => setIsAdvOpen(true)}
                >
                  Tìm kiếm nâng cao
                </Button>
                {canDeleteUsers ? (
                  <Button
                    type="button"
                    variant="danger-outline"
                    icon={<Broom size={18} weight="bold" aria-hidden="true" />}
                    onClick={() => setIsCleanModalOpen(true)}
                  >
                    Dọn dẹp tài khoản
                  </Button>
                ) : null}
              </>
            )}
            {activeTab !== 'combo' && (
              <Button
                type="button"
                variant="primary"
                icon={<UserPlus size={18} weight="bold" aria-hidden="true" />}
                onClick={() => setIsCreateOpen(true)}
              >
                Thêm {activeTab === 'member' ? 'hội viên' : 'nhân viên'}
              </Button>
            )}
          </>
        }
      />

      <div className="customer-tabs" role="tablist" aria-label="Loại tài khoản">
        {([
          ['member', 'Hội viên'],
          ['staff', 'Nhân viên'],
          ['combo', 'Thẻ combo'],
        ] as Array<[UserType, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={activeTab === id ? 'is-active' : ''}
            onClick={() => {
              setActiveTab(id)
              setPage(0)
              setSelectedSeed(null)
              setAdvFilter(null)
              setAdvPage(0)
            }}
          >
            {label}
            {typeof countsQuery.data?.[id] === 'number' ? (
              <StatusBadge tone="neutral" dot={false} title={`Tổng số ${label.toLowerCase()}`}>
                {new Intl.NumberFormat('vi-VN').format(countsQuery.data[id])}
              </StatusBadge>
            ) : null}
          </button>
        ))}
      </div>

      <div className="customer-filterbar">
      <form
        className="customer-search"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(0)
          setSearchQuery(searchTerm.trim())
          // Tìm nhanh và tìm nâng cao loại trừ nhau.
          setAdvFilter(null)
          setAdvPage(0)
        }}
      >
        <label className="ds-field">
          <span className="ds-visually-hidden">
            {activeTab === 'member' ? SEARCH_FIELD_LABELS[searchField] : 'Tìm kiếm'}
          </span>
          <div className="ds-input-group ds-input-group--search">
            {activeTab === 'member' ? (
              <Select
                value={searchField}
                aria-label="Tìm theo trường"
                onChange={(event) => {
                  setSearchField(event.target.value as UserSearchField)
                  setPage(0)
                  setSelectedSeed(null)
                }}
              >
                <option value="username">Đăng nhập</option>
                <option value="phone">Số điện thoại</option>
                <option value="idnumber">CCCD</option>
              </Select>
            ) : null}
            <div className="ds-search-input">
              <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
              <input
                className="ds-input"
                type="search"
                placeholder={
                  activeTab === 'member'
                    ? SEARCH_FIELD_PLACEHOLDERS[searchField]
                    : 'Nhập từ đầu tên đăng nhập...'
                }
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
              {(searchTerm || searchQuery) ? (
                <button
                  type="button"
                  className="ds-search-input__clear"
                  aria-label="Xóa tìm kiếm"
                  onClick={() => {
                    setSearchTerm('')
                    setSearchQuery('')
                    setPage(0)
                    setSelectedSeed(null)
                  }}
                >
                  <X size={18} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        </label>
      </form>

      {isComboTab || countsQuery.data?.birthdayWeek === undefined || birthdayMonths === undefined ? null : (
        // Một nút gộp "Sinh nhật tuần / tháng": nửa trái bật-tắt lọc, mũi tên mở danh sách Tuần này + 12 tháng (tháng hiện tại đứng đầu).
        <BirthdayFilter
          active={birthdayActive && !isAdvMode}
          choice={birthdayChoice}
          weekCount={birthdayWeekCount}
          months={birthdayMonthOptionList}
          onToggle={toggleBirthday}
          onChoose={chooseBirthday}
        />
      )}
      </div>

      {isAdvMode && advFilter ? (
        <div className="user-admin__chip" role="status">
          <span>
            Đang lọc nâng cao · <strong>{new Intl.NumberFormat('vi-VN').format(advTotal)}</strong> kết quả
            {advQuery.isFetching ? ' · đang tải…' : ''} · {describeAdvFilter(advFilter)}
          </span>
          <Button type="button" variant="ghost" onClick={() => setIsAdvOpen(true)}>
            Sửa bộ lọc
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setAdvFilter(null)
              setAdvPage(0)
              setSelectedSeed(null)
            }}
          >
            Xóa lọc
          </Button>
          {canChangeGroup && (
            <>
              <span className="user-admin__chip-sep" aria-hidden="true">|</span>
              <Select
                value={groupId}
                disabled={groupBlockReason !== null || groupsQuery.isLoading}
                title={groupBlockReason ?? undefined}
                onChange={(event) => setGroupId(event.target.value)}
              >
                <option value="">Chưa chọn</option>
                {memberGroups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                    {group.active ? '' : ' (ngừng dùng)'}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="danger-outline"
                loading={previewGroupMutation.isPending}
                disabled={!selectedGroup}
                onClick={() =>
                  selectedGroup &&
                  previewGroupMutation.mutate({ groupId: selectedGroup.id, groupName: selectedGroup.name })
                }
              >
                Chuyển nhóm
              </Button>
            </>
          )}
        </div>
      ) : null}

      <div className="customer-list-card">
        <ListToolbar
          count={
            <>
              Tổng{' '}
              <strong>
                {new Intl.NumberFormat('vi-VN').format(isAdvMode ? advTotal : listCount)}
              </strong>
            </>
          }
          actions={
            <>
              <RefreshButton
                loading={isFetching}
                onClick={() =>
                  isAdvMode
                    ? void advQuery.refetch()
                    : void queryClient.invalidateQueries({ queryKey: ['users', activeTab, page, searchQuery] })
                }
              />
              <ListPagination
                page={currentPage}
                totalPages={isAdvMode ? Math.max(1, Math.ceil(advTotal / limit)) : undefined}
                canNext={isAdvMode ? (advPage + 1) * limit < advTotal : listCount >= limit}
                onPrevious={() => {
                  if (isAdvMode) setAdvPage((current) => Math.max(0, current - 1))
                  else setPage((current) => Math.max(0, current - 1))
                  setSelectedSeed(null)
                }}
                onNext={() => {
                  if (isAdvMode) setAdvPage((current) => current + 1)
                  else setPage((current) => current + 1)
                  setSelectedSeed(null)
                }}
              />
              {/* Bảng Thẻ Combo có bộ cột cố định như MFC; chế độ nâng cao luôn hiện đủ cột ⇒ không có menu chọn cột. */}
              {isComboTab || isAdvMode ? null : (
                <div className="customer-column-picker">
                  <Button
                    type="button"
                    variant="ghost"
                    aria-haspopup="menu"
                    aria-expanded={columnMenuOpen}
                    onClick={(event) => {
                      event.stopPropagation()
                      setColumnMenuOpen((open) => !open)
                    }}
                  >
                    <span aria-hidden="true">☷</span>
                    Cột hiển thị
                  </Button>
                  {columnMenuOpen ? (
                    <div
                      className="customer-column-menu"
                      role="menu"
                      aria-label="Chọn cột hiển thị"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div>
                        <strong>Cột hiển thị</strong>
                        <span>Nhấp phải tiêu đề để mở nhanh</span>
                      </div>
                      {tabColumns.map((col) => (
                        <label key={col.id} className={col.required ? 'is-required' : ''}>
                          <input
                            type="checkbox"
                            checked={visibleColumns.includes(col.id)}
                            disabled={col.required}
                            onChange={() => toggleColumn(col.id)}
                          />
                          <span>{col.label}</span>
                          {col.required ? <small>Bắt buộc</small> : null}
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </>
          }
        />
        {isComboTab ? (
          <ComboCardTable
            rows={comboRows}
            isLoading={isLoading}
            errorMessage={isError ? (error as Error).message : null}
            onRetry={() => void queryClient.invalidateQueries({ queryKey: ['users', 'combo', page, searchQuery] })}
            emptyMessage={
              searchQuery
                ? 'Không tìm thấy thẻ combo — kiểm tra lại phần đầu tên đăng nhập.'
                : 'Chưa có thẻ combo nào.'
            }
            selectedId={selected?.userId ?? null}
            onSelect={(row) => setSelectedSeed(comboCardToSeed(row))}
          />
        ) : (
        <div className="customer-table-scroll">
          <div className="customer-table" role="table" aria-rowcount={sortedUsers.length + 1}>
            <div
              className="customer-table__header customer-table__grid"
              role="row"
              style={tableGridStyle}
              onContextMenu={(event) => {
                if (isAdvMode) return
                event.preventDefault()
                setColumnMenuOpen(true)
              }}
            >
              {displayedColumns.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  role="columnheader"
                  className={col.money ? 'is-money' : ''}
                  aria-sort={
                    !isAdvMode && sortColumn === col.id
                      ? sortDirection === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  disabled={isAdvMode}
                  title={isAdvMode ? 'Thứ tự do bộ lọc nâng cao quyết định' : undefined}
                  onClick={() => toggleSort(col.id)}
                >
                  <span>{col.label}</span>
                  {!isAdvMode && sortColumn === col.id ? (
                    <span className="customer-sort-mark" aria-hidden="true">
                      {sortDirection === 'asc' ? '↑' : '↓'}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            {isLoading ? (
              <div className="customer-table__empty" role="row">
                <div role="cell">Đang tải khách hàng…</div>
              </div>
            ) : isError ? (
              <div className="customer-table__empty" role="row">
                <div role="cell">
                  <p>
                    Không tải được danh sách —{' '}
                    {isAdvMode ? describeFilterError(error) : (error as Error).message}
                  </p>
                  <Button
                    onClick={() =>
                      isAdvMode
                        ? void advQuery.refetch()
                        : queryClient.invalidateQueries({ queryKey: ['users', activeTab, page, searchQuery] })
                    }
                  >
                    Thử lại
                  </Button>
                </div>
              </div>
            ) : sortedUsers.length === 0 ? (
              <div className="customer-table__empty" role="row">
                <div role="cell">
                  Không tìm thấy tài khoản —{' '}
                  {isAdvMode
                    ? 'không có hội viên nào khớp bộ lọc nâng cao.'
                    : birthdayFilter
                      ? (birthdayFilter === 'month' ? `tháng ${birthdayMonthArg} chưa có ai sinh nhật` : 'tuần này chưa có ai sinh nhật') + (searchQuery ? ' khớp từ khóa tìm kiếm.' : '.')
                      : searchQuery
                      ? 'kiểm tra lại phần đầu tên đăng nhập, số điện thoại hoặc CCCD.'
                      : 'danh sách hiện chưa có dữ liệu.'}
                </div>
              </div>
            ) : (
              sortedUsers.map((user) => (
                <button
                  key={user.userId}
                  type="button"
                  className={`customer-table__row customer-table__grid${
                    selected?.userId === user.userId ? ' is-selected' : ''
                  }`}
                  role="row"
                  style={tableGridStyle}
                  onClick={() => setSelectedSeed(user)}
                >
                  {displayedColumns.map((col) => (
                    <div
                      key={col.id}
                      role="cell"
                      className={col.money ? 'customer-table__money' : ''}
                      title={String(columnValue(user, col.id) || '')}
                    >
                      {col.id === 'userName'
                        ? <strong>{user.userName}</strong>
                        : columnDisplay(user, col.id)}
                    </div>
                  ))}
                </button>
              ))
            )}
          </div>{/* /customer-table */}
        </div>
        )}
      </div>{/* /customer-list-card */}

      {/* ── Account Detail Drawer ──────────────────────────────────────────────── */}
      <Drawer
        open={Boolean(selected)}
        size="wide"
        compactHeader
        className="customer-inspector-drawer"
        title={selected?.userName ?? 'Tài khoản'}
        description={
          selected
            ? activeTab === 'staff'
              ? 'Nhân viên' // danh sách nhân viên không trả họ tên; họ tên hiện trong hồ sơ bên dưới
              : isComboTab
                ? 'Thẻ combo'
                : `${displayName(selected)} · ${selected.groupName || 'Chưa có nhóm'}`
            : undefined
        }
        onClose={() => setSelectedSeed(null)}
      >
        {selected ? (
          isComboTab ? (
            // Thẻ combo không có ví/hồ sơ cá nhân: drawer riêng (loại combo, hạn dùng, khu vực, món kèm, chủ thẻ).
            <ComboCardInspector user={selected} />
          ) : (
            <CustomerInspector
              user={selected}
              userType={activeTab}
              // Xóa đơn đi qua /users/batch (gate quyền 23): thiếu quyền thì ẩn nút. Giữ điều kiện admin cũ.
              canDelete={isAdmin && canDeleteUsers}
              onOpenAction={openAction}
              onRequestDelete={() => setDeleteRequested(true)}
            />
          )
        ) : null}
      </Drawer>

      {/* ── Delete confirm ─────────────────────────────────────────────────────── */}
      <ConfirmAction
        open={deleteRequested && Boolean(selected)}
        title={activeTab === 'staff' ? 'Xóa tài khoản nhân viên?' : 'Xóa tài khoản hội viên?'}
        description={selected?.userName}
        confirmLabel="Xóa tài khoản"
        danger
        pending={deleteUserMutation.isPending}
        onCancel={() => setDeleteRequested(false)}
        onConfirm={() => deleteUserMutation.mutate()}
      >
        <InlineAlert tone="warning">
          Tài khoản sẽ bị vô hiệu hóa. Máy chủ vẫn giữ lịch sử giao dịch và sẽ từ chối nếu tài
          khoản không đủ điều kiện xóa.
        </InlineAlert>
      </ConfirmAction>

      {/* ── Transaction Dialog (thống nhất, giống CustomerWorkspace) ──────────── */}
      <Dialog
        open={Boolean(action)}
        title={actionTitle(action)}
        size="sm"
        onClose={closeAction}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={transactionMutation.isPending || qrActive}
              onClick={closeAction}
            >
              Hủy
            </Button>
            {action !== 'deposit' || depositMethod !== 'qr' ? (
              <Button
                type="button"
                variant="primary"
                loading={transactionMutation.isPending}
                disabled={
                  !amount ||
                  (action !== 'deposit' && amount <= 0) ||
                  (action === 'deposit' &&
                    !canSubmitDeposit(depositMethod, amount, hasRight(RIGHTS.INPUT_NEGATIVE_MONEY))) ||
                  (action === 'transfer' && (!recipient || recipient.userId === selected?.userId))
                }
                onClick={() => transactionMutation.mutate()}
              >
                {action === 'deposit'
                  ? amount && amount < 0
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
        {selected ? (
          <div className="customer-transaction">
            <div className="customer-identity-check">
              <strong>{selected.userName}</strong>
              <small>{displayName(selected)} · {maskSensitive(selected.phone)}</small>
            </div>

            {action !== 'deposit' ? (
              <MoneyInput
                label={action === 'payDebt' ? 'Số tiền trả nợ' : 'Số tiền'}
                icon={<Coins size={18} weight="bold" aria-hidden="true" />}
                placeholder={action === 'payDebt' ? 'Số tiền trả nợ' : 'Số tiền'}
                value={amount}
                min={1_000}
                onChange={(value) => {
                  transactionIntent.clearKey()
                  setAmount(value)
                }}
              />
            ) : (
              <DepositAmountPanel
                icon={<Coins size={18} weight="bold" aria-hidden="true" />}
                placeholder="Số tiền"
                value={amount}
                disabled={transactionMutation.isPending || qrActive}
                allowNegative={hasRight(RIGHTS.INPUT_NEGATIVE_MONEY)}
                onIntentChange={transactionIntent.clearKey}
                onChange={setAmount}
              />
            )}

            {action === 'transfer' ? (
              <div className="customer-recipient-search">
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    setRecipient(null)
                    setRecipientQuery(recipientInput.trim())
                  }}
                >
                  <label className="ds-field">
                    <span className="ds-field__label">Tìm hội viên nhận</span>
                    <input
                      className="ds-input"
                      value={recipientInput}
                      placeholder="Tên đăng nhập, SĐT hoặc CCCD"
                      onChange={(event) => setRecipientInput(event.target.value)}
                    />
                  </label>
                  <Button type="submit" variant="secondary">Tìm</Button>
                </form>
                {recipientQuery ? (
                  <div className="customer-recipient-results">
                    {(recipientResults.data?.items ?? [])
                      .filter((u) => u.userId !== selected.userId)
                      .map((u) => (
                        <button
                          key={u.userId}
                          type="button"
                          className={recipient?.userId === u.userId ? 'is-selected' : ''}
                          onClick={() => {
                            transactionIntent.clearKey()
                            setRecipient(u)
                          }}
                        >
                          <strong>{u.userName}</strong>
                          <span>{displayName(u)} · {maskSensitive(u.phone)}</span>
                        </button>
                      ))}
                    {!recipientResults.isLoading &&
                    (recipientResults.data?.items ?? []).filter(
                      (u) => u.userId !== selected.userId,
                    ).length === 0 ? (
                      <InlineAlert tone="warning">Không tìm thấy hội viên nhận phù hợp.</InlineAlert>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {action === 'deposit' ? (
              <>
                <DepositMethodSelector
                  value={depositMethod}
                  disabled={transactionMutation.isPending || qrActive}
                  onChange={(method) => {
                    transactionIntent.clearKey()
                    setDepositMethod(method)
                  }}
                />
                {depositMethod === 'cash' ? (
                  amount && amount < 0 ? (
                    <InlineAlert tone="info">
                      Số tiền âm là thao tác rút; máy chủ vẫn kiểm tra quyền và số dư khả dụng.
                    </InlineAlert>
                  ) : null
                ) : depositMethod === 'qr' ? (
                  <DepositQrFlow
                    userId={selected.userId}
                    amount={amount}
                    disabled={transactionMutation.isPending}
                    onActiveChange={setQrActive}
                    onDone={({ amount: paid }) =>
                      depositPrint.print({ username: selected.userName, amount: paid, method: 'qr' })
                    }
                  />
                ) : amount && amount < 0 ? (
                  <InlineAlert tone="info">
                    Số tiền âm ghi nhận khoản rút/hoàn qua chuyển khoản; máy chủ vẫn kiểm tra quyền và số dư.
                  </InlineAlert>
                ) : null}
                {depositPrint.optionBlock}
              </>
            ) : null}

            <dl className="customer-transaction-summary">
              {action === 'deposit' ? (
                <div>
                  <dt>Phương thức</dt>
                  <dd>{getDepositMethodOption(depositMethod).label}</dd>
                </div>
              ) : null}
              <div>
                <dt>{action === 'payDebt' ? 'Dư nợ trước' : 'Số dư nguồn trước'}</dt>
                <dd>{formatMoney(balanceBefore)}</dd>
              </div>
              <div>
                <dt>{action === 'payDebt' ? 'Dư nợ dự kiến sau' : 'Số dư nguồn dự kiến sau'}</dt>
                <dd>{formatMoney(balanceAfter)}</dd>
              </div>
              {action === 'transfer' ? (
                <div><dt>Hội viên nhận</dt><dd>{recipient?.userName || 'Chưa chọn'}</dd></div>
              ) : null}
              <div><dt>Người thao tác</dt><dd>{staffName || '—'}</dd></div>
            </dl>
          </div>
        ) : null}
      </Dialog>

      {/* ── Legacy-specific dialogs ────────────────────────────────────────────── */}
      <AutoGenerateMemberDialog
        open={isGenerateModalOpen}
        onClose={() => setIsGenerateModalOpen(false)}
      />
      {activeTab !== 'combo' && (
        <CreateUserDialog
          open={isCreateOpen}
          kind={activeTab}
          onClose={() => setIsCreateOpen(false)}
          onCreated={(account) => void openDepositForNewAccount(account)}
        />
      )}
      <CredentialFilePrintDialog
        open={isFilePrintOpen}
        kind="member"
        onClose={() => setIsFilePrintOpen(false)}
      />

      {/* ── Dọn dẹp hội viên (quyền 23) + Tìm kiếm nâng cao ──────────────────────── */}
      {isCleanModalOpen && canDeleteUsers ? (
        <UserCleanupDialog onClose={() => setIsCleanModalOpen(false)} />
      ) : null}
      <UserAdvancedSearchDrawer
        open={isAdvOpen}
        onClose={() => setIsAdvOpen(false)}
        onApply={(filter) => {
          setSearchTerm('')
          setSearchQuery('')
          setBirthdayActive(false)
          setAdvFilter(filter)
          setAdvPage(0)
          setSelectedSeed(null)
        }}
        onClear={() => {
          setAdvFilter(null)
          setAdvPage(0)
          setSelectedSeed(null)
        }}
      />

      <ConfirmAction
        open={pendingGroup !== null}
        title="Chuyển nhóm hàng loạt?"
        description={
          pendingGroup
            ? `Chuyển nhóm cho TOÀN BỘ ${new Intl.NumberFormat('vi-VN').format(pendingGroup.count)} tài khoản khớp bộ lọc (không chỉ trang đang xem) sang nhóm "${pendingGroup.groupName}"?`
            : undefined
        }
        confirmLabel="Chuyển nhóm"
        danger
        pending={changeGroupMutation.isPending}
        onCancel={() => setPendingGroup(null)}
        onConfirm={() => pendingGroup && changeGroupMutation.mutate(pendingGroup)}
      >
        <InlineAlert tone="warning">
          Thao tác ghi trực tiếp vào tài khoản hội viên và không có nút hoàn tác. Nếu số lượng thay
          đổi giữa lúc xem trước và xác nhận, máy chủ sẽ từ chối để bạn kiểm tra lại.
        </InlineAlert>
      </ConfirmAction>

      {depositPrint.retryDialog}
    </section>
  )
}
