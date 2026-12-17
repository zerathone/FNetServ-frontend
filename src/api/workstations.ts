import { apiGet, apiPost, apiPut } from './client'

export type Workstation = {
  hostName: string
  ip: string
  status: number | string
  userId: number
  userGroupType: number
  machineGroupId: number
  flagMask: number
  version: string
  userName?: string
  comboName?: string
  startTime?: string
  usedTime?: string
  remainTime?: string
  totalAmount?: number
  machineGroupName?: string
  userGroupName?: string
  note?: string
}

export function getWorkstations() {
  return apiGet<Workstation[]>('/workstations')
}

// ---- task 2.23: snapshot runtime (GET /workstations/runtime) ----
// Mirror dung shape backend (WorkstationHandlers.cpp, WorkstationsRuntimeRequestHandler):
// thoi gian = GIAY (integer), tien = integer, field khong ap dung = null (KHONG phai 0).
// Field nao server LUON tra thi de required; chi `| null` cho field server co the tra null.
export type WorkstationRuntimeSession = {
  sessionId: number
  loginType: number
  prepaid: boolean
  /** "YYYY-MM-DD HH:MM:SS" theo gio server, hoac null khi khong xac dinh duoc */
  startedAt: string | null
  usedSeconds: number | null
  remainingSeconds: number | null
  /** ANONYM tra sau: tien tam tinh; MEMBER: max(moneyUsed, moneyUsedMin). ANONYM tra truoc = null */
  totalAmount: number | null
  /** chi MEMBER moi co so du; ANONYM = null */
  remainingMoney: number | null
  comboName: string | null
  /** AnonymousTb.Id da gan CCCD cho phien nay -- null khi khong phai ANONYM hoac chua gan */
  anonymId: number | null
}

// Ban quyen Windows may tram. `null` ca nhanh = CHUA CO du lieu (client cu, co `hwm`
// tat, hoac Server.exe vua restart) -> UI de TRONG. KHAC HAN status 0 = may that su
// chua activate.
export type WorkstationWinLicense = {
  /** LicenseStatus cua WMI: 1=Licensed, 0=Unlicensed, 2/3/4/6=Grace, 5=Notification */
  status: number
  /** PartialProductKey - 5 ky tu cuoi, dung cai `slmgr /dlv` hien */
  pkey: string | null
  /** Retail / OEM:DM / Volume:GVLK ... */
  channel: string | null
  /** SO PHUT con lai, KHONG phai moc het han. Retail perpetual da activate = null */
  graceMinutes: number | null
}

export type WorkstationRuntime = {
  hostName: string
  ip: string
  status: number
  flagMask: number
  version: string
  /** server co ban client moi hon ban dang chay tren may nay (tinh 1 lan luc client connect) */
  verNew: boolean
  /**
   * Client dưới `minclientver` bắt buộc (đang trong hạn cảnh báo HOẶC đã bị chặn đăng nhập) — icon tím của MFC.
   * KHÁC `verNew` (= được phép đẩy gói nâng cấp, không bắt buộc — KNOWLEDGE §54). Optional: server cũ chưa trả ⇒ coi như false.
   */
  minVerExpired?: boolean
  machineGroupId: number
  machineGroupName: string | null
  /** INVALID_ID -> 0 (giu convention /workstations) */
  userId: number
  userName: string | null
  userGroupType: number
  note: string | null
  /** usertb.Status == 0 -> may bi khoa dang nhap ("Giu may") */
  lockLogin: boolean
  /** null khi may khong co phien (AVAILABLE/DISCONNECT) */
  session: WorkstationRuntimeSession | null
  /** null khi chua co du lieu ban quyen Windows */
  winLicense: WorkstationWinLicense | null
  updatedAtMs: number
}

export type WorkstationsRuntimeSnapshot = {
  /** moc neo de client noi suy dong ho tung giay (khong tang so request) */
  serverTimeMs: number
  items: WorkstationRuntime[]
}

export function getWorkstationsRuntime() {
  return apiGet<WorkstationsRuntimeSnapshot>('/workstations/runtime')
}

// ---- GET /workstations/hardware?hostName= -- du lieu phan cung hwm.exe da day len ----
// Server chuan hoa tu JSON tho cua hwm.exe (WorkstationHandlers.cpp, WorkstationsHardwareRequestHandler).
// Moi truong co the null (may khong co cam bien do). `hardware = null` ca nhanh = CHUA CO du lieu
// (cho hwm tat / client cu / Server vua restart) -> UI hien "chua co du lieu", KHONG phai loi.
// Don vi: loadPct %, tempC do C, powerW W, usedGB/availableGB GB, memoryMB MB.
export type WorkstationHardware = {
  /** epoch giay luc Server nhan du lieu lan gan nhat */
  updatedAtSec: number | null
  cpu: {
    name: string | null
    cores: number | null
    threads: number | null
    loadPct: number | null
    tempC: number | null
    powerW: number | null
  }
  gpu: {
    name: string | null
    loadPct: number | null
    tempC: number | null
    memoryMB: number | null
    powerW: number | null
    /** % dieu khien quat GPU. Server cu khong co truong nay -> undefined. */
    fanPct?: number | null
    /** toc do quat GPU (vong/phut) -- chi co tu hwm.exe 2026-10-14 */
    fanRpm?: number | null
  }
  ram: {
    name: string | null
    usedGB: number | null
    availableGB: number | null
    loadPct: number | null
  }
  motherboard: string | null
  /** uploadGB/downloadGB = tong luu luong tich luy tu luc may bat (GB) */
  network: {
    name: string | null
    loadPct: number | null
    uploadGB: number | null
    downloadGB: number | null
  }
  storage: { name: string | null; loadPct: number | null; tempC: number | null }
  /** Phan hwm.exe lay HONG o lan gui gan nhat (phan con lai van co so lieu). Rong = binh thuong.
      Server cu / hwm cu khong co truong nay -> undefined, coi nhu rong. */
  errors?: WorkstationHardwareError[]
  /** Ung dung dang dung tren may (hwm.exe gui kem, task hwm-app-activity). `null` = may khong gui nhanh `apps`
      (hwm cu / hwm tat / client cu). Server cu khong co khoa nay -> undefined. Ban rut gon o `/hardware/all`,
      day du (them list/backgroundCount/history/diagError) o `/hardware?hostName=`. Khach dieu khien duoc
      `exe`/`title` -> chi render bang text, KHONG chen HTML tho. */
  apps?: WorkstationAppActivity | null
}

/** Hop dong: handoff/HANDOFF_hwm-app-activity.md muc 4.2. */
export type WorkstationAppActivity = {
  /** so giay may khong thao tac chuot/ban phim (luc hwm.exe quet) */
  idleSec: number
  /** cua so dang o truoc; `null` = man hinh cho / cua so FNetClient. Co the la object rong (exe = ''). */
  foreground: WorkstationAppWindow | null
  /** tong so app (nhom theo exe) dang co cua so */
  appCount: number
  // ---- Chi co o `/workstations/hardware?hostName=` (ban day du) ----
  list?: WorkstationAppListItem[]
  backgroundCount?: number | null
  history?: WorkstationAppHistory | null
  diagError?: string
  /** Thu pham ngon tai nguyen khi may qua tai (> 80%) -- task hwm-hot-procs. Vang = may khong qua tai / hwm cu /
      Server cu. Ban rut gon o `/hardware/all` (moi metric chi `top[0]`), day du o `/hardware?hostName=`.
      `exe` do may tram dieu khien -> chi render bang text. */
  hot?: WorkstationHotProcesses
}

export type WorkstationHotMetricId = 'cpu' | 'gpu' | 'ram'

/** 1 thu pham. `value` = % (cpu/gpu) hoac MB (ram). `hasWindow` vang = client khong biet -> KHONG gan nhan "chay nen". */
export type WorkstationHotProcess = {
  exe: string
  value: number
  processCount: number
  hasWindow?: boolean
}

/** `top` rong = khong co ung dung nao noi troi (xem `diffuse`). `windowTotalPct` = tai do trong chinh cua so quet
    (vang neu client cu khong gui). */
export type WorkstationHotMetric = {
  /** tai tong luc hwm kich hoat; VANG khi client khong gui / sai kieu (khong hien "0%" gia) */
  totalPct?: number
  windowTotalPct?: number
  diffuse: boolean
  top: WorkstationHotProcess[]
}

/** Hop dong: handoff/HANDOFF_hwm-hot-procs.md muc 4 + ARCHITECT/DESIGN_HWM_HOT_PROCESSES.md muc 6-7.
    `trig` co the chua metric KHONG co khoa tuong ung (snapshot hong) -> khong duoc gia dinh `hot[trig[i]]` ton tai. */
export type WorkstationHotProcesses = {
  trig: WorkstationHotMetricId[]
  windowMs?: number
  /** 'ok' | 'na' | 'skip:active' | 'timeout' | 'err' | 'err:<ma>' */
  gpuStatus?: string
  /** loi buoc quet tien trinh phia may tram (rong = khong loi) */
  diagError?: string
  cpu?: WorkstationHotMetric
  gpu?: WorkstationHotMetric
  ram?: WorkstationHotMetric
}

export type WorkstationAppWindow = { exe: string; title: string; fullscreen: boolean }

export type WorkstationAppListItem = {
  exe: string
  title: string
  processCount: number
  windowCount: number
  minimized: boolean
}

export type WorkstationAppHistory = {
  /** do dai cua so lich su (giay), thuong 300. 0 = chua co du lieu */
  windowSec: number
  idleSec: number
  top: Array<{ exe: string; title: string; seconds: number; fullscreenSeconds: number }>
}

/** part: 'hardware' (cam bien LibreHardwareMonitor) | 'winlicense' (WMI ban quyen Windows) | part khac
    neu hwm.exe moi hon them vao. message: ly do ky thuat ASCII ("timeout 90s", "crash 0xC0000005",
    "connect 0x80041003"...). */
export type WorkstationHardwareError = {
  part: string
  message: string
}

export type WorkstationHardwareResponse = {
  hostName: string
  hardware: WorkstationHardware | null
}

// ---- GET /workstations/hardware/all -- phan cung cua TAT CA may co du lieu (trang Theo doi hoat dong) ----
// Cung shape `hardware` voi endpoint 1 may. May chua co du lieu thi KHONG nam trong `items`.
export type WorkstationHardwareAllResponse = {
  items: Array<{ hostName: string; hardware: WorkstationHardware }>
}

export function getWorkstationsHardwareAll() {
  return apiGet<WorkstationHardwareAllResponse>('/workstations/hardware/all')
}

export function getWorkstationHardware(hostName: string) {
  return apiGet<WorkstationHardwareResponse>(
    `/workstations/hardware?hostName=${encodeURIComponent(hostName)}`,
  )
}

// ---- GET /workstations/orders?hostName= -- mon khach goi trong PHIEN CHOI hien tai cua may ----
// "Phien" = phien su dung may cua khach, KHONG phai ca lam viec cua thu ngan. Server tu loc theo
// userId + gio bat dau phien (servicedetailtb khong co cot gan dong voi phien) va tra 3 nhom
// trang thai: waiting (Accept=0, gom don khach da tra QR) / accepted (da duyet, con no) / paid.
export type WorkstationOrderStatus = 'waiting' | 'accepted' | 'paid'

export type WorkstationOrderItem = {
  serviceDetailId: number
  status: WorkstationOrderStatus
  serviceName: string
  quantity: number
  unit: string
  amount: number
  /** luc KHACH GOI MON: "YYYY-MM-DD" + "HH:MM:SS" gio server */
  serviceDate: string
  serviceTime: string
  voucherId: number
  /** null = DB cua khach chua co schema topping (khong gom duoc), khac 0 = mon chinh */
  parentId: number | null
  topping: number | null
}

/**
 * Combo khách MUA trong phiên (chủ combo = user đang ngồi máy). waiting = mua tiền mặt, chờ thu ngân
 * duyệt; paid = đã chốt (trừ ví / QR / tiền mặt đã duyệt).
 */
export type WorkstationComboItem = {
  comboCardId: number
  comboName: string
  price: number
  status: 'waiting' | 'paid'
  /** "YYYY-MM-DD HH:MM:SS" */
  createdAt: string
}

export type WorkstationOrdersResponse = {
  hostName: string
  userId: number
  /** false = may khong co phien khach (items rong) */
  hasSession: boolean
  /** "YYYY-MM-DD HH:MM:SS" */
  sessionStartedAt: string | null
  /** false = Server khong xac dinh duoc gio bat dau phien, dang lay tu 00:00 hom nay */
  sessionStartKnown: boolean
  items: WorkstationOrderItem[]
  combos: WorkstationComboItem[]
  summary: {
    /** tong SO LUONG mon chinh da goi trong phien (topping khong tinh) */
    orderedCount: number
    /** so luong mon chinh con cho duyet (waiting) */
    waitingCount: number
    /** so combo da mua trong phien (ca cho duyet lan da chot) */
    comboCount: number
    /** so combo mua tien mat dang cho duyet */
    comboWaitingCount: number
  }
}

export function getWorkstationOrders(hostName: string) {
  return apiGet<WorkstationOrdersResponse>(
    `/workstations/orders?hostName=${encodeURIComponent(hostName)}`,
  )
}

export function getOnlineWorkstations() {
  return apiGet<Workstation[]>('/workstations/online')
}

// ---- L4B Workstation Controls ----

export interface WsControlResult {
  hostName: string
  ok: boolean
  reason: string
  lockScreenSent?: boolean
}

export function updateWorkstationNote(data: { hostNames: string[], note?: string, lockLogin?: boolean, showLockScreen?: boolean }) {
  return apiPost<{results: WsControlResult[], fn1: boolean}, typeof data>('/workstations/note', data)
}

export function changeWorkstationGroup(data: { hostName: string, machineGroupId: number }) {
  return apiPost<void, typeof data>('/workstations/change-group', data)
}

export function bulkChangeWorkstationGroup(data: { hostNames: string[], machineGroupId: number }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/bulk-change-group', data)
}

export function logoutWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/logout', data)
}

export function restartWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/restart', data)
}

export function shutdownWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/shutdown', data)
}

export function hibernateWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/hibernate', data)
}

export function closeAppWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/close-app', data)
}

// ---- 2.44-B5: chat -- gui tin nhan tu quay xuong may tram (§11.1-IMPL) ----
export function sendWorkstationMessage(data: { hostNames: string[], message: string }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/message', data)
}

export function adminLoginWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/admin-login', data)
}

export function updateWorkstationsVersion(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/update', data)
}

export function getShutdownAll() {
  return apiGet<{mode: 'off'|'once'|'daily', at: number}>('/workstations/shutdown-all')
}

export function updateShutdownAll(data: {mode: 'off'|'once'|'daily', at?: number}) {
  return apiPut<{mode: 'off'|'once'|'daily', at: number, secondsUntil?: number}, typeof data>('/workstations/shutdown-all', data)
}

export function shutdownAllNow() {
  return apiPost<void, Record<string, never>>('/workstations/shutdown-all/now', {})
}

export function wakeupWorkstations(data: { hostNames: string[] }) {
  return apiPost<{results: WsControlResult[]}, typeof data>('/workstations/wakeup', data)
}

// ---- may tram dang ky trong DB (khong phu thuoc RAM g_Listener) ----

export type RegisteredWorkstation = { hostName: string, machineGroupId: number }

export function getRegisteredWorkstations() {
  return apiGet<{items: RegisteredWorkstation[]}>('/workstations/registered')
}

export function deactivateWorkstations(data: { hostNames: string[] }) {
  return apiPost<{affectedRows: number, skipped: {hostName: string, reason: string}[]}, typeof data>(
    '/workstations/deactivate', data)
}

export function getSystemFunctions() {
  return apiGet<{items: {resourceId: number, status: 0|1, name: string}[]}>('/workstations/system-functions')
}

export function updateSystemFunctions(data: {items: {resourceId: number, status: 0|1}[]}) {
  return apiPut<{
    updated: number
    items: Array<{resourceId: number, status: 0|1, ok: boolean, reason: string}>
  }, typeof data>('/workstations/system-functions', data)
}

// ---- L5 Money-core Workstation ----

export function payoutWorkstation(payload: { machine: string, realAmount?: number, note?: string, idem: string }) {
  return apiPost<any, typeof payload>('/workstation/payout', payload)
}

// "Đăng nhập lại" (IDR_RELOGIN) cho máy vãng lai AVAILABLE còn phiên cũ chưa tính tiền (client
// restart bất ngờ). Server tự đọc giờ và gửi lại VSM_LOGIN_OK; hội viên đi lane /user/credit.
export function reloginWorkstation(payload: { hostName: string, idem: string }) {
  return apiPost<any, typeof payload>('/workstation/relogin', payload)
}

export function payoutPrepaidWorkstation(payload: { userId: number, note?: string, idem: string }) {
  return apiPost<any, typeof payload>('/workstation/payout/prepaid', payload)
}

export function payDebitWorkstation(payload: { userId: number, machine: string, note?: string, idem: string }) {
  return apiPost<any, typeof payload>('/workstation/paydebit', payload)
}

export function changeWorkstationPc(payload: { oldMachine: string, newMachine: string, mode: 'change' | 'swap', idem: string }) {
  return apiPost<any, typeof payload>('/workstations/change-pc', payload)
}

export function changeSessionToPrepaid(payload: { machine: string, chargeTime?: number, chargeMoney?: number, idem: string }) {
  return apiPost<any, typeof payload>('/session/change-to-prepaid', payload)
}

// ---- 2.21b EP-A/EP-B: dang nhap khach vang lai tren may AVAILABLE ----

export function loginWorkstationPayLater(payload: { hostName: string, priceId: number, priceAppRentId?: number, idem: string }) {
  return apiPost<any, typeof payload>('/workstation/login/pay-later', payload)
}

export function loginWorkstationPrepaid(payload: {
  hostName: string
  priceId: number
  priceAppRentId?: number
  chargeTime?: number
  chargeMoney?: number
  idem: string
}) {
  return apiPost<any, typeof payload>('/workstation/login/prepaid', payload)
}

// ---- L5B Payment-wait ----

export type PaymentWaitPayoutResult = {
  paymentWaitId: number
  ok: boolean
  message?: string
  duplicated?: boolean
  machineId?: number
  machineName?: string
  voucherId?: number
  realAmount?: number
  computedRealAmount?: number
  autoAmount?: number
  realTimeFee?: number
  totalTimeFee?: number
  totalTimeUsed?: number
  serviceFee?: number
  timeFeeDebit?: number
  serviceFeeDebit?: number
  edited?: boolean
  overridden?: boolean
}

export type PaymentWaitPayoutResponse = {
  okCount: number
  failCount: number
  duplicatedCount: number
  transferUserId: number
  totalCollected: number
  results: PaymentWaitPayoutResult[]
}

export function payoutPaymentWait(payload: {
  paymentWaitIds: number[]
  transferUserId?: number
  realAmount?: number
  idem: string
}) {
  return apiPost<PaymentWaitPayoutResponse, typeof payload>(
    '/workstation/payment-wait/payout',
    payload,
  )
}

export function continuePaymentWait(payload: {
  paymentWaitId: number
  newHostName: string
  idem: string
}) {
  return apiPost<Record<string, unknown>, typeof payload>(
    '/workstation/payment-wait/continue',
    payload,
  )
}

export function suspendWorkstation(payload: {
  hostName: string
  note?: string
  idem: string
}) {
  return apiPost<Record<string, unknown>, typeof payload>(
    '/workstation/payment-wait/suspend',
    payload,
  )
}
