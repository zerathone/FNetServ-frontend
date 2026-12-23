import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowLineDown,
  ArrowLineUp,
  ArrowsLeftRight,
  CheckCircle,
  HandCoins,
  MagnifyingGlass,
  QrCode,
  Stack,
  XCircle,
} from '@phosphor-icons/react'
import {
  approveBooking,
  cancelBooking,
  getBoard,
  getBookingList,
  getOnlineBookConfig,
  rejectBooking,
  type Booking,
} from '../../api/onlineBooking'
import {
  Button,
  ConfirmAction,
  DateRangePicker,
  InlineAlert,
  ListPagination,
  PageHeader,
  PollingStatus,
  SearchListButton,
  Segmented,
  Select,
  StateView,
  StatusBadge,
} from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { useRevenuePrefs } from '../../store/revenuePrefs'
import { useWsStatusStore } from '../../store/wsStatus'
import { pushToast } from '../../store/toast'
import { Steps } from '../orders/OrderSteps'
import {
  bookingSteps,
  CHANNEL_FILTER_OPTIONS,
  CHANNEL_LABEL,
  describeBookingError,
  describeFailCode,
  describePerson,
  formatDateTime,
  formatMoney,
  formatBookingRange,
  formatTimeRange,
  OB_RIGHTS,
  PAY_METHOD_LABEL,
  payMethodOf,
  PC_STATE_LABEL,
  PC_STATE_TONE,
  SLOT_SOURCE_LABEL,
  STATUS_FILTER_OPTIONS,
  STATUS_LABEL,
  STATUS_TONE,
  type ScheduleStatusFilter,
} from './onlineBookingModel'
import { ApprovalCountdownBadge } from './ApprovalCountdownBadge'
import { MachineScheduleMap } from './MachineScheduleMap'
import { MachineScheduleTimeline } from './MachineScheduleTimeline'
import { MoveMachineDialog } from './MoveMachineDialog'
import { fetchScheduleBookings } from './scheduleData'
import { StaffBookingDialog } from './StaffBookingDialog'
// Thẻ đơn + thẻ thống kê dùng chung kiểu với trang Đơn dịch vụ (order-card / order-summary).
import '../orders/orders.css'
import './online-booking.css'

const PAGE_SIZE = 20

/** OB-R3: 2 kiểu huỷ — 'cancel' = huỷ, không hoàn; 'cancelCredit' = huỷ + cộng lại tài khoản chính. */
type PendingAction = { type: 'approve' | 'reject' | 'cancel' | 'cancelCredit'; booking: Booking } | null

function todayYMD(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Khoá ghép một khung đặt trong /board với đơn tương ứng trong /list (cùng máy + giờ bắt đầu + giờ kết thúc). */
function slotKey(pc: string, from: string, to: string): string {
  return `${pc.toLowerCase()}|${from}|${to}`
}

type SearchField = 'member' | 'code' | 'pc'
const SEARCH_PLACEHOLDER: Record<SearchField, string> = {
  member: 'Nhập hoặc chọn hội viên',
  code: 'Nhập mã đơn, vd DM7K3QX',
  pc: 'Nhập hoặc chọn tên máy',
}
const PC_LIST_ID = 'ob-pc-options'

/** Cách trả tiền hiện trên thẻ Doanh thu (không có tiền mặt). `iconClass` = màu icon nền của orders.css. */
const REVENUE_METHODS: Array<{ key: 'qr' | 'wallet'; Icon: typeof QrCode; iconClass: string }> = [
  { key: 'qr', Icon: QrCode, iconClass: 'qr' },
  { key: 'wallet', Icon: HandCoins, iconClass: 'deduct' },
]

/** Trạng thái thống kê trên thẻ tổng quan (ngoài Chờ duyệt / Đã duyệt). allDates: đếm mọi ngày, ngược lại chỉ hôm nay. */
const STAT_STATUSES: Array<{ key: 'in_use' | 'done' | 'no_show' | 'cancelled' | 'rejected'; label: string; allDates: boolean }> = [
  { key: 'in_use', label: 'Đang dùng', allDates: true },
  { key: 'done', label: 'Đã dùng xong', allDates: false },
  { key: 'no_show', label: 'Không đến', allDates: false },
  { key: 'cancelled', label: 'Đã huỷ', allDates: false },
  { key: 'rejected', label: 'Từ chối / hết hạn', allDates: false },
]

export function OnlineBookingWorkspace() {
  const queryClient = useQueryClient()
  const hasRight = useAuthStore((state) => state.hasRight)
  const connected = useWsStatusStore((state) => state.connected)
  const canApprove = hasRight(OB_RIGHTS.APPROVE)
  const canCancel = hasRight(OB_RIGHTS.CANCEL)

  const [fromDate, setFromDate] = useState(() => todayYMD())
  const [toDate, setToDate] = useState(() => todayYMD())
  const [status, setStatus] = useState('')
  const [channel, setChannel] = useState('')
  // Một ô tìm kiếm gộp [combo chọn trường][ô nhập]: mã đơn / hội viên → tham số `q` của server (khớp một phần),
  // máy → tham số `pc` (khớp đúng tên máy, không phân biệt hoa thường; có gợi ý tên máy).
  const [searchField, setSearchField] = useState<SearchField>('member')
  const [searchText, setSearchText] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const keyword = searchText.trim()
  const pc = searchField === 'pc' ? keyword : ''
  const q = searchField === 'pc' ? '' : keyword
  const [page, setPage] = useState(0)
  const [staffDialogOpen, setStaffDialogOpen] = useState(false)
  /** Mục Lịch theo máy: timeline (mặc định), sơ đồ hoặc bảng danh sách như cũ. */
  const [scheduleView, setScheduleView] = useState<'map' | 'timeline' | 'list'>('timeline')
  /** Lọc trạng thái dùng chung cho hai view Sơ đồ và Timeline. */
  const [scheduleStatus, setScheduleStatus] = useState<ScheduleStatusFilter>('approved')
  // "Chi tiết" từ timeline: nhảy tới dòng đơn trong Danh sách đơn và tô sáng ít giây.
  const [highlightBookId, setHighlightBookId] = useState<number | null>(null)
  const [jumpTick, setJumpTick] = useState(0)
  /** Mã đơn đang lọc do "Chi tiết" đặt — còn thì nút X ô tìm kiếm được tô viền đỏ cho dễ thấy. */
  const [jumpCode, setJumpCode] = useState<string | null>(null)
  // Đích cuộn của "Chi tiết" = thanh bộ lọc (thấy ngay ô tìm mã đơn + nút X để thoát).
  const jumpTargetRef = useRef<HTMLElement>(null)
  // Nút nổi "Lịch hẹn": chỉ hiện khi mục Lịch hẹn nằm HOÀN TOÀN dưới khung nhìn (danh sách đơn phía trên dài đẩy nó xuống).
  // Ngược lại: danh sách đơn nằm HOÀN TOÀN phía trên khung nhìn (đang xem lịch hẹn) thì hiện nút nổi cuộn lên.
  const calendarRef = useRef<HTMLElement>(null)
  const listSectionRef = useRef<HTMLElement>(null)
  const [calendarBelow, setCalendarBelow] = useState(false)
  const [listAbove, setListAbove] = useState(false)
  // Bộ lọc trước lần nhảy đầu tiên + giá trị lần nhảy gần nhất: bấm X trên ô tìm kiếm thì trả về như cũ.
  const jumpRestoreRef = useRef<{
    before: { fromDate: string; toDate: string; status: string; channel: string; searchField: SearchField; searchText: string }
    code: string
    status: string
  } | null>(null)
  /** OB-R9: đơn đang mở hộp thoại đổi máy. */
  const [moveTarget, setMoveTarget] = useState<Booking | null>(null)
  const [action, setAction] = useState<PendingAction>(null)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  useEffect(() => setPage(0), [fromDate, toDate, status, pc, channel, q])

  useEffect(() => {
    const calendar = calendarRef.current
    const list = listSectionRef.current
    if (!calendar || !list) return
    const calendarObserver = new IntersectionObserver(
      ([entry]) => {
        const viewportBottom = entry.rootBounds?.bottom ?? window.innerHeight
        setCalendarBelow(!entry.isIntersecting && entry.boundingClientRect.top >= viewportBottom)
      },
      { threshold: 0 },
    )
    const listObserver = new IntersectionObserver(
      ([entry]) => {
        const viewportTop = entry.rootBounds?.top ?? 0
        setListAbove(!entry.isIntersecting && entry.boundingClientRect.bottom <= viewportTop)
      },
      { threshold: 0 },
    )
    calendarObserver.observe(calendar)
    listObserver.observe(list)
    return () => {
      calendarObserver.disconnect()
      listObserver.disconnect()
    }
  }, [])

  useEffect(() => {
    if (jumpTick === 0) return
    jumpTargetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [jumpTick])

  useEffect(() => {
    if (highlightBookId === null) return
    const timer = window.setTimeout(() => setHighlightBookId(null), 4_000)
    return () => window.clearTimeout(timer)
  }, [highlightBookId])

  // Đặt bộ lọc để đúng đơn đó chắc chắn hiện trong danh sách (mọi ngày, đúng trạng thái của đơn, tìm theo mã đơn), rồi cuộn tới thanh bộ lọc.
  const jumpToCode = (bookCode: string, bookStatus: string, bookId: number | null) => {
    jumpRestoreRef.current = {
      before: jumpRestoreRef.current?.before ?? { fromDate, toDate, status, channel, searchField, searchText },
      code: bookCode,
      status: bookStatus,
    }
    setStatus(bookStatus)
    setChannel('')
    setFromDate('')
    setToDate('')
    setSearchField('code')
    setSearchText(bookCode)
    setJumpCode(bookCode)
    setHighlightBookId(bookId)
    setJumpTick((tick) => tick + 1)
  }
  const jumpToBooking = (booking: Booking) => jumpToCode(booking.bookCode, booking.status, booking.bookId)

  // Link sâu từ trang Máy trạm (nút "Máy đặt trước đang dùng"): /online-booking?code=DM7K3QX&id=12 → lọc đúng đơn đó, MỌI trạng thái
  // (đơn có thể vừa đổi trạng thái sau khi bấm), như bấm "Chi tiết". Mã đơn chỉ gồm chữ + số — sai dạng thì bỏ qua.
  // Xoá tham số khỏi URL ngay để tải lại / quay lại trang không áp bộ lọc lần nữa.
  const [searchParams, setSearchParams] = useSearchParams()
  const deepCode = searchParams.get('code')
  const deepId = searchParams.get('id')
  useEffect(() => {
    if (deepCode === null) return
    if (/^[A-Za-z0-9]{1,24}$/.test(deepCode)) {
      const id = Number(deepId)
      jumpToCode(deepCode, '', Number.isInteger(id) && id > 0 ? id : null)
    }
    setSearchParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy khi tham số URL đổi
  }, [deepCode, deepId])

  // Nút X ô tìm kiếm: nếu đang ở trạng thái do "Chi tiết" đặt (chưa ai chỉnh thêm) thì trả toàn bộ bộ lọc về trước khi nhảy;
  // còn lại chỉ xoá từ khoá như bình thường.
  const clearSearch = () => {
    const jump = jumpRestoreRef.current
    jumpRestoreRef.current = null
    setJumpCode(null)
    if (
      jump &&
      searchField === 'code' &&
      searchText === jump.code &&
      status === jump.status &&
      fromDate === '' &&
      toDate === '' &&
      channel === ''
    ) {
      setFromDate(jump.before.fromDate)
      setToDate(jump.before.toDate)
      setStatus(jump.before.status)
      setChannel(jump.before.channel)
      setSearchField(jump.before.searchField)
      setSearchText(jump.before.searchText)
      return
    }
    setSearchText('')
  }

  const boardQuery = useQuery({
    queryKey: ['onlinebook-board'],
    queryFn: () => getBoard({}),
    refetchInterval: connected ? 30_000 : 10_000,
  })

  // Bảng Danh sách của Lịch hẹn: khung đặt hộ trong /board không có tên người đặt → ghép với danh sách đơn
  // cùng cửa sổ (theo máy + giờ bắt đầu + giờ kết thúc) để ghi Đặt hộ → <nhân viên>.
  const slotFromDate = boardQuery.data?.horizon.from.slice(0, 10)
  const slotToDate = boardQuery.data?.horizon.to.slice(0, 10)
  const slotBookingsQuery = useQuery({
    queryKey: ['onlinebook-schedule', slotFromDate, slotToDate],
    queryFn: () => fetchScheduleBookings(slotFromDate ?? '', slotToDate ?? ''),
    enabled: scheduleView === 'list' && Boolean(slotFromDate && slotToDate),
    refetchInterval: connected ? 30_000 : 10_000,
  })
  const slotStaffByKey = useMemo(
    () =>
      new Map(
        (slotBookingsQuery.data?.items ?? [])
          .filter((b) => b.channel === 'staff' && b.createdBy)
          .map((b) => [slotKey(b.pc, b.from, b.to), describePerson(b.createdBy)]),
      ),
    [slotBookingsQuery.data],
  )

  const queueQuery = useQuery({
    queryKey: ['onlinebook-queue'],
    queryFn: () => getBookingList({ status: 'wait_approval', limit: 50 }),
    refetchInterval: connected ? 15_000 : 5_000,
  })

  // Chế độ duyệt (approval_mode 0 = tự động). /onlinebook/config chỉ dành cho admin: tài khoản không phải admin
  // nhận lỗi → coi như duyệt thủ công (không hiện AUTO), không báo lỗi lên trang.
  const configQuery = useQuery({
    queryKey: ['onlinebook-config'],
    queryFn: getOnlineBookConfig,
    retry: false,
    staleTime: 60_000,
  })
  const autoApprove = configQuery.data?.setting.approval_mode === 0

  // Đơn đã duyệt, đang chờ khách đến nhận máy (mọi ngày) — cho thẻ thống kê "Đã duyệt".
  const confirmedQuery = useQuery({
    queryKey: ['onlinebook-confirmed'],
    queryFn: () => getBookingList({ status: 'confirmed', limit: 50 }),
    refetchInterval: connected ? 30_000 : 10_000,
  })

  // Thống kê các trạng thái kế tiếp: lấy `total` cho số đếm + tối đa 200 đơn (giới hạn của server) để cộng doanh thu.
  const today = todayYMD()
  const statQueries = useQueries({
    queries: STAT_STATUSES.map((stat) => ({
      queryKey: ['onlinebook-stat', stat.key, stat.allDates ? 'all' : today],
      queryFn: () => getBookingList({ status: stat.key, date: stat.allDates ? undefined : today, limit: 200 }),
      refetchInterval: connected ? 30_000 : 10_000,
    })),
  })
  const statData = (key: (typeof STAT_STATUSES)[number]['key']) =>
    statQueries[STAT_STATUSES.findIndex((s) => s.key === key)]?.data

  // Doanh thu hôm nay = đơn đã bị trừ tiền và KHÔNG hoàn: Đã duyệt, Đang dùng, Đã dùng xong, Không đến, và Đã huỷ
  // không hoàn (huỷ có cộng lại tài khoản chính — đã cộng hoặc đang cộng — thì tiền trả về nên không tính).
  // Từ chối / hết hạn chưa từng trừ tiền nên không tính.
  const isToday = (b: Booking) => b.from.slice(0, 10) === today
  const paidBookings: Booking[] = [
    ...(confirmedQuery.data?.items ?? []).filter(isToday),
    ...(statData('in_use')?.items ?? []).filter(isToday),
    ...(statData('done')?.items ?? []),
    ...(statData('no_show')?.items ?? []),
    ...(statData('cancelled')?.items ?? []).filter((b) => b.cancelCredit !== 'credited' && b.cancelCredit !== 'pending'),
  ]
  // Ô tròn ở góc ô "Cấn trừ": bỏ chọn = tiền cấn trừ (trừ vào số dư ví, không phải tiền thu mới) không tính vào doanh thu.
  const deductInRevenue = useRevenuePrefs((state) => state.deductInRevenue)
  const setDeductInRevenue = useRevenuePrefs((state) => state.setDeductInRevenue)
  const revenueBookings = deductInRevenue ? paidBookings : paidBookings.filter((b) => payMethodOf(b) !== 'wallet')
  const revenue = revenueBookings.reduce((sum, b) => sum + b.total, 0)
  // Server chỉ trả tối đa 200 đơn / lần (đơn chờ duyệt xác nhận 50): nếu còn nhiều hơn thì tiền bị thiếu → hiện "≥".
  const revenueTruncated =
    (confirmedQuery.data ? confirmedQuery.data.total > confirmedQuery.data.items.length : false) ||
    (['in_use', 'done', 'no_show', 'cancelled'] as const).some((key) => {
      const data = statData(key)
      return data ? data.total > data.items.length : false
    })
  const formatRevenue = (amount: number) => (revenueTruncated ? `≥ ${formatMoney(amount)}` : formatMoney(amount))

  const listQuery = useQuery({
    queryKey: ['onlinebook-list', { fromDate, toDate, status, pc, channel, q, page }],
    queryFn: () =>
      getBookingList({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        status: (status || undefined) as Booking['status'] | undefined,
        pc: pc || undefined,
        channel: (channel || undefined) as Booking['channel'] | undefined,
        q: q || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
    refetchInterval: connected ? 30_000 : 8_000,
  })

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-queue'] })
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-confirmed'] })
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-stat'] })
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-list'] })
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-board'] })
    void queryClient.invalidateQueries({ queryKey: ['onlinebook-schedule'] })
  }

  const closeAction = () => {
    setAction(null)
    setReason('')
    setActionError(null)
  }

  const approveMutation = useMutation({
    mutationFn: (booking: Booking) => approveBooking({ bookId: booking.bookId }),
    onSuccess: () => {
      pushToast('Đã duyệt đơn đặt máy.', 'success')
      invalidateAll()
      closeAction()
    },
    onError: (error) => setActionError(describeBookingError(error)),
  })

  const rejectMutation = useMutation({
    mutationFn: (vars: { booking: Booking; reason: string }) =>
      rejectBooking({ bookId: vars.booking.bookId, reason: vars.reason }),
    onSuccess: () => {
      pushToast('Đã từ chối đơn.', 'info')
      invalidateAll()
      closeAction()
    },
    onError: (error) => setActionError(describeBookingError(error)),
  })

  const cancelMutation = useMutation({
    mutationFn: (vars: { booking: Booking; reason: string; credit: boolean }) =>
      cancelBooking({ bookId: vars.booking.bookId, reason: vars.reason, credit: vars.credit }),
    onSuccess: (result, vars) => {
      if (vars.credit) {
        pushToast(
          `Đã huỷ đơn và cộng lại ${formatMoney(result.cancelCreditAmount ?? vars.booking.total)} vào tài khoản chính của hội viên.`,
          'success',
        )
      } else {
        pushToast('Đã huỷ đơn — hội viên không được hoàn tiền.', 'info')
      }
      invalidateAll()
      closeAction()
    },
    onError: (error) => {
      setActionError(describeBookingError(error))
      // Đơn có thể ĐÃ huỷ dù phần cộng lại còn đang làm (server tự làm tiếp) — làm mới danh sách.
      invalidateAll()
    },
  })

  const queueItems = queueQuery.data?.items ?? []
  // Số đếm lấy `total` của server; tiền chỉ cộng các đơn đã tải (tối đa 50 đơn mỗi loại).
  const waitCount = queueQuery.data?.total ?? 0
  const waitAmount = queueItems.reduce((sum, b) => sum + b.total, 0)
  const confirmedCount = confirmedQuery.data?.total ?? 0
  const confirmedAmount = (confirmedQuery.data?.items ?? []).reduce((sum, b) => sum + b.total, 0)

  // Bấm thẻ thống kê = lọc danh sách đơn theo trạng thái đó. Đơn chờ/đã duyệt có thể thuộc ngày khác nên bỏ lọc ngày;
  // bấm thẻ tổng thì về mặc định (mọi trạng thái, hôm nay).
  // Các trạng thái kế tiếp (đang dùng / xong / không đến / huỷ / từ chối): đếm đơn HÔM NAY (đang dùng: mọi ngày) nên
  // bấm vào thì lọc đúng khoảng ngày đó để số trên thẻ khớp với danh sách.
  const showStatus = (next: string) => {
    setStatus(next)
    const stat = STAT_STATUSES.find((s) => s.key === next)
    const d = next === '' || (stat && !stat.allDates) ? todayYMD() : ''
    setFromDate(d)
    setToDate(d)
  }

  // Mở trang: có đơn chờ duyệt thì chọn sẵn "Chờ duyệt" (như bấm thẻ đó); không có thì giữ mặc định "Đơn đang xử lý".
  // Chỉ chạy một lần khi số liệu hàng chờ về lần đầu — sau đó không ghi đè lựa chọn của người dùng.
  const didInitialFilter = useRef(false)
  const queueLoaded = queueQuery.isSuccess
  useEffect(() => {
    if (didInitialFilter.current || !queueLoaded) return
    didInitialFilter.current = true
    if (waitCount > 0) showStatus('wait_approval')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueLoaded])

  const listItems = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const pcOptions = useMemo(() => {
    const pcs = (boardQuery.data?.machines ?? []).map((m) => m.pc)
    return Array.from(new Set(pcs))
  }, [boardQuery.data])

  // Gợi ý hội viên: tên đăng nhập có trong các danh sách đơn đã tải (chờ duyệt, đã duyệt, thống kê, danh sách đang xem)
  // — tập kết quả cố định từ API, không phải gõ mò. Tính thẳng mỗi lần render (vài trăm dòng, rẻ).
  const memberOptionSet = new Set<string>()
  for (const items of [
    queueQuery.data?.items,
    confirmedQuery.data?.items,
    listQuery.data?.items,
    ...statQueries.map((query) => query.data?.items),
  ]) {
    for (const booking of items ?? []) {
      const name = booking.member?.username?.trim()
      if (name) memberOptionSet.add(name)
    }
  }
  const memberOptions = [...memberOptionSet].sort((a, b) => a.localeCompare(b, 'vi', { sensitivity: 'base' }))

  const isBusy = approveMutation.isPending || rejectMutation.isPending || cancelMutation.isPending

  const confirmLabel =
    action?.type === 'approve'
      ? 'Duyệt đơn'
      : action?.type === 'reject'
        ? 'Từ chối đơn'
        : action?.type === 'cancelCredit'
          ? 'Hủy (cộng lại tk chính)'
          : 'Huỷ, không hoàn'
  const confirmTitle =
    action?.type === 'approve'
      ? `Duyệt đơn ${action.booking.bookCode}?`
      : action?.type === 'reject'
        ? `Từ chối đơn ${action?.booking.bookCode}?`
        : action?.type === 'cancelCredit'
          ? `Huỷ đơn ${action.booking.bookCode} và cộng lại tiền?`
          : `Huỷ đơn ${action?.booking.bookCode}, không hoàn tiền?`

  const actionIsQr = action ? payMethodOf(action.booking) === 'qr' : false
  const actionMoney = action ? formatMoney(action.booking.total) : ''
  const confirmDescription =
    action?.type === 'cancel'
      ? 'Hội viên sẽ KHÔNG được hoàn tiền. Khung giờ sẽ trở về trống ngay sau khi huỷ.'
      : action?.type === 'cancelCredit'
        ? `Cộng lại đúng ${actionMoney} vào tài khoản chính của hội viên ${action.booking.member.username} (không trả tiền mặt, không chuyển khoản). Mỗi đơn chỉ cộng lại một lần. Khung giờ sẽ trở về trống ngay sau khi huỷ.`
        : action?.type === 'approve'
          ? actionIsQr
            ? `Tiền QR ${actionMoney} đã nạp vào ví hội viên lúc đặt. Duyệt sẽ trừ ${actionMoney} từ ví nếu máy vẫn còn tắt và còn trống.`
            : `Hệ thống sẽ trừ ${actionMoney} từ ví hội viên nếu máy vẫn còn tắt và còn trống.`
          : action?.type === 'reject' && actionIsQr
            ? `Tiền QR ${actionMoney} đã nạp vào ví hội viên sẽ nằm lại trong ví (không bị trừ).`
            : undefined

  const needsReason = action?.type === 'reject' || action?.type === 'cancel' || action?.type === 'cancelCredit'

  const renderBookingCard = (booking: Booking) => {
    const waiting = booking.status === 'wait_approval'
    const range = formatBookingRange(booking.from, booking.to)
    // Icon cách trả tiền (cùng icon với ô QR / Cấn trừ trên thẻ Doanh thu).
    const payMethod = payMethodOf(booking)
    const PayIcon = REVENUE_METHODS.find((m) => m.key === payMethod)?.Icon ?? HandCoins
    // Tên kênh (FZone / Đặt hộ) tô sáng; đơn đặt hộ ghi thêm "→ <nhân viên đặt>" (màu thường).
    const channelLine = (
      <>
        <b className="ob-bcard__channel">{CHANNEL_LABEL[booking.channel]}</b>
        {booking.channel === 'staff' && booking.createdBy ? ` → ${describePerson(booking.createdBy)}` : ''}
      </>
    )
    return (
      <article
        key={booking.bookId}
        className={`order-card ob-bcard${highlightBookId === booking.bookId ? ` ob-jump-glow ob-jump-glow--${jumpTick % 2}` : ''}`}
      >
        <div className="order-card__identity">
          <div className="ob-bcard__machine">
            <strong>{booking.pc}</strong>
            <span className="ob-bcard__group">{booking.machineGroup}</span>
            <StatusBadge tone={PC_STATE_TONE[booking.pcState]}>{PC_STATE_LABEL[booking.pcState]}</StatusBadge>
          </div>
          {/* Tên tài khoản + mã đơn + trạng thái cùng một hàng (tự xuống dòng khi cột hẹp) để thẻ thấp hơn. */}
          <div className="order-card__meta-row">
            <span className="order-card__username">{booking.member.username}</span>
            <span className="order-card__voucher-id">#{booking.bookCode}</span>
            {waiting ? (
              <ApprovalCountdownBadge deadline={booking.approvalDeadline} />
            ) : (
              <StatusBadge tone={STATUS_TONE[booking.status]}>{STATUS_LABEL[booking.status]}</StatusBadge>
            )}
          </div>
        </div>
        <div className="order-card__items">
          <div className="order-card__line">
            <div className="order-card__line-main">
              <strong>
                {range ? (
                  <>
                    <span className="ob-bcard__day">{range.fromDay}</span> {range.fromTime} →{' '}
                    {range.toDay ? <span className="ob-bcard__day">{range.toDay} </span> : null}
                    {range.toTime}
                  </>
                ) : (
                  '—'
                )}
              </strong>
            </div>
            <div className="order-card__line-qty order-card__line-qty--inline">
              <span className="order-card__line-qty-value">{booking.minutes} phút</span>
              <span>
                {formatMoney(booking.pricePerHour)}/giờ{booking.fee > 0 ? ` + phí ${formatMoney(booking.fee)}` : ''}
              </span>
            </div>
          </div>
          <div className="ob-bcard__log">
            <span>
              Tạo {formatDateTime(booking.createdAt)} · {channelLine}
            </span>
            {booking.approvedBy && booking.status !== 'rejected' ? <span>Duyệt: {describePerson(booking.approvedBy)}</span> : null}
            {/* Đơn bị từ chối: server ghi nhân viên bấm Từ chối vào cột người duyệt (ApprovedBy) — hiện đúng nhãn "Từ chối". */}
            {booking.status === 'rejected' && booking.approvedBy ? (
              <span>
                Từ chối: {describePerson(booking.approvedBy)}
                {booking.cancelReason ? ' — ' + booking.cancelReason : ''}
              </span>
            ) : null}
            {booking.loginAt ? <span>Khách vào máy: {formatDateTime(booking.loginAt)}</span> : null}
            {/* OB-R9: tiền của đơn vẫn là tiền của máy CŨ — dòng này là chỗ giải thích con số. */}
            {booking.movedFrom ? (
              <span>
                Đổi máy từ {booking.movedFrom.pc}
                {booking.movedFrom.at ? ` lúc ${formatDateTime(booking.movedFrom.at)}` : ''}
                {booking.movedFrom.by ? ` — ${describePerson(booking.movedFrom.by)}` : ''} (giữ nguyên tiền)
              </span>
            ) : null}
            {booking.status === 'rejected' && booking.failCode ? <span>{describeFailCode(booking.failCode)}</span> : null}
            {booking.cancelledBy ? (
              <span>
                Huỷ: {describePerson(booking.cancelledBy)}
                {booking.cancelReason ? ` — ${booking.cancelReason}` : ''}
              </span>
            ) : null}
            {booking.cancelCredit === 'credited' ? (
              <StatusBadge tone="success">
                Đã cộng lại {formatMoney(booking.cancelCreditAmount ?? booking.total)}
              </StatusBadge>
            ) : booking.cancelCredit === 'pending' ? (
              <StatusBadge tone="warning">Đang cộng lại tài khoản chính</StatusBadge>
            ) : booking.cancelCredit === 'failed' ? (
              <StatusBadge tone="danger">Cộng lại lỗi — cần đối soát</StatusBadge>
            ) : booking.status === 'cancelled' ? (
              <span>Không hoàn tiền</span>
            ) : null}
          </div>
        </div>
        <div className="order-card__total">
          <span className="ob-bcard__total-label">Tổng</span>
          <strong>{formatMoney(booking.total)}</strong>
          <StatusBadge tone={payMethod === 'qr' ? 'warning' : 'info'}>
            <span className="ob-bcard__pay">
              <PayIcon size={14} weight="fill" aria-hidden="true" />
              {PAY_METHOD_LABEL[payMethod]}
            </span>
          </StatusBadge>
        </div>
        <Steps steps={bookingSteps(booking)} label="Tiến trình đơn đặt máy" />
        <div className="order-card__actions">
          {waiting ? (
            <>
              <Button
                type="button"
                variant="primary"
                icon={<CheckCircle size={18} weight="bold" aria-hidden="true" />}
                noRight={!canApprove}
                title={canApprove ? undefined : `Cần quyền Duyệt (${OB_RIGHTS.APPROVE})`}
                onClick={() => setAction({ type: 'approve', booking })}
              >
                Duyệt
              </Button>
              <Button
                type="button"
                variant="danger-outline"
                icon={<XCircle size={18} weight="bold" aria-hidden="true" />}
                noRight={!canApprove}
                title={canApprove ? undefined : `Cần quyền Duyệt (${OB_RIGHTS.APPROVE})`}
                onClick={() => setAction({ type: 'reject', booking })}
              >
                Từ chối
              </Button>
            </>
          ) : null}
          {booking.status === 'confirmed' ? (
            <>
              {/* OB-R9: đổi máy — khách đã vào máy thì không còn đổi được (đó là chuyển phiên, việc khác).
                  Dùng quyền Duyệt chứ không phải quyền Huỷ: thao tác này không đụng tới tiền. */}
              {!booking.loginAt ? (
                <Button
                  type="button"
                  variant="secondary"
                  icon={<ArrowsLeftRight size={18} weight="bold" aria-hidden="true" />}
                  noRight={!canApprove}
                  title={canApprove ? undefined : `Cần quyền Duyệt (${OB_RIGHTS.APPROVE})`}
                  onClick={() => setMoveTarget(booking)}
                >
                  Đổi máy
                </Button>
              ) : null}
              <Button
                type="button"
                variant="danger-outline"
                noRight={!canCancel}
                title={canCancel ? undefined : `Cần quyền Huỷ đơn (${OB_RIGHTS.CANCEL})`}
                onClick={() => setAction({ type: 'cancel', booking })}
              >
                Huỷ, không hoàn
              </Button>
              <Button
                type="button"
                variant="warning-outline"
                noRight={!canCancel}
                title={canCancel ? undefined : `Cần quyền Huỷ đơn (${OB_RIGHTS.CANCEL})`}
                onClick={() => setAction({ type: 'cancelCredit', booking })}
              >
                Hủy (cộng lại tk chính)
              </Button>
            </>
          ) : null}
        </div>
      </article>
    )
  }

  return (
    <section className="ob-workspace">
      <PageHeader
        eyebrow="Đặt máy trước"
        title="Quản lý đặt máy trước"
        actions={
          <>
            <Button
              type="button"
              variant="primary"
              noRight={!canApprove}
              title={canApprove ? undefined : `Cần quyền Đặt hộ / Duyệt (${OB_RIGHTS.APPROVE})`}
              onClick={() => setStaffDialogOpen(true)}
            >
              Đặt máy
            </Button>
            <PollingStatus
              connected={connected}
              isError={queueQuery.isError || listQuery.isError}
              isFetching={queueQuery.isFetching || confirmedQuery.isFetching || listQuery.isFetching}
              dataUpdatedAt={queueQuery.dataUpdatedAt}
              intervalMs={connected ? 15_000 : 5_000}
              onRefresh={() => {
                void queueQuery.refetch()
                void confirmedQuery.refetch()
                statQueries.forEach((query) => void query.refetch())
                void listQuery.refetch()
              }}
            />
          </>
        }
      />

      <div className="order-summary" aria-label="Tổng quan đơn đặt máy">
        {/* Doanh thu hôm nay (kiểu thẻ "Doanh thu" của trang Đơn dịch vụ, không có tiền mặt) + đơn không thành. */}
        <div className="order-summary__card order-summary__card--completed">
          <div
            className="order-summary__total order-summary__total--completed ob-rev__static"
            title={`Tổng tiền các đơn hôm nay đã trừ tiền và không hoàn: Đã duyệt, Đang dùng, Đã dùng xong, Không đến và Đã huỷ không hoàn.${
              deductInRevenue ? '' : ' Không gồm cấn trừ.'
            }`}
          >
            <CheckCircle className="order-summary__total-icon" size={28} weight="fill" aria-hidden="true" />
            <div className="order-summary__total-completed-text">
              <span className="order-summary__total-label">Doanh thu</span>
              <strong className="order-summary__total-amount">{formatRevenue(revenue)}</strong>
              <small className="order-summary__total-count">{revenueBookings.length} đơn</small>
              <small className="order-summary__total-count">Hôm nay</small>
            </div>
          </div>
          <div className="order-summary__breakdown">
            {REVENUE_METHODS.map((method, index) => {
              const rows = paidBookings.filter((b) => payMethodOf(b) === method.key)
              const MethodIcon = method.Icon
              const isDeduct = method.key === 'wallet'
              const excluded = isDeduct && !deductInRevenue
              return (
                <Fragment key={method.key}>
                  {/* Bỏ check cấn trừ chỉ đổi màu số tiền (is-excluded) — giữ nguyên bố cục để ô không bị xê dịch. */}
                  {index > 0 ? (
                    <span className="order-summary__breakdown-divider" aria-hidden="true">
                      |
                    </span>
                  ) : null}
                  <div
                    className={`order-summary__row order-summary__row--static order-summary__completed-method ob-rev__method${
                      excluded ? ' is-excluded' : ''
                    }`}
                  >
                    {isDeduct ? (
                      <input
                        type="checkbox"
                        className="ob-rev__toggle"
                        checked={deductInRevenue}
                        aria-label="Tính cấn trừ vào doanh thu"
                        title={deductInRevenue ? 'Đang tính cấn trừ vào doanh thu — bấm để bỏ' : 'Không tính cấn trừ vào doanh thu — bấm để tính'}
                        onChange={(event) => setDeductInRevenue(event.target.checked)}
                      />
                    ) : null}
                    <span className="order-summary__row-label-line">
                      <span className="order-summary__label">{PAY_METHOD_LABEL[method.key]}</span>
                    </span>
                    <strong className="order-summary__row-amount">
                      {formatRevenue(rows.reduce((sum, b) => sum + b.total, 0))}
                    </strong>
                    <small className="order-summary__row-count">{rows.length} đơn</small>
                    <MethodIcon
                      className={`order-summary__row-icon-bg order-summary__row-icon-bg--${method.iconClass}`}
                      size={30}
                      weight="fill"
                      aria-hidden="true"
                    />
                  </div>
                </Fragment>
              )
            })}
            {STAT_STATUSES.map((stat, index) =>
              stat.key === 'cancelled' || stat.key === 'rejected' ? (
                <button
                  key={stat.key}
                  type="button"
                  className={`order-summary__row order-summary__completed-method ob-sum ob-sum--${stat.key} ${status === stat.key ? 'is-active' : ''}`}
                  onClick={() => showStatus(stat.key)}
                  title={`${STATUS_LABEL[stat.key]} — đơn hôm nay`}
                >
                  <span className="order-summary__row-label-line">
                    <span className={`order-summary__dot ob-sum__dot--${stat.key}`} aria-hidden="true" />
                    <span className="order-summary__label">{stat.label}</span>
                  </span>
                  {(statQueries[index]?.data?.total ?? 0) > 0 ? (
                    <strong className="order-summary__row-amount order-summary__row-amount--neutral">
                      {statQueries[index]?.data?.total} đơn
                    </strong>
                  ) : null}
                </button>
              ) : null,
            )}
          </div>
        </div>

        <div className="order-summary__card">
          <button
            type="button"
            className={`order-summary__total ${status === '' ? 'is-active' : ''}`}
            title="Bỏ lọc trạng thái, xem tất cả đơn hôm nay"
            onClick={() => showStatus('')}
          >
            <Stack className="order-summary__total-icon--pending" size={28} weight="fill" aria-hidden="true" />
            <div className="order-summary__total__text">
              <span>Đơn đang xử lý</span>
              <small className="order-summary__hint order-summary__total-hint">
                {formatMoney(waitAmount + confirmedAmount)}
              </small>
            </div>
            {waitCount + confirmedCount > 0 ? <strong>{waitCount + confirmedCount}</strong> : null}
          </button>
          <div className="order-summary__breakdown">
            <button
              type="button"
              className={`order-summary__row ob-sum ob-sum--wait ${status === 'wait_approval' ? 'is-active' : ''}`}
              onClick={() => showStatus('wait_approval')}
            >
              <span className="order-summary__dot ob-sum__dot--wait" aria-hidden="true" />
              <span className="order-summary__row-text">
                <span className="order-summary__label">
                  {autoApprove ? 'Duyệt' : 'Chờ duyệt'}
                  {autoApprove ? (
                    <StatusBadge tone="info" title="Đang bật tự động duyệt đơn đặt máy">
                      AUTO
                    </StatusBadge>
                  ) : null}
                </span>
                <small className="order-summary__hint">{formatMoney(waitAmount)}</small>
              </span>
              {waitCount > 0 ? <strong>{waitCount}</strong> : null}
            </button>
            <button
              type="button"
              className={`order-summary__row ob-sum ob-sum--confirmed ${status === 'confirmed' ? 'is-active' : ''}`}
              onClick={() => showStatus('confirmed')}
              title="Đơn đã duyệt, đang chờ khách đến nhận máy"
            >
              <span className="order-summary__dot ob-sum__dot--confirmed" aria-hidden="true" />
              <span className="order-summary__row-text">
                <span className="order-summary__label">Đã duyệt</span>
                <small className="order-summary__hint">
                  {formatMoney(confirmedAmount)}
                  <span className="order-summary__hint--muted"> · chờ khách đến</span>
                </small>
              </span>
              {confirmedCount > 0 ? <strong>{confirmedCount}</strong> : null}
            </button>
            {/* Đã huỷ / Từ chối nằm ở thẻ Doanh thu phía trên (đơn không thành). */}
            {STAT_STATUSES.map((stat, index) =>
              stat.key === 'cancelled' || stat.key === 'rejected' ? null : (
                <button
                  key={stat.key}
                  type="button"
                  className={`order-summary__row ob-sum ob-sum--${stat.key} ${status === stat.key ? 'is-active' : ''}`}
                  onClick={() => showStatus(stat.key)}
                  title={stat.allDates ? `${STATUS_LABEL[stat.key]} (mọi ngày)` : `${STATUS_LABEL[stat.key]} — đơn hôm nay`}
                >
                  <span className={`order-summary__dot ob-sum__dot--${stat.key}`} aria-hidden="true" />
                  <span className="order-summary__row-text">
                    <span className="order-summary__label">{stat.label}</span>
                    <small className="order-summary__hint">{stat.allDates ? 'hiện tại' : 'hôm nay'}</small>
                  </span>
                  {(statQueries[index]?.data?.total ?? 0) > 0 ? <strong>{statQueries[index]?.data?.total}</strong> : null}
                </button>
              ),
            )}
          </div>
        </div>
      </div>

      <section className="ob-filters ob-section--jump" ref={jumpTargetRef}>
        <DateRangePicker
          className="ob-filter"
          fromDate={fromDate}
          toDate={toDate}
          onFromDateChange={setFromDate}
          onToDateChange={setToDate}
          label="Lọc theo khoảng ngày"
        />
        <div className="ds-input-group ob-filter">
          <span className="ds-input-group-separator">Trạng thái</span>
          <Select value={status} aria-label="Lọc theo trạng thái" onChange={(e) => setStatus(e.target.value)}>
            {STATUS_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="ds-input-group ob-filter">
          <span className="ds-input-group-separator">Kênh</span>
          <Select value={channel} aria-label="Lọc theo kênh" onChange={(e) => setChannel(e.target.value)}>
            {CHANNEL_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="ob-filters__search">
          <div className={`ds-input-group ds-input-group--search${highlightBookId !== null ? ` ob-jump-glow ob-jump-glow--${jumpTick % 2}` : ''}`}>
            <Select
              value={searchField}
              aria-label="Tìm theo"
              onChange={(event) => setSearchField(event.target.value as SearchField)}
            >
              <option value="member">Hội viên</option>
              <option value="code">Mã đơn</option>
              <option value="pc">Máy</option>
            </Select>
            <div className="ds-search-input">
              <MagnifyingGlass className="ds-search-input__icon" size={18} weight="bold" aria-hidden="true" />
              <input
                ref={searchInputRef}
                className="ds-input"
                type="search"
                list={searchField === 'code' ? undefined : PC_LIST_ID}
                placeholder={SEARCH_PLACEHOLDER[searchField]}
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
              />
              {searchField === 'code' ? null : (
                <SearchListButton
                  inputRef={searchInputRef}
                  label={searchField === 'member' ? 'Chọn hội viên' : 'Chọn tên máy'}
                />
              )}
              {searchText ? (
                <button
                  type="button"
                  className={`ds-search-input__clear${
                    jumpCode !== null && searchField === 'code' && searchText === jumpCode ? ' ob-search-clear--jump' : ''
                  }`}
                  aria-label="Xóa từ khóa tìm kiếm"
                  title="Xóa từ khóa"
                  onClick={clearSearch}
                >
                  <XCircle size={17} weight="fill" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
          <datalist id={PC_LIST_ID}>
            {(searchField === 'member' ? memberOptions : searchField === 'pc' ? pcOptions : []).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
      </section>

      <section className="ob-section" ref={listSectionRef}>
        <header className="ob-queue__header">
          <strong>Danh sách đơn</strong>
          <StatusBadge tone="neutral">{total} đơn</StatusBadge>
        </header>

        {listQuery.isLoading ? (
          <StateView title="Đang tải danh sách đơn…" />
        ) : listQuery.isError ? (
          <StateView
            title="Không tải được danh sách đơn"
            description={describeBookingError(listQuery.error)}
            action={
              <Button type="button" onClick={() => void listQuery.refetch()}>
                Thử lại
              </Button>
            }
          />
        ) : listItems.length === 0 ? (
          <p className="order-empty-compact">Không có đơn phù hợp bộ lọc.</p>
        ) : (
          <div className="order-list">{listItems.map(renderBookingCard)}</div>
        )}

        <ListPagination
          page={page}
          totalPages={totalPages}
          canNext={page + 1 < totalPages}
          onPrevious={() => setPage((p) => Math.max(0, p - 1))}
          onNext={() => setPage((p) => p + 1)}
        />
      </section>

      <section className="ob-calendar ob-section--jump" ref={calendarRef}>
        <header>
          <strong>Lịch hẹn</strong>
          {scheduleView === 'list' ? (
            <span>Khung giờ đã đặt trong cửa sổ {boardQuery.data ? formatTimeRange(boardQuery.data.horizon.from, boardQuery.data.horizon.to) : '—'}</span>
          ) : null}
          <span className="ob-calendar__view">
            <Segmented
              value={scheduleView}
              options={[
                { value: 'timeline', label: 'Theo thời gian' },
                { value: 'map', label: 'Theo máy' },
                { value: 'list', label: 'Danh sách' },
              ]}
              onChange={setScheduleView}
              ariaLabel="Cách xem lịch hẹn"
            />
          </span>
        </header>
        {scheduleView === 'map' ? (
          <MachineScheduleMap
            board={boardQuery.data}
            boardLoading={boardQuery.isLoading}
            refetchMs={connected ? 30_000 : 10_000}
            statusFilter={scheduleStatus}
            onStatusFilterChange={setScheduleStatus}
            canApprove={canApprove}
            onApprove={(booking) => setAction({ type: 'approve', booking })}
            onReject={(booking) => setAction({ type: 'reject', booking })}
            onDetail={jumpToBooking}
          />
        ) : scheduleView === 'timeline' ? (
          <MachineScheduleTimeline
            board={boardQuery.data}
            boardLoading={boardQuery.isLoading}
            refetchMs={connected ? 30_000 : 10_000}
            statusFilter={scheduleStatus}
            onStatusFilterChange={setScheduleStatus}
            canApprove={canApprove}
            onApprove={(booking) => setAction({ type: 'approve', booking })}
            onReject={(booking) => setAction({ type: 'reject', booking })}
            onDetail={jumpToBooking}
          />
        ) : boardQuery.isLoading ? (
          <StateView title="Đang tải lịch máy…" />
        ) : (
          <div className="ob-table-wrap">
            <table className="ob-table">
              <thead>
                <tr>
                  <th>Máy</th>
                  <th>Trạng thái hiện tại</th>
                  <th>Khung đã đặt</th>
                </tr>
              </thead>
              <tbody>
                {(boardQuery.data?.machines ?? []).map((m) => (
                  <tr key={m.pc}>
                    <td>
                      {m.pc}
                      <div className="ob-table__sub">{m.machineGroup}</div>
                    </td>
                    <td>
                      <StatusBadge tone={PC_STATE_TONE[m.pcState]}>{PC_STATE_LABEL[m.pcState]}</StatusBadge>
                    </td>
                    <td>
                      {m.bookedSlots.length === 0 ? (
                        <span className="ob-table__sub">Trống</span>
                      ) : (
                        <div className="ob-calendar__slots">
                          {m.bookedSlots.map((slot, index) => (
                            <span key={index} className={`ob-calendar__slot ob-calendar__slot--${slot.source}`}>
                              {formatTimeRange(slot.from, slot.to)} · {SLOT_SOURCE_LABEL[slot.source]}
                              {slot.source === 'counter' && slotStaffByKey.has(slotKey(m.pc, slot.from, slot.to))
                                ? ` → ${slotStaffByKey.get(slotKey(m.pc, slot.from, slot.to))}`
                                : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {calendarBelow ? (
        <button
          type="button"
          className="ob-fab"
          title="Cuộn xuống Lịch hẹn"
          onClick={() => calendarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <ArrowLineDown size={24} weight="bold" aria-hidden="true" />
          Lịch hẹn
        </button>
      ) : listAbove ? (
        <button
          type="button"
          className="ob-fab"
          title="Cuộn lên Danh sách đơn"
          onClick={() => jumpTargetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <ArrowLineUp size={24} weight="bold" aria-hidden="true" />
          Danh sách
        </button>
      ) : null}

      <MoveMachineDialog
        open={moveTarget !== null}
        booking={moveTarget}
        onClose={() => setMoveTarget(null)}
        onMoved={() => {
          pushToast('Đã đổi máy cho đơn — số tiền của đơn giữ nguyên.', 'success')
          invalidateAll()
        }}
      />

      <StaffBookingDialog
        open={staffDialogOpen}
        board={boardQuery.data}
        onClose={() => setStaffDialogOpen(false)}
        onCreated={() => {
          pushToast('Đã tạo đơn đặt máy.', 'success')
          invalidateAll()
        }}
      />

      <ConfirmAction
        open={Boolean(action)}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={confirmLabel}
        danger={action?.type !== 'approve'}
        pending={isBusy}
        confirmDisabled={needsReason && reason.trim().length === 0}
        onCancel={closeAction}
        onConfirm={() => {
          if (!action) return
          if (action.type === 'approve') approveMutation.mutate(action.booking)
          else if (action.type === 'reject') rejectMutation.mutate({ booking: action.booking, reason: reason.trim() })
          else
            cancelMutation.mutate({
              booking: action.booking,
              reason: reason.trim(),
              credit: action.type === 'cancelCredit',
            })
        }}
      >
        {needsReason ? (
          <label className="ds-field">
            <span className="ds-field__label">Lý do (bắt buộc)</span>
            <textarea
              className="ds-textarea"
              rows={3}
              maxLength={255}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              autoFocus
            />
          </label>
        ) : null}
        {actionError ? <InlineAlert tone="danger">{actionError}</InlineAlert> : null}
      </ConfirmAction>
    </section>
  )
}
