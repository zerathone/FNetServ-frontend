// GỢI Ý tên ứng dụng theo tên tệp (exe) mà hwm.exe gửi lên (task hwm-app-activity).
//
// ⚠️ Đây chỉ là SUY ĐOÁN từ tên tệp, KHÔNG phải sự thật: cùng một exe có thể là bản khác, bản nhái, hoặc bị đổi tên.
// Dữ kiện chính xác là TIÊU ĐỀ CỬA SỔ và TÊN EXE THÔ — giao diện luôn hiện hai thứ đó làm nội dung chính. Bảng này chỉ
// được dùng làm gợi ý nhỏ (tooltip, kèm nhãn "Gợi ý theo tên tệp"), tuyệt đối không làm dòng chính / nhãn của app.
// Khoá = exe viết thường (Server/hwm đã đưa về chữ thường, <= 64 byte). Exe không có trong bảng -> không có gợi ý.
// Chỉ phục vụ hiển thị: không đổi luật cảnh báo, không gửi ngược lên Server.

const APP_NAME_HINTS: Record<string, string> = {
  // Trình duyệt
  'chrome.exe': 'Google Chrome',
  'msedge.exe': 'Microsoft Edge',
  'firefox.exe': 'Firefox',
  'coccoc.exe': 'Cốc Cốc',
  'brave.exe': 'Brave',
  'opera.exe': 'Opera',
  'vivaldi.exe': 'Vivaldi',
  // Chat / giao tiếp
  'zalo.exe': 'Zalo',
  'viber.exe': 'Viber',
  'discord.exe': 'Discord',
  'telegram.exe': 'Telegram',
  'skype.exe': 'Skype',
  'teamspeak3.exe': 'TeamSpeak',
  // Launcher / cửa hàng game
  'steam.exe': 'Steam',
  'steamwebhelper.exe': 'Steam',
  'epicgameslauncher.exe': 'Epic Games Launcher',
  'garena.exe': 'Garena',
  'garenaplus.exe': 'Garena Plus',
  'riotclientservices.exe': 'Riot Client',
  'riotclientux.exe': 'Riot Client',
  'leagueclient.exe': 'Liên Minh Huyền Thoại (Client)',
  'leagueclientux.exe': 'Liên Minh Huyền Thoại (Client)',
  'battle.net.exe': 'Battle.net',
  'wegame.exe': 'WeGame',
  'origin.exe': 'Origin',
  'ubisoftconnect.exe': 'Ubisoft Connect',
  'upc.exe': 'Ubisoft Connect',
  'gtavlauncher.exe': 'GTA V Launcher',
  // Game phổ biến ở phòng máy
  'league of legends.exe': 'Liên Minh Huyền Thoại',
  'valorant-win64-shipping.exe': 'VALORANT',
  'valorant.exe': 'VALORANT',
  'csgo.exe': 'Counter-Strike: Global Offensive',
  'cs2.exe': 'Counter-Strike 2',
  'dota2.exe': 'Dota 2',
  'pubg.exe': 'PUBG',
  'tslgame.exe': 'PUBG: Battlegrounds',
  'fifaonline4.exe': 'FC Online',
  'fconline.exe': 'FC Online',
  'fortniteclient-win64-shipping.exe': 'Fortnite',
  'gta5.exe': 'Grand Theft Auto V',
  'fivem.exe': 'FiveM',
  'minecraft.exe': 'Minecraft',
  'javaw.exe': 'Java',
  'roblox.exe': 'Roblox',
  'robloxplayerbeta.exe': 'Roblox',
  'ow.exe': 'Overwatch',
  'pointblank.exe': 'Point Blank',
  'crossfire.exe': 'Đột Kích',
  'audition.exe': 'Audition',
  'wildrift.exe': 'Liên Minh: Tốc Chiến',
  'apex_legends.exe': 'Apex Legends',
  'r5apex.exe': 'Apex Legends',
  'eldenring.exe': 'Elden Ring',
  'genshinimpact.exe': 'Genshin Impact',
  'tlbb.exe': 'Thiên Long Bát Bộ',
  // Ứng dụng thường gặp khác
  'applicationframehost.exe': 'Ứng dụng Windows',
  'explorer.exe': 'Windows Explorer',
  'notepad.exe': 'Notepad',
  'winword.exe': 'Microsoft Word',
  'excel.exe': 'Microsoft Excel',
  'powerpnt.exe': 'Microsoft PowerPoint',
  'spotify.exe': 'Spotify',
  'vlc.exe': 'VLC',
  'obs64.exe': 'OBS Studio',
  'photoshop.exe': 'Photoshop',
  'taskmgr.exe': 'Trình quản lý tác vụ',
}

// Dùng Map (không tra thẳng object): exe do khách điều khiển, tránh trúng khoá thừa kế như `constructor`.
const APP_NAME_HINT_MAP = new Map<string, string>(Object.entries(APP_NAME_HINTS))

/** Gợi ý tên app theo tên tệp; exe không có trong bảng (hoặc không phải chuỗi) -> null (không có gợi ý, không
    throw). Kết quả chỉ để hiện làm tooltip/hint nhỏ có nhãn "suy đoán", KHÔNG dùng làm nhãn chính. */
export function appNameHint(exe: unknown): string | null {
  if (typeof exe !== 'string') return null
  return APP_NAME_HINT_MAP.get(exe.trim().toLowerCase()) ?? null
}
