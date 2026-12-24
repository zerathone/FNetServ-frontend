import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createMemoryClipStore,
  effectiveClips,
  hydrateFromCache,
  parseServerClips,
  planClipSync,
  runClipSync,
  serverVersion,
} from '../src/features/sound/soundClipSync.ts'
import type { ClipDownloadResult, ClipStore, SyncDeps } from '../src/features/sound/soundClipSync.ts'
import type { SoundCue } from '../src/features/sound/soundCues.ts'

const SHA_A = 'a'.repeat(64)
const SHA_B = 'b'.repeat(64)
const SHA_C = 'c'.repeat(64)

function clipJson(cue: string, sha: string, extra: Record<string, unknown> = {}) {
  return { cue, name: `${cue}.wav`, ext: 'wav', sizeBytes: 100, durationMs: 800, gainDb: 0, sha256: sha, ...extra }
}

function bytes(text: string): ArrayBuffer {
  const view = new TextEncoder().encode(text)
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

/** `fetchClip` giả: bảng cue → kết quả; đếm số lần tải theo cue. */
function makeDeps(
  table: Partial<Record<SoundCue, ClipDownloadResult | Error>>,
  store: ClipStore = createMemoryClipStore(),
  withHash?: Record<string, string>,
): SyncDeps & { calls: SoundCue[] } {
  const calls: SoundCue[] = []
  return {
    calls,
    store,
    async fetchClip(cue) {
      calls.push(cue)
      const answer = table[cue] ?? { status: 'missing' as const }
      if (answer instanceof Error) throw answer
      return answer
    },
    sha256Hex: withHash ? async (buffer) => withHash[new TextDecoder().decode(buffer)] ?? 'ff'.repeat(32) : undefined,
  }
}

test('parseServerClips: vang => null (server cu), mang rong => [] (server co S8, khong clip)', () => {
  assert.equal(parseServerClips(undefined), null)
  assert.equal(parseServerClips('x'), null)
  assert.deepEqual(parseServerClips([]), [])
})

test('parseServerClips: bo phan tu sai hinh / cue la / sha sai, nhan message -> chat', () => {
  const parsed = parseServerClips([
    clipJson('chat', SHA_A),
    clipJson('message', SHA_B), // trùng cue sau khi chuẩn hoá ⇒ giữ bản đầu
    clipJson('khong-co', SHA_C),
    clipJson('booking', 'xyz'),
    null,
    clipJson('alert', SHA_C.toUpperCase()),
  ])
  assert.ok(parsed)
  assert.deepEqual(parsed.map((clip) => [clip.cue, clip.sha256]), [['chat', SHA_A], ['alert', SHA_C]])
})

test('serverVersion: uu tien version, roi rev, roi 0', () => {
  assert.equal(serverVersion({ version: 7, rev: 3 }), 7)
  assert.equal(serverVersion({ rev: 3 }), 3)
  assert.equal(serverVersion({}), 0)
})

test('version va bang sha giong cache, du byte => khong tai gi', async () => {
  const store = createMemoryClipStore()
  const deps = makeDeps({ chat: { status: 'ok', bytes: bytes('A'), sha256: SHA_A } }, store)
  const settings = { version: 1, clips: [clipJson('chat', SHA_A)] }
  const first = await runClipSync(settings, deps)
  assert.equal(first.kind, 'synced')
  assert.deepEqual(deps.calls, ['chat'])
  const again = await runClipSync(settings, deps)
  assert.equal(again.kind, 'synced')
  if (again.kind === 'synced') assert.equal(again.upToDate, true)
  assert.deepEqual(deps.calls, ['chat'], 'lan 2 khong tai lai')
})

test('version khac: chi tai clip co sha CHUA co trong kho', async () => {
  const store = createMemoryClipStore()
  const deps = makeDeps(
    {
      chat: { status: 'ok', bytes: bytes('A'), sha256: SHA_A },
      booking: { status: 'ok', bytes: bytes('B'), sha256: SHA_B },
    },
    store,
  )
  await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, deps)
  deps.calls.length = 0
  const outcome = await runClipSync({ version: 2, clips: [clipJson('chat', SHA_A), clipJson('booking', SHA_B)] }, deps)
  assert.deepEqual(deps.calls, ['booking'])
  assert.equal(outcome.kind === 'synced' && outcome.version, 2)
  assert.deepEqual(Object.keys(effectiveClips(await store.getIndex(), await store.listBlobShas())).sort(), ['booking', 'chat'])
})

test('clip bi thay (sha doi): tai ban moi, don blob cu', async () => {
  const store = createMemoryClipStore()
  const deps = makeDeps({ chat: { status: 'ok', bytes: bytes('A'), sha256: SHA_A } }, store)
  await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, deps)
  const next = makeDeps({ chat: { status: 'ok', bytes: bytes('B'), sha256: SHA_B } }, store)
  const outcome = await runClipSync({ version: 2, clips: [clipJson('chat', SHA_B)] }, next)
  assert.deepEqual(await store.listBlobShas(), [SHA_B])
  assert.equal(outcome.kind === 'synced' && outcome.removed.length, 1)
})

test('xoa het clip tren server (clips: []) => don het blob, khong clip nao hieu luc', async () => {
  const store = createMemoryClipStore()
  await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, makeDeps({ chat: { status: 'ok', bytes: bytes('A'), sha256: SHA_A } }, store))
  const outcome = await runClipSync({ version: 2, clips: [] }, makeDeps({}, store))
  assert.equal(outcome.kind, 'synced')
  assert.deepEqual(await store.listBlobShas(), [])
  assert.deepEqual(outcome.kind === 'synced' ? outcome.effective : null, {})
})

test('server cu khong co clips => skipped, cache NGUYEN VEN', async () => {
  const store = createMemoryClipStore()
  await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, makeDeps({ chat: { status: 'ok', bytes: bytes('A'), sha256: SHA_A } }, store))
  const deps = makeDeps({}, store)
  const outcome = await runClipSync({ output: 'server', rev: 5 } as never, deps)
  assert.deepEqual(outcome, { kind: 'skipped', reason: 'no_clips_support' })
  assert.deepEqual(deps.calls, [])
  assert.deepEqual(await store.listBlobShas(), [SHA_A])
  assert.equal((await store.getIndex())?.version, 1)
})

test('clip tai hong (missing / mang loi / sai bam): khong luu, cue khac khong bi anh huong', async () => {
  const store = createMemoryClipStore()
  const deps = makeDeps(
    {
      chat: { status: 'missing' },
      booking: new Error('network'),
      alert: { status: 'ok', bytes: bytes('<html>'), sha256: SHA_C }, // ETag khớp nhưng băm tự tính sai
      login: { status: 'ok', bytes: bytes('L'), sha256: SHA_A },
    },
    store,
    { '<html>': 'd'.repeat(64), L: SHA_A },
  )
  const outcome = await runClipSync(
    {
      version: 3,
      clips: [clipJson('chat', SHA_B), clipJson('booking', SHA_C), clipJson('alert', SHA_C), clipJson('login', SHA_A)],
    },
    deps,
  )
  assert.equal(outcome.kind, 'synced')
  if (outcome.kind !== 'synced') return
  assert.deepEqual(outcome.failed.sort(), ['alert', 'booking', 'chat'])
  assert.deepEqual(outcome.downloaded, ['login'])
  assert.deepEqual(Object.keys(outcome.effective), ['login'])
  assert.deepEqual(await store.listBlobShas(), [SHA_A])
  // lần đồng bộ sau thử lại đúng các clip hỏng (không "upToDate")
  const retry = makeDeps({}, store)
  const again = await runClipSync({ version: 3, clips: [clipJson('chat', SHA_B), clipJson('login', SHA_A)] }, retry)
  assert.deepEqual(retry.calls, ['chat'])
  assert.equal(again.kind === 'synced' && again.upToDate, false)
})

test('khong co sha256Hex: so ETag, ETag sai => khong luu', async () => {
  const store = createMemoryClipStore()
  const deps = makeDeps({ chat: { status: 'ok', bytes: bytes('X'), sha256: SHA_B } }, store)
  const outcome = await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, deps)
  assert.equal(outcome.kind === 'synced' && outcome.failed[0], 'chat')
  assert.deepEqual(await store.listBlobShas(), [])
})

test('kho (IndexedDB) loi => cache_error, khong nem', async () => {
  const broken: ClipStore = {
    async getIndex() {
      throw new Error('idb')
    },
    async setIndex() {
      throw new Error('idb')
    },
    async listBlobShas() {
      throw new Error('idb')
    },
    async getBlob() {
      throw new Error('idb')
    },
    async putBlob() {
      throw new Error('idb')
    },
    async deleteBlob() {
      throw new Error('idb')
    },
  }
  const outcome = await runClipSync({ version: 1, clips: [clipJson('chat', SHA_A)] }, makeDeps({}, broken))
  assert.deepEqual(outcome, { kind: 'cache_error', effective: {} })
  assert.deepEqual(await hydrateFromCache(broken), {})
})

test('hydrateFromCache: chi tinh clip co du byte trong kho', async () => {
  const store = createMemoryClipStore()
  await store.setIndex({
    version: 4,
    cues: {
      chat: { sha256: SHA_A, name: 'a', durationMs: 1, gainDb: 0, sizeBytes: 1 },
      booking: { sha256: SHA_B, name: 'b', durationMs: 1, gainDb: 0, sizeBytes: 1 },
    },
  })
  await store.putBlob(SHA_A, bytes('A'))
  assert.deepEqual(Object.keys(await hydrateFromCache(store)), ['chat'])
})

test('planClipSync: version giong nhung thieu byte => van phai tai', () => {
  const plan = planClipSync({
    version: 1,
    clips: parseServerClips([clipJson('chat', SHA_A)]) ?? [],
    cached: { version: 1, cues: { chat: { sha256: SHA_A, name: '', durationMs: 0, gainDb: 0, sizeBytes: 0 } } },
    blobShas: [],
  })
  assert.equal(plan.upToDate, false)
  assert.equal(plan.download.length, 1)
})
