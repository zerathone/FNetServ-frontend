// task sound-web S7a — đồng bộ tệp âm thanh dùng chung từ server. MODULE THUẦN: không fetch/IndexedDB/AudioContext/đồng hồ thật
// (mọi thứ ngoài được TIÊM VÀO qua `ClipStore` + `SyncDeps`) để `node --test` chạy được với dữ liệu giả.
// Nguồn: ARCHITECT/DESIGN_NOTIFICATION_SOUNDS.md mục 5.6 D; hợp đồng API handoff/HANDOFF_sound-backend-S4-S8-S9.md 4.2.
//
// Quy tắc:
//  - So `version` + bảng cue→sha256 với bản cache; chỉ TẢI clip có `sha256` CHƯA có trong kho (khoá kho = sha256).
//  - Server lỗi / server cũ (không có `clips`) ⇒ KHÔNG đụng cache, tiếp tục dùng cache (rồi gói đóng sẵn).
//  - Một clip tải hỏng/thiếu không làm hỏng clip khác; cue đó rơi xuống gói (engine), lần đồng bộ sau thử lại.
import { isSoundCue } from './soundCues.ts'
import type { SoundCue } from './soundCues.ts'

export type ServerClip = {
  cue: SoundCue
  name: string
  durationMs: number
  gainDb: number
  sizeBytes: number
  sha256: string
}

export type CachedClipMeta = {
  sha256: string
  name: string
  durationMs: number
  gainDb: number
  sizeBytes: number
}

export type ClipIndex = {
  version: number
  cues: Partial<Record<SoundCue, CachedClipMeta>>
}

/** Clip đang CÓ THỂ phát (đã có đủ byte trong kho). */
export type EffectiveClips = Partial<Record<SoundCue, CachedClipMeta>>

export type ClipStore = {
  getIndex(): Promise<ClipIndex | null>
  setIndex(index: ClipIndex): Promise<void>
  listBlobShas(): Promise<string[]>
  getBlob(sha256: string): Promise<ArrayBuffer | null>
  putBlob(sha256: string, bytes: ArrayBuffer): Promise<void>
  deleteBlob(sha256: string): Promise<void>
}

export type ClipDownloadResult =
  | { status: 'ok'; bytes: ArrayBuffer; sha256?: string | null }
  | { status: 'not_modified' }
  | { status: 'missing' }

export type SyncDeps = {
  store: ClipStore
  fetchClip(cue: SoundCue): Promise<ClipDownloadResult>
  /** Băm SHA-256 (hex thường). Vắng (vd HTTP không phải secure context) ⇒ bỏ bước kiểm băm, giải mã sẽ là lưới an toàn. */
  sha256Hex?: (bytes: ArrayBuffer) => Promise<string>
}

const SHA256_RE = /^[0-9a-f]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Cue trong hợp đồng clip là TÊN WEB; chấp nhận thêm tên server `message` ⇒ `chat` (phòng khi server trả nhầm). */
function normalizeCueName(value: unknown): SoundCue | null {
  if (typeof value !== 'string') return null
  const name = value === 'message' ? 'chat' : value
  return isSoundCue(name) ? name : null
}

/**
 * `clips[]` của `GET /settings/sound`. Không phải mảng (thiếu ⇒ server chưa có S8) ⇒ null. Phần tử sai hình / cue lạ / sha256 sai
 * dạng bị bỏ qua. Trùng cue ⇒ giữ bản đầu.
 */
export function parseServerClips(raw: unknown): ServerClip[] | null {
  if (!Array.isArray(raw)) return null
  const seen = new Set<SoundCue>()
  const clips: ServerClip[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const cue = normalizeCueName(item.cue)
    if (!cue || seen.has(cue)) continue
    const sha = typeof item.sha256 === 'string' ? item.sha256.trim().toLowerCase() : ''
    if (!SHA256_RE.test(sha)) continue
    seen.add(cue)
    clips.push({
      cue,
      name: typeof item.name === 'string' ? item.name : '',
      durationMs: typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? item.durationMs : 0,
      gainDb: typeof item.gainDb === 'number' && Number.isFinite(item.gainDb) ? item.gainDb : 0,
      sizeBytes: typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0,
      sha256: sha,
    })
  }
  return clips
}

/** `version` của server (= `rev`). Thiếu ⇒ 0. */
export function serverVersion(settings: { version?: unknown; rev?: unknown }): number {
  if (typeof settings.version === 'number' && Number.isFinite(settings.version)) return settings.version
  if (typeof settings.rev === 'number' && Number.isFinite(settings.rev)) return settings.rev
  return 0
}

function metaOf(clip: ServerClip): CachedClipMeta {
  return { sha256: clip.sha256, name: clip.name, durationMs: clip.durationMs, gainDb: clip.gainDb, sizeBytes: clip.sizeBytes }
}

export function indexFromServer(version: number, clips: readonly ServerClip[]): ClipIndex {
  const cues: ClipIndex['cues'] = {}
  for (const clip of clips) cues[clip.cue] = metaOf(clip)
  return { version, cues }
}

function sameMapping(a: ClipIndex['cues'], b: ClipIndex['cues']): boolean {
  const keys = new Set<string>([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (a[key as SoundCue]?.sha256 !== b[key as SoundCue]?.sha256) return false
  }
  return true
}

export type SyncPlan = {
  /** `version` + bảng cue→sha giống cache và mọi byte đã có ⇒ không làm gì cả. */
  upToDate: boolean
  download: ServerClip[]
  /** Blob trong kho mà không còn clip nào của server tham chiếu ⇒ dọn. */
  garbage: string[]
  nextIndex: ClipIndex
}

export function planClipSync(input: {
  version: number
  clips: readonly ServerClip[]
  cached: ClipIndex | null
  blobShas: readonly string[]
}): SyncPlan {
  const have = new Set(input.blobShas)
  const nextIndex = indexFromServer(input.version, input.clips)
  const wanted = new Set(input.clips.map((clip) => clip.sha256))
  const download = input.clips.filter((clip) => !have.has(clip.sha256))
  const garbage = input.blobShas.filter((sha) => !wanted.has(sha))
  const upToDate =
    download.length === 0 &&
    garbage.length === 0 &&
    input.cached !== null &&
    input.cached.version === input.version &&
    sameMapping(input.cached.cues, nextIndex.cues)
  return { upToDate, download, garbage, nextIndex }
}

/** Clip nào thực sự phát được = có mục trong index VÀ đủ byte trong kho. */
export function effectiveClips(index: ClipIndex | null, blobShas: readonly string[]): EffectiveClips {
  const out: EffectiveClips = {}
  if (!index) return out
  const have = new Set(blobShas)
  for (const [cue, meta] of Object.entries(index.cues) as [SoundCue, CachedClipMeta | undefined][]) {
    if (meta && have.has(meta.sha256)) out[cue] = meta
  }
  return out
}

export type SyncOutcome =
  | { kind: 'skipped'; reason: 'no_clips_support' }
  | {
      kind: 'synced'
      version: number
      upToDate: boolean
      downloaded: SoundCue[]
      failed: SoundCue[]
      removed: string[]
      effective: EffectiveClips
    }
  | { kind: 'cache_error'; effective: EffectiveClips }

/**
 * Đồng bộ một lần theo kết quả `GET /settings/sound`. Không ném lỗi. `settings.clips` vắng (server cũ) ⇒ `skipped`, cache NGUYÊN VẸN.
 * Kho (IndexedDB) lỗi ⇒ `cache_error` — engine vẫn chạy bằng gói đóng sẵn.
 */
export async function runClipSync(settings: { version?: unknown; rev?: unknown; clips?: unknown }, deps: SyncDeps): Promise<SyncOutcome> {
  const clips = parseServerClips(settings.clips)
  if (!clips) return { kind: 'skipped', reason: 'no_clips_support' }
  const version = serverVersion(settings)
  const { store } = deps
  try {
    const [cached, blobShas] = await Promise.all([store.getIndex(), store.listBlobShas()])
    const plan = planClipSync({ version, clips, cached, blobShas })

    const downloaded: SoundCue[] = []
    const failed: SoundCue[] = []
    const have = new Set(blobShas)
    for (const clip of plan.download) {
      try {
        const result = await deps.fetchClip(clip.cue)
        if (result.status !== 'ok') {
          failed.push(clip.cue)
          continue
        }
        // Kiểm toàn vẹn: băm lại (nếu có) hoặc so ETag; sai ⇒ KHÔNG lưu (tránh lưu HTML/rác/bản vừa bị thay giữa chừng).
        if (deps.sha256Hex) {
          const actual = await deps.sha256Hex(result.bytes)
          if (actual.toLowerCase() !== clip.sha256) {
            failed.push(clip.cue)
            continue
          }
        } else if (result.sha256 && result.sha256 !== clip.sha256) {
          failed.push(clip.cue)
          continue
        }
        await store.putBlob(clip.sha256, result.bytes)
        have.add(clip.sha256)
        downloaded.push(clip.cue)
      } catch {
        failed.push(clip.cue) // mạng lỗi giữa chừng: cue khác vẫn thử tiếp
      }
    }

    const removed: string[] = []
    for (const sha of plan.garbage) {
      try {
        await store.deleteBlob(sha)
        have.delete(sha)
        removed.push(sha)
      } catch {
        // dọn lần sau
      }
    }
    await store.setIndex(plan.nextIndex)
    return {
      kind: 'synced',
      version,
      upToDate: plan.upToDate,
      downloaded,
      failed,
      removed,
      effective: effectiveClips(plan.nextIndex, [...have]),
    }
  } catch {
    return { kind: 'cache_error', effective: await safeHydrate(store) }
  }
}

async function safeHydrate(store: ClipStore): Promise<EffectiveClips> {
  try {
    return await hydrateFromCache(store)
  } catch {
    return {}
  }
}

/** Khởi động: đọc cache (KHÔNG chờ mạng). Kho lỗi ⇒ rỗng. */
export async function hydrateFromCache(store: ClipStore): Promise<EffectiveClips> {
  try {
    const [index, shas] = await Promise.all([store.getIndex(), store.listBlobShas()])
    return effectiveClips(index, shas)
  } catch {
    return {}
  }
}

/** Kho trong bộ nhớ: dùng cho test, và làm lưới an toàn khi không có IndexedDB. */
export function createMemoryClipStore(): ClipStore & { blobs: Map<string, ArrayBuffer> } {
  const blobs = new Map<string, ArrayBuffer>()
  let index: ClipIndex | null = null
  return {
    blobs,
    async getIndex() {
      return index
    },
    async setIndex(next) {
      index = next
    },
    async listBlobShas() {
      return [...blobs.keys()]
    },
    async getBlob(sha) {
      return blobs.get(sha) ?? null
    },
    async putBlob(sha, bytes) {
      blobs.set(sha, bytes)
    },
    async deleteBlob(sha) {
      blobs.delete(sha)
    },
  }
}
