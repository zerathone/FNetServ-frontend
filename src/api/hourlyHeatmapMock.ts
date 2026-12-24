// Dữ liệu GIẢ có hình dạng thật cho trang "Bản đồ nhiệt theo giờ" (xem hourlyHeatmap.ts để biết cách bật).
// Bật: thêm `VITE_HEATMAP_MOCK=1` vào `fnet-web/.env.development.local` rồi chạy `npm run dev` (người dùng tự chạy).
// Hình dạng: N=117 máy; cao điểm tối 18h–23h; cuối tuần đông hơn; sáng sớm 3h–6h vắng; vài ô âm (hoàn tiền);
// ngày/giờ tương lai (tháng hiện tại) = 0. Tất định theo khoảng ngày (cùng tháng ⇒ cùng số).

import { addDays, isWeekend, parseYmd, type HeatmapRaw } from '../features/reports/hourlyHeatmapModel'

const MACHINES = 117

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Mức "đông" theo giờ trong ngày (0..1).
const HOUR_LOAD = [0.5, 0.38, 0.25, 0.15, 0.1, 0.08, 0.1, 0.18, 0.3, 0.38, 0.42, 0.45, 0.48, 0.5, 0.52, 0.55, 0.62, 0.7, 0.8, 0.9, 0.95, 0.92, 0.8, 0.65]

export function createMockHeatmap(from: string, to: string): HeatmapRaw {
  const dates: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d)
  const [fy, fm, fd] = parseYmd(from)
  const rand = rng(fy * 10000 + fm * 100 + fd)
  const now = new Date()
  const matrix = () => dates.map(() => new Array<number>(24).fill(0))
  const mk = () => ({ amt: matrix(), cnt: matrix(), usr: matrix() })
  const money = { all: mk(), topup: mk(), svc: mk() }
  const online = { machines: matrix(), sessions: matrix(), minutes: matrix() }
  const newAccounts: number[] = []

  dates.forEach((date, di) => {
    const [y, m, d] = parseYmd(date)
    const boost = isWeekend(date) ? 1.25 : 1
    for (let h = 0; h < 24; h += 1) {
      if (new Date(y, m - 1, d, h).getTime() > now.getTime()) continue // tương lai = 0
      const load = Math.min(1, HOUR_LOAD[h] * boost * (0.85 + rand() * 0.3))
      const machines = Math.min(MACHINES, Math.round(MACHINES * load))
      const sessions = Math.round(machines * (1 + rand() * 0.25))
      online.machines[di][h] = machines
      online.sessions[di][h] = sessions
      online.minutes[di][h] = Math.min(machines * 60, Math.round(machines * (38 + rand() * 20)))

      const topupUsr = Math.round(machines * (0.2 + rand() * 0.15))
      const topupAmt = topupUsr * Math.round(8 + rand() * 25) * 1000
      const svcUsr = Math.round(machines * (0.08 + rand() * 0.1))
      const svcAmt = svcUsr * Math.round(5 + rand() * 20) * 1000
      const guestUsr = Math.round(machines * 0.05 * rand())
      const guestAmt = guestUsr * Math.round(6 + rand() * 12) * 1000
      money.topup.amt[di][h] = topupAmt
      money.topup.usr[di][h] = topupUsr
      money.topup.cnt[di][h] = topupUsr + Math.round(topupUsr * 0.2)
      money.svc.amt[di][h] = svcAmt
      money.svc.usr[di][h] = svcUsr
      money.svc.cnt[di][h] = svcUsr + Math.round(svcUsr * 0.5)
      money.all.amt[di][h] = topupAmt + svcAmt + guestAmt
      money.all.usr[di][h] = topupUsr + svcUsr + guestUsr
      money.all.cnt[di][h] = money.topup.cnt[di][h] + money.svc.cnt[di][h] + guestUsr
    }
    newAccounts.push(Math.round(2 + rand() * 12))
  })

  // Vài giờ vắng chỉ có phiếu hoàn ⇒ ô âm (nếu ô đó đã qua).
  const refunds: [number, number][] = [[2, 5], [9, 4], [17, 6]]
  for (const [di, h] of refunds) {
    if (di >= dates.length) continue
    const [y, m, d] = parseYmd(dates[di])
    if (new Date(y, m - 1, d, h).getTime() > now.getTime()) continue
    const amt = -(30 + di * 5) * 1000
    for (const key of ['all', 'topup'] as const) {
      money[key].amt[di][h] = amt
      money[key].cnt[di][h] = 1
      money[key].usr[di][h] = 1
    }
    money.svc.amt[di][h] = 0
    money.svc.cnt[di][h] = 0
    money.svc.usr[di][h] = 0
    online.machines[di][h] = 0
    online.sessions[di][h] = 0
    online.minutes[di][h] = 0
  }

  return { from, to, dates, machineCount: MACHINES, money, online, newAccounts }
}
