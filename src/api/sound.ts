import { API_BASE_URL, ApiError, apiDelete, apiGet, apiPost, apiPut } from './client'
import { useAuthStore } from '../store/auth'

// task sound-web S1: `GET /settings/sound` (ServerSide_ai/FNetHttp/SoundSettingsHandlers.cpp, S9c). Route thuộc nhóm mặc định của
// gatekeeper (loopback hoặc LAN có token) ⇒ mọi client web đã đăng nhập đều đọc được. Server cũ chưa có route ⇒ Poco trả 404
// (ApiError, KHÔNG đăng xuất — chỉ 401 mới logout). Lỗi theo kiểu codebase: HTTP 200 + status "0" ⇒ ApiError.
//
// task sound-web S7: thêm `version` + `clips[]` (S8) và 3 route clip (`GET|PUT|DELETE /settings/sound/clip`). Hợp đồng ở
// handoff/HANDOFF_sound-backend-S4-S8-S9.md mục 4.2 — CUE trong hợp đồng clip dùng TÊN WEB (`chat`, không phải `message`).
// Server cũ (chưa có S8) ⇒ GET không có `clips` ⇒ web giữ nguyên hành vi sau S1/S3 (không đồng bộ, không đổi cache).
export type SoundClipInfo = {
  cue: string
  name: string
  ext: string
  sizeBytes: number
  durationMs: number
  gainDb: number
  sha256: string
  updatedAt?: string | number
}

export type SoundSettings = {
  /** `server` = máy cài FNet Server (MFC) phát loa; `desktop` = web phát. Giá trị lạ ⇒ coi là `unknown` ở nơi dùng. */
  output: string
  serverCanPlay?: boolean
  /** Dải bit cue server phát (chưa dùng ở web). */
  mask?: number
  rev?: number
  /** = `rev`; tăng mỗi lần đổi nơi phát hoặc thêm/xoá/thay clip. Vắng ⇒ server chưa có S8. */
  version?: number
  /** Vắng ⇒ server chưa có S8 (KHÁC mảng rỗng = server có S8 và chưa có clip nào). */
  clips?: SoundClipInfo[]
}

export type SoundOutputChoice = 'server' | 'desktop'

export type PutSoundClipBody = {
  cue: string
  name: string
  mime: string
  dataBase64: string
  durationMs: number
  gainDb: number
}

export function getSoundSettings() {
  return apiGet<SoundSettings>('/settings/sound')
}

/** ADMIN: đổi nơi phát. Server trả lại cấu hình mới (ít nhất `output`, `serverCanPlay`, `mask`, `rev`). */
export function putSoundOutput(output: SoundOutputChoice) {
  return apiPut<SoundSettings, { output: SoundOutputChoice }>('/settings/sound', { output })
}

/** ADMIN: tải/thay tệp riêng của một cue. Tệp phải là WAV PCM 16-bit mono (đã chuẩn bị ở `soundClipPrep`). */
export function putSoundClip(body: PutSoundClipBody) {
  return apiPut<SoundClipInfo & { version?: number }, PutSoundClipBody>('/settings/sound/clip', body)
}

/** ADMIN: xoá tệp riêng (idempotent). */
export function deleteSoundClip(cue: string) {
  return apiDelete<unknown>(`/settings/sound/clip?cue=${encodeURIComponent(cue)}`)
}

/**
 * ADMIN: bắt SERVER phát thử một cue (`POST /settings/sound/test`, S9c). Route này dùng TÊN CUE CỦA SERVER: `chat` ⇒ `message`.
 * `reserved_in_use` chưa có ở server ⇒ người gọi không được gọi.
 */
export function testSoundOnServer(cue: string) {
  const serverName = cue === 'chat' ? 'message' : cue
  return apiPost<{ queued?: boolean; why?: string }, { cue: string }>('/settings/sound/test', { cue: serverName })
}

export type SoundClipDownload =
  | { status: 'ok'; bytes: ArrayBuffer; sha256: string | null }
  | { status: 'not_modified' }
  | { status: 'missing' }

/**
 * Tải nhị phân một clip (`GET /settings/sound/clip?cue=`), kèm token. `etag` = sha256 đang có ⇒ gửi `If-None-Match` (304 ⇒ giữ).
 * Lỗi kiểu codebase (HTTP 200 + JSON `status:"0"`) hoặc 404 ⇒ `missing`. 401 ⇒ đăng xuất như mọi API khác. Mạng lỗi ⇒ ném.
 */
export async function getSoundClip(cue: string, etag?: string): Promise<SoundClipDownload> {
  const token = useAuthStore.getState().token
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (etag) headers['If-None-Match'] = `"${etag}"`
  const response = await fetch(`${API_BASE_URL}/settings/sound/clip?cue=${encodeURIComponent(cue)}`, { headers })
  if (response.status === 401) {
    useAuthStore.getState().logout()
    throw new ApiError('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', { httpStatus: 401 })
  }
  if (response.status === 304) return { status: 'not_modified' }
  if (!response.ok) return { status: 'missing' }
  const type = response.headers.get('content-type') ?? ''
  if (type.includes('json') || type.includes('html')) return { status: 'missing' } // lỗi kiểu codebase / index.html của vỏ
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength === 0) return { status: 'missing' }
  const rawEtag = response.headers.get('etag')
  const sha256 = rawEtag ? rawEtag.replace(/^W\//, '').replace(/"/g, '').toLowerCase() : null
  return { status: 'ok', bytes, sha256 }
}
