import { createMemoryClipStore } from './soundClipSync'
import type { ClipIndex, ClipStore } from './soundClipSync'

// task sound-web S7a — kho cache tệp âm thanh riêng bằng IndexedDB THUẦN (không dependency). DB `fnet-sound-cache-v1`:
//   • store `blobs`: khoá = sha256 (hex), giá trị = ArrayBuffer (WAV);
//   • store `meta`:  khoá 'index', giá trị = { version, cues: { <cue>: {sha256,name,durationMs,gainDb,sizeBytes} } } của lần đồng bộ gần nhất.
// Không có IndexedDB (chế độ riêng tư…) hoặc mở DB lỗi ⇒ rơi về kho TRONG BỘ NHỚ (mất khi tải lại trang; engine vẫn chạy bằng gói đóng sẵn).

const DB_NAME = 'fnet-sound-cache-v1'
const BLOBS = 'blobs'
const META = 'meta'
const INDEX_KEY = 'index'

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1)
    open.onupgradeneeded = () => {
      const db = open.result
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS)
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error ?? new Error('IndexedDB open failed'))
    open.onblocked = () => reject(new Error('IndexedDB open blocked'))
  })
}

function createIndexedDbStore(): ClipStore {
  let dbPromise: Promise<IDBDatabase> | null = null
  const db = () => (dbPromise ??= openDb())
  return {
    async getIndex() {
      const database = await db()
      const value = await request(database.transaction(META, 'readonly').objectStore(META).get(INDEX_KEY))
      return (value as ClipIndex | undefined) ?? null
    },
    async setIndex(index) {
      const database = await db()
      const tx = database.transaction(META, 'readwrite')
      tx.objectStore(META).put(index, INDEX_KEY)
      await transactionDone(tx)
    },
    async listBlobShas() {
      const database = await db()
      const keys = await request(database.transaction(BLOBS, 'readonly').objectStore(BLOBS).getAllKeys())
      return keys.filter((key): key is string => typeof key === 'string')
    },
    async getBlob(sha256) {
      const database = await db()
      const value = await request(database.transaction(BLOBS, 'readonly').objectStore(BLOBS).get(sha256))
      return value instanceof ArrayBuffer ? value : null
    },
    async putBlob(sha256, bytes) {
      const database = await db()
      const tx = database.transaction(BLOBS, 'readwrite')
      tx.objectStore(BLOBS).put(bytes, sha256)
      await transactionDone(tx)
    },
    async deleteBlob(sha256) {
      const database = await db()
      const tx = database.transaction(BLOBS, 'readwrite')
      tx.objectStore(BLOBS).delete(sha256)
      await transactionDone(tx)
    },
  }
}

let sharedStore: ClipStore | null = null
let warned = false

/**
 * Kho dùng chung của cả ứng dụng. IndexedDB lỗi ở bất kỳ thao tác nào ⇒ chuyển hẳn sang kho bộ nhớ (+ `console.warn` MỘT dòng) —
 * không bao giờ làm hỏng luồng thông báo.
 */
export function getClipStore(): ClipStore {
  if (sharedStore) return sharedStore
  if (typeof indexedDB === 'undefined') {
    sharedStore = createMemoryClipStore()
    return sharedStore
  }
  const real = createIndexedDbStore()
  const memory = createMemoryClipStore()
  let useMemory = false
  const guard = async <T>(run: (store: ClipStore) => Promise<T>): Promise<T> => {
    if (!useMemory) {
      try {
        return await run(real)
      } catch (error) {
        useMemory = true
        if (!warned) {
          warned = true
          console.warn('[sound] IndexedDB loi -> cache am thanh chi luu trong bo nho', error)
        }
      }
    }
    return run(memory)
  }
  sharedStore = {
    getIndex: () => guard((s) => s.getIndex()),
    setIndex: (index) => guard((s) => s.setIndex(index)),
    listBlobShas: () => guard((s) => s.listBlobShas()),
    getBlob: (sha) => guard((s) => s.getBlob(sha)),
    putBlob: (sha, bytes) => guard((s) => s.putBlob(sha, bytes)),
    deleteBlob: (sha) => guard((s) => s.deleteBlob(sha)),
  }
  return sharedStore
}
