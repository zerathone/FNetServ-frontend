// Dữ liệu GIẢ cho trang Theo dõi hoạt động (/health_monitor) — sửa thoải mái ở đây rồi xem kết quả trên UI.
//
// Bật mock (chỉ chạy `npm run dev`, không bao giờ vào bản build):
//   thêm vào `fnet-web/.env.development.local` (file *.local không commit) một dòng
//     VITE_HEALTH_MONITOR_MOCK=1
//   rồi khởi động lại `npm run dev`. Bỏ dòng đó (hoặc đặt 0) để quay về server thật.
//
// Giá trị của VITE_HEALTH_MONITOR_MOCK:
//   1         dữ liệu mẫu bên dưới, MỖI LẦN TẢI số nhảy nhẹ (nhiệt độ/tải ± vài đơn vị) — để thấy ô sáng màu + mũi tên
//             ▲/▼ khi giá trị đổi (trang tự tải lại mỗi 30 giây, hoặc bấm cụm "Làm mới")
//   static    như 1 nhưng số đứng yên — để chụp ảnh / so sánh
//   ok        mọi máy bình thường, không có cảnh báo — thanh thống kê và badge ở menu biến mất
//   hot       gần như máy nào cũng nóng / quạt quay mạnh — xem trang khi cảnh báo dày đặc
//   nodata    có danh sách máy nhưng CHƯA máy nào gửi phần cứng (hwm tắt / Server vừa khởi động) — toàn dấu "—"
//   empty     chưa có máy trạm nào
//   error     cả danh sách máy lẫn phần cứng trả lỗi — xem trạng thái lỗi + nút Thử lại
//   hwerror   chỉ API phần cứng lỗi (danh sách máy vẫn có) — trang không báo lỗi, ô phần cứng hiện "—"
//   slow      như 1 nhưng mỗi request trễ 3 giây
//   many      400 máy (PC-001…PC-400, 3 nhóm máy) trộn ONLINE / AVAILABLE / DISCONNECT + vài máy nóng / lỗi cảm biến /
//             chưa gửi phần cứng — để ĐO render (task web-render-diet: trang Máy trạm, Theo dõi hoạt động). Giống server thật:
//             mỗi lần gọi /workstations/runtime, MỌI máy có `updatedAtMs` mới và máy ONLINE đổi `usedSeconds` (nên mọi object
//             máy đều là tham chiếu mới sau mỗi poll). Cần bật kèm VITE_WORKSTATIONS_MOCK=1 để /machinegroup có nhóm máy.
//
// Danh sách máy = 6 máy mẫu của trang Đơn dịch vụ (ordersMock.ts) + 10 máy thêm ở đây + 20 máy game/foreground (PC-101…PC-120, xem topAppsProfiles), nên bật cùng
// VITE_WORKSTATIONS_MOCK / VITE_ORDERS_MOCK không làm vỡ kịch bản bên đó. Khi bật biến này, trang Máy trạm
// cũng thấy 16 máy này (chung đường dẫn /workstations/runtime) và ngăn kéo chi tiết máy lấy phần cứng từ đây.
//
// Kịch bản có chủ ý (mode 1 / static), đối chiếu ngưỡng ở features/workstations/MachineTechExtras.tsx:
//   PC-07   GPU 76°C                      → warning "Nóng"
//   PC-09   GPU 84°C + quạt 85%           → danger "Quá nhiệt" + "Quạt rất mạnh"
//   PC-12   CPU 85°C, tải CPU 95%         → danger CPU
//   PC-01   CPU 73°C                      → warning CPU
//   VIP-01  quạt GPU 75%, GPU tải 88%     → warning quạt + tải cao
//   PC-04   hwm.exe hỏng phần 'hardware'  → danger "Lỗi cảm biến" (mất sạch số liệu)
//   PC-10   hwm.exe hỏng phần 'winlicense'→ warning "Thiếu dữ liệu" (cảm biến vẫn có)
//   PC-08   gửi dữ liệu cách đây 25 phút  → chấm vàng "quá 10 phút", server cũ không có quạt
//   PC-05   máy đã tắt (DISCONNECT)       → chấm xám, nhãn "Đã tắt"
//   PC-06   chưa từng gửi phần cứng       → cả hàng "—"
//
// Cột "Đang sử dụng" (task hwm-app-activity — `hardware.apps`; ở /hardware/all là bản rút gọn, ở /hardware?hostName=
// là bản đầy đủ có list + history; bấm nút ▾ trong ô để gọi bản đầy đủ). Máy không ghi dưới đây = KHÔNG có khoá `apps`
// (giống Server cũ) → ô "—", không nút ▾:
//   (Hiển thị: dòng chính = TIÊU ĐỀ cửa sổ, dòng phụ = tên exe thô; "gợi ý theo tên tệp" chỉ ở tooltip, nét gạch chấm.)
//   PC-03   game (exe valorant-win64-shipping.exe, tiêu đề "VALORANT", có gợi ý) toàn màn hình + lịch sử 5 phút + vài app khác (Riot Client, Discord thu nhỏ, Chrome thu nhỏ)
//   PC-02   Chrome 5 cửa sổ, tiêu đề dài (thử cắt "…"), Zalo/Steam (tiêu đề rỗng)/Notepad/exe lạ; không thao tác 2 phút; có lịch sử
//   VIP-04  tiêu đề cửa sổ RỖNG (dòng chính = tên exe thô "zalo.exe"), `history` = null (chưa có sampler) → ẩn phần "Dùng nhiều nhất"
//   PC-07   exe KHÔNG có trong bảng gợi ý (congcu-noibo.exe) + có tiêu đề → dòng chính = tiêu đề, dòng phụ = exe thô, không gợi ý
//   PC-11   `foreground` = null (màn hình chờ), còn 1 app thu nhỏ → ô "—" nhưng vẫn có nút ▾
//   PC-12   `foreground` = {exe:'', ...} + `history` windowSec 0 (hwm gửi thiếu trường) → như null
//   VIP-01  `"apps": null` (hwm cũ / Server mới + client cũ) → ô "—", không nút ▾
//   PC-08   có `apps` nhưng dữ liệu đã 25 phút → quá hạn (> 7 phút) → ô "—" + tooltip "Dữ liệu cũ…"
//   PC-05   máy đã tắt → ô "—" (kể cả khi có apps)
//
// "Đang ngốn tài nguyên" (task hwm-hot-procs — `hardware.apps.hot`; ở /hardware/all mỗi metric CHỈ top[0] như Server thật,
// ở /hardware?hostName= đủ tối đa 3). Tooltip ô tải (warning/danger) thêm "Đang ngốn: …"; khối đầy đủ ở dòng phụ ▾:
//   PC-12   CPU 1 thủ phạm chạy nền (win=false, có wtot) + RAM 2 thủ phạm có cửa sổ
//   PC-13   CPU diffuse + wtot THẤP ("Lúc quét: 31%") + GPU `skip:active` ("Máy đang có người dùng — không quét GPU")
//   PC-14   client cũ (KHÔNG có win/wtot → không nhãn "chạy nền") + exe chứa HTML (phải hiện nguyên văn) + GPU diffuse
//   PC-07   snapshot hỏng: trig ["gpu","cpu"] nhưng KHÔNG có khoá gpu/cpu, gpuStatus "timeout", diagError khác rỗng

import { ApiError } from './client'
import { station, workstations, type MockResult } from './ordersMock'
import type {
  WorkstationAppActivity,
  WorkstationHardware,
  WorkstationHotProcesses,
  WorkstationHardwareAllResponse,
  WorkstationHardwareResponse,
  WorkstationRuntime,
  WorkstationsRuntimeSnapshot,
} from './workstations'

const MIN_SEC = 60

type HardwareSpec = {
  cpuTemp?: number
  cpuLoad?: number
  gpuTemp?: number
  gpuLoad?: number
  /** undefined = server cũ không có trường quạt */
  gpuFan?: number
  ramUsed?: number
  netLoad?: number
  ssdLoad?: number
  ssdTemp?: number
  errors?: WorkstationHardware['errors']
  /** Dữ liệu cũ bao nhiêu phút (tính từ lúc request). */
  ageMin?: number
  /** Kịch bản `hardware.apps` (xem buildApps). undefined = KHÔNG có khoá `apps` (Server cũ). */
  apps?: AppsScenario
  /** Kịch bản `hardware.apps.hot` (xem buildHot). Chỉ có tác dụng khi `apps` là object (hot nằm TRONG apps). */
  hotProcs?: HotScenario
}

/** Cửa sổ foreground tuỳ ý (dùng cho 20 máy thêm PC-101…PC-120): 1 app duy nhất đang chạy, không lịch sử. */
type FgScenario = { exe: string; title: string; fullscreen: boolean }
type AppsScenario = 'game' | 'browser' | 'nohistory' | 'unknown' | 'nofg' | 'emptyfg' | 'null' | FgScenario
type HotScenario = 'cpu-bg-ram' | 'cpu-diffuse-gpu-skip' | 'legacy-gpu-diffuse' | 'broken'

/** `apps.hot` giả (đã ở dạng Server chuẩn hoá). `tot` = tải % lấy từ chính spec để khớp ô tải. full=false → mỗi metric chỉ top[0]. */
function buildHot(scenario: HotScenario, tot: { cpu: number; gpu: number; ram: number }, full: boolean): WorkstationHotProcesses {
  let hot: WorkstationHotProcesses
  switch (scenario) {
    case 'cpu-bg-ram':
      hot = {
        trig: ['cpu', 'ram'],
        windowMs: 2013,
        gpuStatus: 'na',
        diagError: '',
        cpu: { totalPct: tot.cpu, windowTotalPct: Math.max(0, tot.cpu - 5), diffuse: false, top: [{ exe: 'sihost64.exe', value: 71, processCount: 1, hasWindow: false }] },
        ram: {
          totalPct: tot.ram,
          windowTotalPct: tot.ram,
          diffuse: false,
          top: [
            { exe: 'chrome.exe', value: 9800, processCount: 28, hasWindow: true },
            { exe: 'discord.exe', value: 2400, processCount: 6, hasWindow: true },
          ],
        },
      }
      break
    case 'cpu-diffuse-gpu-skip':
      hot = {
        trig: ['cpu', 'gpu'],
        windowMs: 2051,
        gpuStatus: 'skip:active',
        diagError: '',
        cpu: { totalPct: tot.cpu, windowTotalPct: 31, diffuse: true, top: [] },
      }
      break
    case 'legacy-gpu-diffuse':
      // client cũ: không win, không wtot, không win_ms
      hot = {
        trig: ['cpu', 'gpu'],
        gpuStatus: 'ok',
        diagError: '',
        cpu: { totalPct: tot.cpu, diffuse: false, top: [{ exe: '<b>xmrig</b>.exe', value: 64, processCount: 2 }] },
        gpu: { totalPct: tot.gpu, diffuse: true, top: [] },
      }
      break
    case 'broken':
      hot = { trig: ['gpu', 'cpu'], gpuStatus: 'timeout', diagError: 'snap B: 0x5' }
      break
  }
  if (!full) {
    for (const id of ['cpu', 'gpu', 'ram'] as const) {
      const m = hot[id]
      if (m) hot[id] = { ...m, top: m.top.slice(0, 1) }
    }
  }
  return hot
}

/** `hardware.apps` giả. full=false = bản rút gọn của /hardware/all; full=true = bản đầy đủ của /hardware?hostName=. */
function buildApps(
  scenario: AppsScenario,
  full: boolean,
  hotSpec?: { scenario: HotScenario; tot: { cpu: number; gpu: number; ram: number } },
): WorkstationAppActivity | null {
  const apps = buildAppsBase(scenario, full)
  if (apps && hotSpec) apps.hot = buildHot(hotSpec.scenario, hotSpec.tot, full)
  return apps
}

function buildAppsBase(scenario: AppsScenario, full: boolean): WorkstationAppActivity | null {
  if (scenario === 'null') return null
  type Item = NonNullable<WorkstationAppActivity['list']>[number]
  if (typeof scenario === 'object') {
    const base = { idleSec: 3, foreground: { ...scenario }, appCount: 1 }
    if (!full) return base
    return {
      ...base,
      list: [{ exe: scenario.exe, title: scenario.title, processCount: 2, windowCount: 1, minimized: false }],
      backgroundCount: 60,
      history: {
        windowSec: 300,
        idleSec: 0,
        top: [{ exe: scenario.exe, title: scenario.title, seconds: 280, fullscreenSeconds: scenario.fullscreen ? 270 : 0 }],
      },
      diagError: '',
    }
  }
  const item = (exe: string, title: string, processCount: number, windowCount: number, minimized = false): Item => ({
    exe,
    title,
    processCount,
    windowCount,
    minimized,
  })
  let base: Pick<WorkstationAppActivity, 'idleSec' | 'foreground' | 'appCount'>
  let list: Item[]
  let history: WorkstationAppActivity['history']
  let backgroundCount = 68
  switch (scenario) {
    case 'game':
      base = { idleSec: 2, foreground: { exe: 'valorant-win64-shipping.exe', title: 'VALORANT', fullscreen: true }, appCount: 4 }
      list = [
        item('valorant-win64-shipping.exe', 'VALORANT', 4, 1),
        item('riotclientservices.exe', 'Riot Client', 3, 1),
        item('discord.exe', 'Discord', 6, 1, true),
        item('chrome.exe', 'YouTube - Google Chrome', 9, 2, true),
      ]
      history = {
        windowSec: 300,
        idleSec: 0,
        top: [
          { exe: 'valorant-win64-shipping.exe', title: 'VALORANT', seconds: 245, fullscreenSeconds: 240 },
          { exe: 'discord.exe', title: 'Discord', seconds: 38, fullscreenSeconds: 0 },
          { exe: 'chrome.exe', title: 'YouTube - Google Chrome', seconds: 17, fullscreenSeconds: 0 },
        ],
      }
      break
    case 'browser':
      base = {
        idleSec: 130,
        foreground: {
          exe: 'chrome.exe',
          title: 'Trang chủ / Facebook - Bài viết rất dài để thử cắt ngắn bằng dấu ba chấm khi cột Đang sử dụng không đủ rộng - Google Chrome',
          fullscreen: false,
        },
        appCount: 4,
      }
      list = [
        item('chrome.exe', 'Trang chủ / Facebook - Bài viết rất dài để thử cắt ngắn bằng dấu ba chấm - Google Chrome', 28, 5),
        item('zalo.exe', 'Zalo', 8, 1),
        item('steam.exe', '', 5, 1, true), // tieu de rong -> dong chinh la ten exe tho (co goi y o tooltip)
        item('notepad.exe', 'ghi_chu.txt - Notepad', 1, 1),
        item('congcu-noibo.exe', 'Công cụ nội bộ - Báo cáo ca', 2, 1), // exe khong co trong bang -> khong goi y
        item('helper-xyz.exe', '', 1, 1, true), // vua khong co tieu de vua khong co trong bang
      ]
      history = {
        windowSec: 300,
        idleSec: 75,
        top: [
          { exe: 'chrome.exe', title: 'Facebook - Google Chrome', seconds: 200, fullscreenSeconds: 0 },
          { exe: 'zalo.exe', title: 'Zalo', seconds: 25, fullscreenSeconds: 0 },
        ],
      }
      break
    case 'nohistory':
      // tieu de cua so RONG -> dong chinh = ten exe tho "zalo.exe" (co goi y o tooltip)
      base = { idleSec: 8, foreground: { exe: 'zalo.exe', title: '', fullscreen: false }, appCount: 2 }
      list = [item('zalo.exe', '', 8, 1), item('chrome.exe', 'Google - Google Chrome', 14, 1)]
      history = null
      break
    case 'unknown':
      // exe KHONG co trong bang goi y, co tieu de -> dong chinh = tieu de, dong phu = exe tho, khong goi y
      base = { idleSec: 3, foreground: { exe: 'congcu-noibo.exe', title: 'Phiếu thu #1024 - Công cụ nội bộ', fullscreen: false }, appCount: 1 }
      list = [item('congcu-noibo.exe', 'Phiếu thu #1024 - Công cụ nội bộ', 2, 1)]
      history = {
        windowSec: 300,
        idleSec: 0,
        top: [{ exe: 'congcu-noibo.exe', title: 'Phiếu thu #1024 - Công cụ nội bộ', seconds: 290, fullscreenSeconds: 0 }],
      }
      break
    case 'nofg':
      base = { idleSec: 15, foreground: null, appCount: 1 }
      list = [item('steam.exe', 'Steam', 5, 1, true)]
      history = null
      break
    case 'emptyfg':
      base = { idleSec: 0, foreground: { exe: '', title: '', fullscreen: false }, appCount: 0 }
      list = []
      history = { windowSec: 0, idleSec: 0, top: [] }
      backgroundCount = 52
      break
  }
  if (!full) return base
  return { ...base, list, backgroundCount, history, diagError: '' }
}

type Profile = {
  hostName: string
  /** null = máy chưa từng gửi phần cứng → KHÔNG nằm trong items của /hardware/all. */
  spec: HardwareSpec | null
  /** Máy thêm ở đây; máy lấy từ ordersMock thì để trống. */
  extra?: WorkstationRuntime
}

const RAM_TOTAL_GB = 16

function buildHardware(spec: HardwareSpec, nowSec: number, full = false): WorkstationHardware {
  const {
    cpuTemp = 52,
    cpuLoad = 28,
    gpuTemp = 58,
    gpuLoad = 41,
    gpuFan = 46,
    ramUsed = 7.4,
    netLoad = 6,
    ssdLoad = 12,
    ssdTemp = 41,
    errors,
    ageMin = 1,
  } = spec
  // Hỏng phần 'hardware' = mất sạch số liệu cảm biến (đúng như hwm.exe thật khi crash/timeout).
  const lostSensors = errors?.some((e) => e.part === 'hardware') ?? false
  const sensor = <T>(value: T): T | null => (lostSensors ? null : value)
  return {
    updatedAtSec: nowSec - ageMin * MIN_SEC,
    cpu: {
      name: 'Intel Core i5-12400F',
      cores: 6,
      threads: 12,
      loadPct: sensor(cpuLoad),
      tempC: sensor(cpuTemp),
      powerW: sensor(48),
    },
    gpu: {
      name: 'NVIDIA GeForce RTX 3060',
      loadPct: sensor(gpuLoad),
      tempC: sensor(gpuTemp),
      memoryMB: sensor(3_400),
      powerW: sensor(96),
      // Máy server cũ không gửi quạt: bỏ hẳn trường (undefined) chứ không phải null.
      ...(spec.gpuFan === undefined && 'gpuFan' in spec ? {} : { fanPct: sensor(gpuFan), fanRpm: sensor(Math.round(gpuFan * 22)) }),
    },
    ram: {
      name: 'DDR4 3200',
      usedGB: sensor(ramUsed),
      availableGB: sensor(RAM_TOTAL_GB - ramUsed),
      loadPct: sensor(Math.round((ramUsed / RAM_TOTAL_GB) * 100)),
    },
    motherboard: 'MSI PRO B660M-A',
    network: { name: 'Realtek PCIe GbE', loadPct: sensor(netLoad), uploadGB: sensor(2.6), downloadGB: sensor(11.8) },
    storage: { name: 'Samsung SSD 980 500GB', loadPct: sensor(ssdLoad), tempC: sensor(ssdTemp) },
    ...(errors && errors.length > 0 ? { errors } : {}),
    // apps: undefined trong spec = KHÔNG có khoá (Server cũ); 'null' = có khoá nhưng giá trị null.
    ...(spec.apps !== undefined
      ? {
          apps: buildApps(
            spec.apps,
            full,
            spec.hotProcs
              ? { scenario: spec.hotProcs, tot: { cpu: cpuLoad, gpu: gpuLoad, ram: Math.round((ramUsed / RAM_TOTAL_GB) * 100) } }
              : undefined,
          ),
        }
      : {}),
  }
}

const PROFILES: Profile[] = [
  { hostName: 'PC-02', spec: { apps: 'browser' } },
  { hostName: 'PC-03', spec: { cpuLoad: 45, gpuLoad: 72, gpuTemp: 66, ramUsed: 9.8, apps: 'game' } },
  { hostName: 'PC-07', spec: { gpuLoad: 83, gpuTemp: 76, gpuFan: 62, apps: 'unknown', hotProcs: 'broken' } },
  { hostName: 'PC-09', spec: { cpuTemp: 66, cpuLoad: 71, gpuLoad: 96, gpuTemp: 84, gpuFan: 85, ramUsed: 12.1 } },
  { hostName: 'PC-11', spec: { cpuLoad: 3, gpuLoad: 1, gpuTemp: 38, gpuFan: 28, cpuTemp: 36, ramUsed: 3.1, netLoad: 0, apps: 'nofg' } },
  { hostName: 'VIP-04', spec: { cpuLoad: 52, gpuLoad: 64, gpuTemp: 63, ramUsed: 10.4, apps: 'nohistory' } },
  { hostName: 'PC-01', spec: { cpuTemp: 73, cpuLoad: 62, ramUsed: 8.9 }, extra: { ...station('PC-01', 3, { userId: 9002, userName: null, userGroupType: 1 }, 1), winLicense: { status: 1, pkey: 'W8TYP', channel: 'Retail', graceMinutes: null } } },
  { hostName: 'PC-04', spec: { errors: [{ part: 'hardware', message: 'crash 0xE0434352' }] }, extra: { ...station('PC-04', 3, { userId: 515, userName: 'baoanh', userGroupType: 2 }, 4), winLicense: { status: 0, pkey: null, channel: null, graceMinutes: null } } },
  { hostName: 'PC-05', spec: { ageMin: 180, apps: 'game' }, extra: station('PC-05', 2, { userId: 0, userName: null, userGroupType: 0 }, 5) },
  { hostName: 'PC-06', spec: null, extra: station('PC-06', 1, { userId: 0, userName: null, userGroupType: 0 }, 6) },
  { hostName: 'PC-08', spec: { ageMin: 25, cpuLoad: 34, gpuFan: undefined, apps: 'game' }, extra: station('PC-08', 3, { userId: 633, userName: 'tuankiet', userGroupType: 2 }, 8) },
  { hostName: 'PC-10', spec: { errors: [{ part: 'winlicense', message: 'connect 0x80041003' }] }, extra: station('PC-10', 3, { userId: 9003, userName: null, userGroupType: 1 }, 10) },
  { hostName: 'PC-12', spec: { cpuTemp: 85, cpuLoad: 95, gpuLoad: 55, ramUsed: 14.2, apps: 'emptyfg', hotProcs: 'cpu-bg-ram' }, extra: { ...station('PC-12', 3, { userId: 701, userName: 'ngocmai', userGroupType: 2 }, 12), winLicense: { status: 2, pkey: null, channel: 'Volume:GVLK', graceMinutes: 60 * 24 * 12 } } },
  { hostName: 'PC-13', spec: { cpuLoad: 86, gpuLoad: 84, ramUsed: 7.2, apps: 'browser', hotProcs: 'cpu-diffuse-gpu-skip' }, extra: station('PC-13', 3, { userId: 802, userName: 'minhquan', userGroupType: 2 }, 13) },
  { hostName: 'PC-14', spec: { cpuLoad: 88, gpuLoad: 91, ramUsed: 6.0, apps: 'game', hotProcs: 'legacy-gpu-diffuse' }, extra: station('PC-14', 3, { userId: 9004, userName: null, userGroupType: 1 }, 14) },
  { hostName: 'VIP-01', spec: { gpuLoad: 88, gpuTemp: 69, gpuFan: 75, cpuLoad: 58, ramUsed: 11.0, apps: 'null' }, extra: station('VIP-01', 3, { userId: 9101, userName: 'ob-vip01', userGroupType: 5 }, 1) },
]

// ----- 20 máy thêm (PC-101…PC-120) đang ở foreground / toàn màn hình, để thanh thống kê có khối "Top app" -----
// Ngưỡng hiển thị: app phải có > 3 máy (ở foreground, máy ONLINE, dữ liệu còn hạn). Đếm kèm 2 máy valorant của 16 máy mẫu
// (PC-03, PC-14; PC-05 đã tắt, PC-08 dữ liệu cũ nên KHÔNG tính) và chrome của PC-02/PC-13:
//   valorant-win64-shipping.exe  6 máy thêm + 2 = 8   → #1 (tiêu đề chung "VALORANT", toàn màn hình)
//   leagueoflegends.exe          7                     → #2
//   cs2.exe                      6 (2 máy chạy cửa sổ)  → #3
//   chrome.exe                   1 + 2 = 3             → bị loại khỏi thống kê (và chưa đủ ngưỡng > 3)
// Muốn thử app dưới ngưỡng / tiêu đề rỗng (hiện tên exe thô): thêm 1 dòng vào `plan`, vd fg('dota2.exe', ''), count: 3 (dưới ngưỡng > 3 nên sẽ không hiện).
function topAppsProfiles(): Profile[] {
  const fg = (exe: string, title: string, fullscreen = true): FgScenario => ({ exe, title, fullscreen })
  const plan: { app: FgScenario; count: number }[] = [
    { app: fg('valorant-win64-shipping.exe', 'VALORANT'), count: 6 },
    { app: fg('leagueoflegends.exe', 'League of Legends (TM) Client'), count: 7 },
    { app: fg('cs2.exe', 'Counter-Strike 2'), count: 6 },
    { app: fg('chrome.exe', 'Facebook - Google Chrome', false), count: 1 },
  ]
  const profiles: Profile[] = []
  let n = 100
  for (const { app, count } of plan) {
    for (let i = 0; i < count; i += 1) {
      n += 1
      // vài máy cs2 chạy cửa sổ (fullscreen=false) để cột "toàn màn hình" trong danh sách ▾ lệch với số máy
      const windowed = app.exe === 'cs2.exe' && i % 3 === 0
      const hostName = `PC-${n}`
      profiles.push({
        hostName,
        spec: { cpuLoad: 40, gpuLoad: 55, apps: windowed ? { ...app, fullscreen: false } : app },
        extra: station(hostName, 3, { userId: 9500 + n, userName: null, userGroupType: 1 }, n - 80),
      })
    }
  }
  return profiles
}

const TOPAPPS_PROFILES = topAppsProfiles()
const ALL_PROFILES: Profile[] = [...PROFILES, ...TOPAPPS_PROFILES]

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const jitter = (value: number, spread: number, min: number, max: number) =>
  clamp(Math.round(value + (Math.random() * 2 - 1) * spread), min, max)

/** Làm số nhảy nhẹ để thấy hiệu ứng ô sáng màu + ▲/▼ khi giá trị đổi giữa 2 lần tải. */
function jittered(spec: HardwareSpec): HardwareSpec {
  return {
    ...spec,
    ...(spec.cpuTemp !== undefined && { cpuTemp: jitter(spec.cpuTemp, 2, 30, 95) }),
    ...(spec.gpuTemp !== undefined && { gpuTemp: jitter(spec.gpuTemp, 2, 30, 95) }),
    cpuLoad: jitter(spec.cpuLoad ?? 28, 6, 0, 100),
    gpuLoad: jitter(spec.gpuLoad ?? 41, 8, 0, 100),
    ...(spec.gpuFan !== undefined && { gpuFan: jitter(spec.gpuFan, 3, 20, 100) }),
  }
}

function calm(spec: HardwareSpec): HardwareSpec {
  return {
    ...spec,
    cpuTemp: Math.min(spec.cpuTemp ?? 52, 62),
    cpuLoad: Math.min(spec.cpuLoad ?? 28, 60),
    gpuTemp: Math.min(spec.gpuTemp ?? 58, 64),
    gpuLoad: Math.min(spec.gpuLoad ?? 41, 70),
    ...(spec.gpuFan !== undefined && { gpuFan: Math.min(spec.gpuFan, 55) }),
    errors: undefined,
  }
}

function hot(spec: HardwareSpec): HardwareSpec {
  return {
    ...spec,
    cpuTemp: Math.max(spec.cpuTemp ?? 52, 74 + Math.round(Math.random() * 14)),
    gpuTemp: Math.max(spec.gpuTemp ?? 58, 72 + Math.round(Math.random() * 16)),
    ...(spec.gpuFan !== undefined && { gpuFan: Math.max(spec.gpuFan, 72 + Math.round(Math.random() * 20)) }),
  }
}

function specFor(mode: string, spec: HardwareSpec): HardwareSpec {
  if (mode === 'static') return spec
  if (mode === 'ok') return calm(spec)
  if (mode === 'hot') return hot(jittered(spec))
  return jittered(spec)
}

// ----- Kịch bản `many`: 400 máy sinh theo công thức (xác định, không random trừ phần jitter như server thật) -----
const MANY_COUNT = 400

type ManyMachine = {
  hostName: string
  status: number
  who: { userId: number; userName: string | null; userGroupType: number }
  index: number
  groupId: number
  spec: HardwareSpec | null
}

const MANY_MACHINES: ManyMachine[] = Array.from({ length: MANY_COUNT }, (_, i) => {
  const n = i + 1
  const status = n % 10 === 0 ? 2 : n % 4 === 0 ? 1 : 3 // DISCONNECT / AVAILABLE / ONLINE
  const member = n % 3 !== 0
  const who =
    status === 3
      ? member
        ? { userId: 1000 + n, userName: `hoivien${n}`, userGroupType: 2 }
        : { userId: 9000 + n, userName: null, userGroupType: 1 }
      : { userId: 0, userName: null, userGroupType: 0 }
  let spec: HardwareSpec | null = { cpuLoad: 20 + (n % 50), gpuLoad: 15 + ((n * 7) % 60), ramUsed: 4 + (n % 10) }
  if (n % 61 === 0) spec = null // chưa từng gửi phần cứng
  else if (n % 53 === 0) spec = { errors: [{ part: 'hardware', message: 'crash 0xE0434352' }] }
  else if (n % 37 === 0) spec = { cpuTemp: 85, cpuLoad: 95, gpuTemp: 84, gpuFan: 85 }
  else if (n % 29 === 0) spec = { gpuTemp: 76, gpuFan: 62 }
  return {
    hostName: `PC-${String(n).padStart(3, '0')}`,
    status,
    who,
    index: n % 200,
    groupId: 1 + (n % 3),
    spec: status === 2 ? { ...(spec ?? {}), ageMin: 90 } : spec,
  }
})

function manySnapshot(): WorkstationsRuntimeSnapshot {
  return {
    serverTimeMs: Date.now(),
    items: MANY_MACHINES.map((m) => {
      // station() gán updatedAtMs = Date.now() mỗi lần gọi; máy ONLINE thêm usedSeconds đổi như server thật.
      const machine = station(m.hostName, m.status, m.who, m.index, m.groupId)
      return machine.session
        ? { ...machine, session: { ...machine.session, usedSeconds: (machine.session.usedSeconds ?? 0) + Math.floor(Math.random() * 60) } }
        : machine
    }),
  }
}

function runtimeSnapshot(mode: string): WorkstationsRuntimeSnapshot {
  if (mode === 'many') return manySnapshot()
  if (mode === 'empty') return { serverTimeMs: Date.now(), items: [] }
  const base = workstations()
  const known = new Set(base.items.map((m) => m.hostName))
  const extras = ALL_PROFILES.flatMap((p) => (p.extra && !known.has(p.hostName) ? [p.extra] : []))
  return { serverTimeMs: base.serverTimeMs, items: [...base.items, ...extras] }
}

/** full=false: ban rut gon cua /hardware/all; full=true: ban day du (hardware.apps co list + history) cua /hardware?hostName=. */
function hardwareAll(mode: string, full = false): WorkstationHardwareAllResponse {
  if (mode === 'empty' || mode === 'nodata') return { items: [] }
  const nowSec = Math.floor(Date.now() / 1000)
  const profiles: Profile[] = mode === 'many' ? MANY_MACHINES : ALL_PROFILES
  return {
    items: profiles.flatMap((p) =>
      p.spec ? [{ hostName: p.hostName, hardware: buildHardware(specFor(mode, p.spec), nowSec, full) }] : [],
    ),
  }
}

function hardwareOne(mode: string, hostName: string): WorkstationHardwareResponse {
  const found = hardwareAll(mode, true).items.find((i) => i.hostName.toLowerCase() === hostName.toLowerCase())
  return { hostName, hardware: found?.hardware ?? null }
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** Gọi từ api/client.ts. `handled:false` = endpoint không thuộc mock, client tự gọi server thật. */
export async function mockHealthRequest(mode: string, path: string): Promise<MockResult> {
  const url = new URL(path, 'http://mock.local')
  const isRuntime = url.pathname === '/workstations/runtime'
  const isHardwareAll = url.pathname === '/workstations/hardware/all'
  const isHardwareOne = url.pathname === '/workstations/hardware'
  if (!isRuntime && !isHardwareAll && !isHardwareOne) return { handled: false }

  await delay(mode === 'slow' ? 3000 : 200)
  const failing = mode === 'error' || (mode === 'hwerror' && !isRuntime)
  if (failing) throw new ApiError('Mock: server trả lỗi', { httpStatus: 500 })

  if (isRuntime) return { handled: true, data: runtimeSnapshot(mode) }
  if (isHardwareAll) return { handled: true, data: hardwareAll(mode) }
  return { handled: true, data: hardwareOne(mode, url.searchParams.get('hostName') ?? '') }
}
