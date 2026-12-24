// task sound-web S1/T3 — engine phát âm thanh (WebAudio). Lớp MỎNG phía trên các module thuần cùng thư mục:
//   cueResolver (tin ⇒ cue) → soundPrefsModel (bật/tắt) → soundPolicy (ưu tiên/cooldown/bão) → soundPacks (chuỗi tìm tiếng).
// Nguồn: handoff/HANDOFF_sound-web-S1-S3.md mục 4.5–4.7.
//
// Nguyên tắc: âm thanh là PHỤ TRỢ — mọi bước bọc try/catch toàn phần, không bao giờ phá luồng thông báo; thất bại ⇒ bước kế của chuỗi
// tìm tiếng (clip gói → clip chime → bíp) + `console.warn` MỘT dòng cho mỗi (pack, file).
//
// Tải file: `fetch` + `decodeAudioData` (KHÔNG `<audio src>`/`new Audio()`): vỏ Electron phục vụ `.wav` là `application/octet-stream`
// + nosniff và trả `index.html` HTTP 200 cho file thiếu ⇒ file thiếu = nhận HTML ⇒ giải mã lỗi ⇒ bước kế. Đường dẫn đi qua
// `import.meta.env.BASE_URL` (bundle có thể phục vụ dưới `static/webui/<buildId>/`), không viết `/sounds/...` tuyệt đối.
import type { OperationNotification } from '../../api/notifications'
import { isFullShell } from '../../shell/fnetShell'
import { useSoundClips } from '../../store/soundClips'
import { refreshSoundOutput, useSoundOutput } from '../../store/soundOutput'
import { useSoundPrefs } from '../../store/soundPrefs'
import { getSharedAudioContext, playNotificationSound } from '../notifications/notificationSound'
import { resolveChatCue, resolveNotificationCue } from './cueResolver'
import { getCueDef, previewSeverity, SOUND_CUE_IDS } from './soundCues'
import type { SoundCue, SoundSeverity, SoundVariant } from './soundCues'
import { CRITICAL_REPEAT_GAP_MS, createSoundPolicy, estimateDurationMs } from './soundPolicy'
import { isCueEnabled, resolveEffectiveEnabled, resolvePackId } from './soundPrefsModel'
import {
  BEEP_PACK_ID,
  CHIME_PACK_ID,
  FALLBACK_MANIFESTS,
  FALLBACK_PACKS,
  isBeepStep,
  isPackClipStep,
  isServerClipStep,
  parseManifest,
  parsePacksIndex,
  resolveClipChain,
  walkChain,
} from './soundPacks'
import type { ChainStep, ClipStep, PackInfo, PackManifest } from './soundPacks'
import { getClipStore } from './soundClipCache'
import { hydrateSoundClips } from './soundClipRuntime'

const FETCH_TIMEOUT_MS = 5000
/** File lỗi/thiếu được thử tải lại sau chừng này (lỗi mạng thoáng qua không được làm câm cả phiên). */
const FAILURE_RETRY_MS = 60_000
const RESUME_WAIT_MS = 300

const policy = createSoundPolicy()
const manifests: Record<string, PackManifest | undefined> = { ...FALLBACK_MANIFESTS }
let catalog: PackInfo[] = [...FALLBACK_PACKS]

const buffers = new Map<string, AudioBuffer>()
// task sound-web S7: tệp riêng của server — AudioBuffer đã giải mã, khoá theo sha256 (nội dung bất biến ⇒ cache vĩnh viễn trong phiên).
const serverBuffers = new Map<string, AudioBuffer>()
const serverLoads = new Map<string, Promise<AudioBuffer | null>>()
const serverFailures = new Map<string, number>()
const failures = new Map<string, number>()
const bufferLoads = new Map<string, Promise<AudioBuffer | null>>()
const manifestLoads = new Map<string, Promise<void>>()
const packPreloads = new Map<string, Promise<void>>()
const packReady = new Set<string>()
const warned = new Set<string>()
const activeSources = new Set<AudioBufferSourceNode>()
let catalogLoad: Promise<PackInfo[]> | null = null
let servingPack: string | null = null
let master: GainNode | null = null
let audioBlocked = false

function warnOnce(key: string, message: string, error?: unknown) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[sound] ${message}`, error ?? '')
}

/** URL một file trong `public/sounds/` (đi qua BASE_URL, không tuyệt đối `/sounds`). */
export function soundUrl(path: string): string {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/'
  return new URL(`${import.meta.env.BASE_URL}sounds/${path}`, base).toString()
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response
  } finally {
    clearTimeout(timer)
  }
}

// ---------------------------------------------------------------------------------------------------------------- catalog

/**
 * Danh sách gói từ `public/sounds/packs.json`. Nhận về HTML / parse hỏng / lỗi mạng ⇒ danh sách 3 gói viết cứng (lưới an toàn).
 * Trả về ngay danh sách hiện có qua `getPackCatalog()`; hàm này đợi bản tải xong.
 */
export function loadPackCatalog(): Promise<PackInfo[]> {
  catalogLoad ??= (async () => {
    try {
      const response = await fetchWithTimeout(soundUrl('packs.json'))
      const parsed = parsePacksIndex(await response.json())
      if (parsed) catalog = parsed
      else warnOnce('packs.json', 'packs.json khong hop le -> dung danh sach goi viet cung')
    } catch (error) {
      warnOnce('packs.json', 'khong doc duoc packs.json -> dung danh sach goi viet cung', error)
    }
    return catalog
  })()
  return catalogLoad
}

export function getPackCatalog(): readonly PackInfo[] {
  return catalog
}

function ensureManifest(pack: string): Promise<void> {
  if (pack === BEEP_PACK_ID) return Promise.resolve()
  let load = manifestLoads.get(pack)
  if (!load) {
    load = (async () => {
      try {
        const response = await fetchWithTimeout(soundUrl(`${pack}/manifest.json`))
        const parsed = parseManifest(await response.json())
        if (parsed && parsed.id === pack) manifests[pack] = parsed
        else warnOnce(`manifest:${pack}`, `manifest cua goi "${pack}" khong hop le -> dung ban viet cung (neu co)`)
      } catch (error) {
        warnOnce(`manifest:${pack}`, `khong doc duoc manifest cua goi "${pack}" -> dung ban viet cung (neu co)`, error)
      }
    })()
    manifestLoads.set(pack, load)
  }
  return load
}

// ---------------------------------------------------------------------------------------------------------------- audio

function stateOf(context: AudioContext): AudioContextState {
  return context.state
}

/** `true` khi lần phát gần nhất bị trình duyệt chặn (chưa có thao tác của người dùng). Dùng cho dòng hướng dẫn ở UI. */
export function isAudioBlocked(): boolean {
  return audioBlocked
}

async function ensureRunning(context: AudioContext): Promise<boolean> {
  if (stateOf(context) !== 'running') {
    try {
      await Promise.race([context.resume(), new Promise<void>((resolve) => setTimeout(resolve, RESUME_WAIT_MS))])
    } catch {
      // resume bị từ chối — xử lý theo state bên dưới
    }
  }
  const running = stateOf(context) === 'running'
  audioBlocked = !running
  return running
}

function getMaster(context: AudioContext): GainNode {
  if (!master || master.context !== context) {
    master = context.createGain()
    master.connect(context.destination)
  }
  return master
}

function stopActive() {
  for (const source of activeSources) {
    try {
      source.stop()
    } catch {
      // đã dừng / chưa start
    }
  }
  activeSources.clear()
}

async function loadBuffer(context: AudioContext, pack: string, file: string): Promise<AudioBuffer | null> {
  const key = `${pack}/${file}`
  const cached = buffers.get(key)
  if (cached) return cached
  const failedAt = failures.get(key)
  if (failedAt !== undefined && Date.now() - failedAt < FAILURE_RETRY_MS) return null
  const pending = bufferLoads.get(key)
  if (pending) return pending
  const load = (async () => {
    try {
      const response = await fetchWithTimeout(soundUrl(key))
      const data = await response.arrayBuffer()
      // File thiếu ở vỏ Electron = index.html (HTTP 200) ⇒ decodeAudioData ném lỗi ⇒ bước kế.
      const decoded = await context.decodeAudioData(data)
      buffers.set(key, decoded)
      failures.delete(key)
      return decoded
    } catch (error) {
      failures.set(key, Date.now())
      warnOnce(`clip:${key}`, `khong nap duoc ${key} -> buoc ke trong chuoi tim tieng`, error)
      return null
    } finally {
      bufferLoads.delete(key)
    }
  })()
  bufferLoads.set(key, load)
  return load
}

function playBuffer(context: AudioContext, buffer: AudioBuffer, variant: SoundVariant) {
  const destination = getMaster(context)
  let at = context.currentTime + 0.02
  const repeats = variant === 'critical' ? 2 : 1 // critical = 2 lần liên tiếp
  for (let i = 0; i < repeats; i += 1) {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(destination)
    source.onended = () => activeSources.delete(source)
    source.start(at)
    activeSources.add(source)
    at += buffer.duration + CRITICAL_REPEAT_GAP_MS / 1000
  }
}

/**
 * task sound-web S7: tệp riêng của server. Byte lấy từ cache IndexedDB (khoá sha256) rồi giải mã; thiếu byte / giải mã lỗi ⇒ null
 * (bước kế của chuỗi: gói → chuông → bíp) + `console.warn` một dòng cho mỗi sha. Lỗi được thử lại sau FAILURE_RETRY_MS.
 */
async function loadServerBuffer(context: AudioContext, sha256: string): Promise<AudioBuffer | null> {
  const cached = serverBuffers.get(sha256)
  if (cached) return cached
  const failedAt = serverFailures.get(sha256)
  if (failedAt !== undefined && Date.now() - failedAt < FAILURE_RETRY_MS) return null
  const pending = serverLoads.get(sha256)
  if (pending) return pending
  const load = (async () => {
    try {
      const bytes = await getClipStore().getBlob(sha256)
      if (!bytes) throw new Error('khong co byte trong cache')
      // decodeAudioData "tiêu thụ" ArrayBuffer ⇒ đưa bản sao để cache còn nguyên cho lần sau.
      const decoded = await context.decodeAudioData(bytes.slice(0))
      serverBuffers.set(sha256, decoded)
      serverFailures.delete(sha256)
      return decoded
    } catch (error) {
      serverFailures.set(sha256, Date.now())
      warnOnce(`server-clip:${sha256}`, `khong phat duoc tep rieng ${sha256.slice(0, 8)} -> buoc ke trong chuoi tim tieng`, error)
      return null
    } finally {
      serverLoads.delete(sha256)
    }
  })()
  serverLoads.set(sha256, load)
  return load
}

/** Chạy MỘT bước của chuỗi; `true` = đã phát. (Bíp luôn thành công nếu có WebAudio.) */
async function runStep(context: AudioContext, gain: GainNode, step: ChainStep, variant: SoundVariant): Promise<boolean> {
  if (isBeepStep(step)) {
    playNotificationSound(step.beep, gain)
    return true
  }
  const buffer = isServerClipStep(step)
    ? await loadServerBuffer(context, step.sha256)
    : isPackClipStep(step)
      ? await loadBuffer(context, step.pack, step.file)
      : null
  if (!buffer) return false
  playBuffer(context, buffer, variant)
  return true
}

async function runChain(chain: ChainStep[], variant: SoundVariant) {
  try {
    const context = getSharedAudioContext()
    if (!context) return
    if (!(await ensureRunning(context))) {
      warnOnce('blocked', 'AudioContext bi chan (chua co thao tac cua nguoi dung tren trang) -> bo qua tieng')
      return
    }
    // Áp âm lượng cho MỌI nguồn đi qua GainNode chủ (clip file lẫn bíp).
    const gain = getMaster(context)
    gain.gain.value = useSoundPrefs.getState().volume
    // Chuỗi: tệp riêng (server) → gói → chuông → bíp. Bước hỏng ⇒ bước kế (không im lặng).
    await walkChain(chain, (step) => runStep(context, gain, step, variant))
    // (bản trước S7: vòng for tay chỉ có bước bíp / bước tệp của gói — nay đi qua walkChain, cùng thứ tự.)
  } catch (error) {
    warnOnce('run-chain', 'loi khi phat am thanh (bo qua)', error)
  }
}

function estimateChainMs(chain: ChainStep[], variant: SoundVariant): number {
  const first = chain[0]
  if (!first) return 0
  if (isBeepStep(first)) return estimateDurationMs({ kind: 'beep', severity: first.beep })
  if (isServerClipStep(first)) {
    // Có buffer ⇒ dùng độ dài thật; chưa giải mã ⇒ lấy `durationMs` server đã đo lúc tải lên.
    const known = serverBuffers.get(first.sha256)?.duration ?? (useSoundClips.getState().clips[first.server]?.durationMs ?? 0) / 1000
    return estimateDurationMs({ kind: 'file', variant, bufferSeconds: known > 0 ? known : undefined })
  }
  const buffer = buffers.get(`${first.pack}/${first.file}`)
  return estimateDurationMs({ kind: 'file', variant, bufferSeconds: buffer?.duration })
}

// ---------------------------------------------------------------------------------------------------------------- packs

/** Nạp manifest + giải mã mọi file mà gói này (và chuỗi dự phòng `chime`) cần cho các cue hoạt động. Idempotent. */
export function preloadPack(pack: string): Promise<void> {
  if (pack === BEEP_PACK_ID) {
    packReady.add(pack)
    return Promise.resolve()
  }
  let load = packPreloads.get(pack)
  if (!load) {
    load = (async () => {
      try {
        await Promise.all([ensureManifest(pack), ensureManifest(CHIME_PACK_ID)])
        const context = getSharedAudioContext()
        if (!context) return
        const wanted = new Map<string, ClipStep>()
        for (const cue of SOUND_CUE_IDS) {
          if (getCueDef(cue).availability === 'planned') continue
          for (const step of resolveClipChain(pack, cue, manifests, 'attention')) {
            // if (!isBeepStep(step)) wanted.set(`${step.pack}/${step.file}`, step)
            if (isPackClipStep(step)) wanted.set(`${step.pack}/${step.file}`, step)
          }
        }
        await Promise.all([...wanted.values()].map((step) => loadBuffer(context, step.pack, step.file)))
        packReady.add(pack)
      } catch (error) {
        warnOnce(`preload:${pack}`, `nap truoc goi "${pack}" that bai`, error)
      } finally {
        // Cho phép nạp lại sau (vd lần trước thiếu file).
        packPreloads.delete(pack)
      }
    })()
    packPreloads.set(pack, load)
  }
  return load
}

/**
 * Gói đang DÙNG để phát: đổi gói ⇒ nạp nền, VẪN PHÁT GÓI CŨ tới khi gói mới nạp xong (không có khoảng im). `beep` không cần nạp.
 * Lần đầu (chưa có gói cũ) thì phát lười gói được chọn.
 */
function servingPackFor(requested: string): string {
  if (requested === BEEP_PACK_ID || packReady.has(requested)) {
    servingPack = requested
    return requested
  }
  void preloadPack(requested)
  if (servingPack === null) {
    servingPack = requested
    return requested
  }
  return servingPack
}

// ---------------------------------------------------------------------------------------------------------------- public API

export function isSoundEffectivelyEnabled(): boolean {
  return resolveEffectiveEnabled({
    enabled: useSoundPrefs.getState().enabled,
    output: useSoundOutput.getState().output,
    fullShell: isFullShell(),
  })
}

/** Nạp trước (manifest + file) cho gói đang chọn — chỉ khi âm thanh hiệu lực đang bật (máy chưa cấu hình không đụng tới WebAudio). */
export async function preloadSounds(): Promise<void> {
  try {
    if (!isSoundEffectivelyEnabled()) return
    await ensureClipsHydrated()
    await Promise.all([preloadPack(resolvePackId(useSoundPrefs.getState(), isFullShell())), preloadServerClips()])
  } catch (error) {
    warnOnce('preload', 'preloadSounds that bai (bo qua)', error)
  }
}

/** Đọc cache tệp riêng (IndexedDB) vào store MỘT lần — chỉ khi thật sự cần (âm thanh hiệu lực bật / mở khối quản trị). */
async function ensureClipsHydrated(): Promise<void> {
  if (!useSoundClips.getState().hydrated) await hydrateSoundClips()
}

/** task sound-web S7: giải mã sẵn các tệp riêng đang có trong cache (tiếng đầu tiên không phải chờ đọc IndexedDB + giải mã). */
async function preloadServerClips(): Promise<void> {
  const context = getSharedAudioContext()
  if (!context) return
  const clips = Object.values(useSoundClips.getState().clips)
  await Promise.all(clips.map((meta) => (meta ? loadServerBuffer(context, meta.sha256) : null)))
}

/** Gọi khi WS `hello`: im `quietAfterHelloMs` cho các cue có luật bão (login/shutdown, S2). */
export function noteSoundHello() {
  policy.noteHello(Date.now())
}

/**
 * Phát một cue: công tắc tổng hiệu lực (gồm cổng `output`) → công tắc từng cue → chính sách (ưu tiên/cooldown/bão) → chuỗi tìm tiếng.
 * Trả `true` khi đã GỬI lệnh phát (không bảo đảm loa kêu: có thể bị trình duyệt chặn). Không bao giờ ném lỗi.
 */
export function playCue(cue: SoundCue, variant: SoundVariant, severity: SoundSeverity): boolean {
  try {
    if (!isSoundEffectivelyEnabled()) return false
    const prefs = useSoundPrefs.getState()
    if (!isCueEnabled(prefs, cue, variant)) return false
    const pack = servingPackFor(resolvePackId(prefs, isFullShell()))
    void ensureManifest(pack)
    // task sound-web S7: chuỗi bắt đầu bằng tệp riêng của server (nếu cue có và đã có đủ byte trong cache).
    // const chain = resolveClipChain(pack, cue, manifests, severity)
    const chain = resolveClipChain(pack, cue, manifests, severity, useSoundClips.getState().clips)
    const decision = policy.decide(cue, variant, Date.now(), estimateChainMs(chain, variant))
    if (!decision.play) return false
    if (decision.interrupt) stopActive()
    // Bão: tiếng hạ cấp là MỘT chuông ngắn, không phải bản critical.
    void runChain(chain, decision.degraded ? 'normal' : variant)
    return true
  } catch (error) {
    warnOnce('play-cue', 'playCue that bai (bo qua)', error)
    return false
  }
}

/**
 * Nghe thử một cue (thẻ cài đặt): BỎ QUA cooldown/ưu tiên/công tắc-từng-cue, nhưng VẪN tôn trọng công tắc tổng và `output`
 * (đang `server` thì web im, nghe thử cũng im). Dùng gói người dùng đã CHỌN (không phải gói đang "phát cũ"). Cue `planned` ⇒ false.
 */
export async function previewCue(cue: SoundCue): Promise<boolean> {
  try {
    if (!isSoundEffectivelyEnabled()) return false
    if (getCueDef(cue).availability === 'planned') return false
    const pack = resolvePackId(useSoundPrefs.getState(), isFullShell())
    await Promise.all([ensureManifest(pack), ensureManifest(CHIME_PACK_ID)])
    const severity = previewSeverity(cue)
    stopActive()
    // await runChain(resolveClipChain(pack, cue, manifests, severity), 'normal')
    await runChain(resolveClipChain(pack, cue, manifests, severity, useSoundClips.getState().clips), 'normal')
    return true
  } catch (error) {
    warnOnce('preview', 'previewCue that bai (bo qua)', error)
    return false
  }
}

/**
 * task sound-web S7 — nghe thử CÁI MÀ QUẦY NÀY SẼ NGHE cho một cue (tệp riêng → gói đang chọn → chuông → bíp) từ khối ADMIN
 * "Âm thanh dùng chung". KHÁC `previewCue`: là thao tác chủ động của người dùng nên BỎ QUA công tắc tổng và cổng `output` (khi nơi
 * phát là máy chủ, quản lý vẫn nghe thử được tệp ngay tại quầy — thiết kế 5.6 F) + cooldown/ưu tiên. Không bao giờ ném lỗi.
 */
export async function auditionCue(cue: SoundCue): Promise<boolean> {
  try {
    await ensureClipsHydrated()
    const pack = resolvePackId(useSoundPrefs.getState(), isFullShell())
    await Promise.all([ensureManifest(pack), ensureManifest(CHIME_PACK_ID)])
    stopActive()
    await runChain(resolveClipChain(pack, cue, manifests, previewSeverity(cue), useSoundClips.getState().clips), 'normal')
    return true
  } catch (error) {
    warnOnce('audition', 'auditionCue that bai (bo qua)', error)
    return false
  }
}

/** Notification WS (`created` hoặc `updated` đã qua cổng `count`) ⇒ cue ⇒ phát. */
export function playForNotification(notification: OperationNotification): boolean {
  try {
    const resolved = resolveNotificationCue(notification, { bookingInfo: useSoundPrefs.getState().bookingInfo })
    return resolved ? playCue(resolved.cue, resolved.variant, resolved.severity) : false
  } catch (error) {
    warnOnce('play-notification', 'playForNotification that bai (bo qua)', error)
    return false
  }
}

/** WS `chat.message` (`dir === 2`) ⇒ cue `chat`. */
export function playForChatMessage(data: unknown): boolean {
  try {
    const resolved = resolveChatCue(data)
    return resolved ? playCue(resolved.cue, resolved.variant, resolved.severity) : false
  } catch (error) {
    warnOnce('play-chat', 'playForChatMessage that bai (bo qua)', error)
    return false
  }
}

/**
 * Bật engine: nạp trước khi cấu hình đổi (bật âm, đổi gói, đổi nơi phát). Gọi một lần ở `ServerEventsProvider`; trả hàm huỷ.
 * Máy chưa cấu hình (âm thanh hiệu lực TẮT) ⇒ không tải gì, không tạo AudioContext.
 */
export function startSoundEngine(): () => void {
  // task sound-web S7: `preloadSounds` đọc cache tệp riêng NGAY (không chờ mạng) rồi giải mã sẵn — chỉ khi âm thanh hiệu lực đang bật.
  void preloadSounds()
  const offPrefs = useSoundPrefs.subscribe((state, previous) => {
    if (state.enabled !== previous.enabled || state.pack !== previous.pack) void preloadSounds()
    // task sound-web S7: vừa bật âm thanh ⇒ đọc lại cấu hình để đồng bộ tệp riêng (máy tắt âm thanh không tải gì).
    if (state.enabled === true && previous.enabled !== true) void refreshSoundOutput()
  })
  const offOutput = useSoundOutput.subscribe((state, previous) => {
    if (state.output !== previous.output) void preloadSounds()
  })
  // Đồng bộ xong có clip mới/đổi ⇒ giải mã sẵn.
  const offClips = useSoundClips.subscribe((state, previous) => {
    if (state.clips !== previous.clips) void preloadSounds()
  })
  return () => {
    offPrefs()
    offOutput()
    offClips()
  }
}
