// Bảng tên hiển thị cho tên file chương trình (exe) mà hwm.exe gửi lên (task hwm-app-activity).
// Khoá = exe viết thường (Server/hwm đã đưa về chữ thường, <= 64 byte). Không có trong bảng -> hiện chính tên exe.
// Chỉ phục vụ hiển thị: không đổi luật cảnh báo, không gửi ngược lên Server.

export type AppKind = 'game' | 'browser' | 'launcher' | 'chat' | 'app'

type AppInfo = { name: string; kind: AppKind }

const APP_TABLE: Record<string, AppInfo> = {
  // Trình duyệt
  'chrome.exe': { name: 'Google Chrome', kind: 'browser' },
  'msedge.exe': { name: 'Microsoft Edge', kind: 'browser' },
  'firefox.exe': { name: 'Firefox', kind: 'browser' },
  'coccoc.exe': { name: 'Cốc Cốc', kind: 'browser' },
  'brave.exe': { name: 'Brave', kind: 'browser' },
  'opera.exe': { name: 'Opera', kind: 'browser' },
  'vivaldi.exe': { name: 'Vivaldi', kind: 'browser' },
  // Chat / giao tiếp
  'zalo.exe': { name: 'Zalo', kind: 'chat' },
  'viber.exe': { name: 'Viber', kind: 'chat' },
  'discord.exe': { name: 'Discord', kind: 'chat' },
  'telegram.exe': { name: 'Telegram', kind: 'chat' },
  'skype.exe': { name: 'Skype', kind: 'chat' },
  'teamspeak3.exe': { name: 'TeamSpeak', kind: 'chat' },
  // Launcher / cửa hàng game
  'steam.exe': { name: 'Steam', kind: 'launcher' },
  'steamwebhelper.exe': { name: 'Steam', kind: 'launcher' },
  'epicgameslauncher.exe': { name: 'Epic Games Launcher', kind: 'launcher' },
  'garena.exe': { name: 'Garena', kind: 'launcher' },
  'garenaplus.exe': { name: 'Garena Plus', kind: 'launcher' },
  'riotclientservices.exe': { name: 'Riot Client', kind: 'launcher' },
  'riotclientux.exe': { name: 'Riot Client', kind: 'launcher' },
  'leagueclient.exe': { name: 'Liên Minh Huyền Thoại (Client)', kind: 'launcher' },
  'leagueclientux.exe': { name: 'Liên Minh Huyền Thoại (Client)', kind: 'launcher' },
  'battle.net.exe': { name: 'Battle.net', kind: 'launcher' },
  'wegame.exe': { name: 'WeGame', kind: 'launcher' },
  'origin.exe': { name: 'Origin', kind: 'launcher' },
  'ubisoftconnect.exe': { name: 'Ubisoft Connect', kind: 'launcher' },
  'upc.exe': { name: 'Ubisoft Connect', kind: 'launcher' },
  'gtavlauncher.exe': { name: 'GTA V Launcher', kind: 'launcher' },
  // Game phổ biến ở phòng máy
  'league of legends.exe': { name: 'Liên Minh Huyền Thoại', kind: 'game' },
  'valorant-win64-shipping.exe': { name: 'VALORANT', kind: 'game' },
  'valorant.exe': { name: 'VALORANT', kind: 'game' },
  'csgo.exe': { name: 'Counter-Strike: Global Offensive', kind: 'game' },
  'cs2.exe': { name: 'Counter-Strike 2', kind: 'game' },
  'dota2.exe': { name: 'Dota 2', kind: 'game' },
  'pubg.exe': { name: 'PUBG', kind: 'game' },
  'tslgame.exe': { name: 'PUBG: Battlegrounds', kind: 'game' },
  'fifaonline4.exe': { name: 'FC Online', kind: 'game' },
  'fconline.exe': { name: 'FC Online', kind: 'game' },
  'fortniteclient-win64-shipping.exe': { name: 'Fortnite', kind: 'game' },
  'gta5.exe': { name: 'Grand Theft Auto V', kind: 'game' },
  'fivem.exe': { name: 'FiveM', kind: 'game' },
  'minecraft.exe': { name: 'Minecraft', kind: 'game' },
  'javaw.exe': { name: 'Java', kind: 'app' },
  'roblox.exe': { name: 'Roblox', kind: 'game' },
  'robloxplayerbeta.exe': { name: 'Roblox', kind: 'game' },
  'ow.exe': { name: 'Overwatch', kind: 'game' },
  'pointblank.exe': { name: 'Point Blank', kind: 'game' },
  'crossfire.exe': { name: 'Đột Kích', kind: 'game' },
  'audition.exe': { name: 'Audition', kind: 'game' },
  'wildrift.exe': { name: 'Liên Minh: Tốc Chiến', kind: 'game' },
  'apex_legends.exe': { name: 'Apex Legends', kind: 'game' },
  'r5apex.exe': { name: 'Apex Legends', kind: 'game' },
  'eldenring.exe': { name: 'Elden Ring', kind: 'game' },
  'genshinimpact.exe': { name: 'Genshin Impact', kind: 'game' },
  'tlbb.exe': { name: 'Thiên Long Bát Bộ', kind: 'game' },
  // Ứng dụng thường gặp khác
  'applicationframehost.exe': { name: 'Ứng dụng Windows', kind: 'app' },
  'explorer.exe': { name: 'Windows Explorer', kind: 'app' },
  'notepad.exe': { name: 'Notepad', kind: 'app' },
  'winword.exe': { name: 'Microsoft Word', kind: 'app' },
  'excel.exe': { name: 'Microsoft Excel', kind: 'app' },
  'powerpnt.exe': { name: 'Microsoft PowerPoint', kind: 'app' },
  'spotify.exe': { name: 'Spotify', kind: 'app' },
  'vlc.exe': { name: 'VLC', kind: 'app' },
  'obs64.exe': { name: 'OBS Studio', kind: 'app' },
  'photoshop.exe': { name: 'Photoshop', kind: 'app' },
  'taskmgr.exe': { name: 'Trình quản lý tác vụ', kind: 'app' },
}

// Dùng Map (không tra thẳng object): exe do khách điều khiển, tránh trúng khoá thừa kế như `constructor`.
const APP_NAMES = new Map<string, AppInfo>(Object.entries(APP_TABLE))

/** Tên dễ đọc của app; không có trong bảng -> chính tên exe (không suy đoán thêm). Dữ liệu từ máy trạm có thể
    thiếu/sai kiểu: `exe` không phải chuỗi -> trả '' (không throw). */
export function appDisplayName(exe: unknown): string {
  if (typeof exe !== 'string') return ''
  return APP_NAMES.get(exe.trim().toLowerCase())?.name ?? exe
}

/** Loại app (game / trình duyệt / ...); không có trong bảng (hoặc `exe` không phải chuỗi) -> 'app'. */
export function appKind(exe: unknown): AppKind {
  if (typeof exe !== 'string') return 'app'
  return APP_NAMES.get(exe.trim().toLowerCase())?.kind ?? 'app'
}
