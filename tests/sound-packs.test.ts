import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { SOUND_CUE_IDS } from '../src/features/sound/soundCues.ts'
import {
  FALLBACK_MANIFESTS,
  FALLBACK_PACKS,
  parseManifest,
  parsePacksIndex,
  resolveClipChain,
} from '../src/features/sound/soundPacks.ts'
import type { PackManifest } from '../src/features/sound/soundPacks.ts'

const MANIFESTS = FALLBACK_MANIFESTS as Readonly<Record<string, PackManifest>>

test('chuoi tim tieng: clip goi -> chime -> bip', () => {
  assert.deepEqual(resolveClipChain('mfc-classic', 'chat', MANIFESTS, 'attention'), [
    { pack: 'mfc-classic', file: 'new_message.wav' },
    { pack: 'chime', file: 'message.wav' },
    { beep: 'attention' },
  ])
})

test('cue vang trong manifest goi => roi xuong chime, cue khac khong doi', () => {
  // mfc-classic khong co `alert` -> thang chime
  assert.deepEqual(resolveClipChain('mfc-classic', 'alert', MANIFESTS, 'urgent'), [
    { pack: 'chime', file: 'alert.wav' },
    { beep: 'urgent' },
  ])
  // cue khac cua cung goi van dung file cua goi
  assert.deepEqual(resolveClipChain('mfc-classic', 'service_debt', MANIFESTS, 'urgent')[0], {
    pack: 'mfc-classic',
    file: 'order_exit.wav',
  })
})

test('combo_order o mfc-classic dung order.wav (MFC hom nay cho combo keu order.wav)', () => {
  assert.deepEqual(resolveClipChain('mfc-classic', 'combo_order', MANIFESTS, 'attention')[0], {
    pack: 'mfc-classic',
    file: 'order.wav',
  })
})

test('goi chime: khong lap lai buoc chime hai lan', () => {
  assert.deepEqual(resolveClipChain('chime', 'login', MANIFESTS, 'attention'), [
    { pack: 'chime', file: 'station.wav' },
    { beep: 'attention' },
  ])
})

test('goi beep: chi co buoc bip dung severity (giu hanh vi cu)', () => {
  assert.deepEqual(resolveClipChain('beep', 'alert', MANIFESTS, 'attention'), [{ beep: 'attention' }])
  assert.deepEqual(resolveClipChain('beep', 'alert', MANIFESTS, 'urgent'), [{ beep: 'urgent' }])
  assert.deepEqual(resolveClipChain('beep', 'alert', MANIFESTS, 'critical'), [{ beep: 'critical' }])
})

test('goi la / chua co manifest => chime roi bip; khong co ca chime => chi bip', () => {
  assert.deepEqual(resolveClipChain('nu-bac', 'chat', MANIFESTS, 'attention'), [
    { pack: 'chime', file: 'message.wav' },
    { beep: 'attention' },
  ])
  assert.deepEqual(resolveClipChain('nu-bac', 'chat', {}, 'attention'), [{ beep: 'attention' }])
})

test('manifest thieu cue (them goi chua du cue khong phai sua code)', () => {
  const partial: Record<string, PackManifest> = {
    ...MANIFESTS,
    'nu-bac': { id: 'nu-bac', version: 1, cues: { chat: 'chat.ogg' } },
  }
  assert.deepEqual(resolveClipChain('nu-bac', 'chat', partial, 'attention')[0], { pack: 'nu-bac', file: 'chat.ogg' })
  assert.deepEqual(resolveClipChain('nu-bac', 'booking', partial, 'attention')[0], { pack: 'chime', file: 'order.wav' })
})

test('moi chuoi luon ket thuc bang buoc bip (khong bao gio im vi thieu file)', () => {
  for (const pack of ['beep', 'chime', 'mfc-classic', 'khong-co']) {
    for (const cue of SOUND_CUE_IDS) {
      const chain = resolveClipChain(pack, cue, MANIFESTS, 'attention')
      assert.ok('beep' in chain[chain.length - 1], `${pack}/${cue}`)
    }
  }
})

test('chime co du 9 cue', () => {
  for (const cue of SOUND_CUE_IDS) assert.ok(MANIFESTS.chime.cues[cue], cue)
})

test('parseManifest: hop le, bo cue la, chan duong dan thoat thu muc', () => {
  const ok = parseManifest({
    id: 'x',
    version: 2,
    cues: { chat: 'a.wav', cue_la: 'b.wav', alert: '../evil.wav', booking: 'sub/dir.wav', login: '', shutdown: 5 },
  })
  assert.deepEqual(ok, { id: 'x', version: 2, cues: { chat: 'a.wav' } })
  assert.equal(parseManifest({ id: 'x', cues: {} })?.version, 1)
})

test('parseManifest: HTML / hinh sai => null', () => {
  for (const raw of [undefined, null, '<!doctype html>', 5, [], {}, { id: '', cues: {} }, { id: 'x' }, { id: 'x', cues: [] }]) {
    assert.equal(parseManifest(raw), null)
  }
})

test('parsePacksIndex: hop le + loc muc hong + trung id', () => {
  const packs = parsePacksIndex([
    { id: 'beep', label: 'Bip cu', kind: 'builtin' },
    { id: 'beep', label: 'Trung', kind: 'builtin' },
    { id: 'nu-bac', label: 'Nu - Bac', kind: 'voice', gender: 'female', region: 'north' },
    { id: 'Bad Id', label: 'x', kind: 'file' },
    { id: 'x', label: 'x', kind: 'lạ' },
    { id: 'y', kind: 'file' },
    'rac',
  ])
  assert.deepEqual(packs, [
    { id: 'beep', label: 'Bip cu', kind: 'builtin' },
    { id: 'nu-bac', label: 'Nu - Bac', kind: 'voice', gender: 'female', region: 'north' },
  ])
})

test('parsePacksIndex: khong phai mang / khong co goi hop le => null', () => {
  for (const raw of [undefined, null, {}, '<html>', [], [{ id: '', label: 'x', kind: 'file' }]]) {
    assert.equal(parsePacksIndex(raw), null)
  }
})

// ----- Doi chieu danh sach viet cung voi `public/sounds/**` (neu da sinh) de luoi an toan khong lech file that -----
const SOUNDS_DIR = new URL('../public/sounds/', import.meta.url)

test('FALLBACK_PACKS khop public/sounds/packs.json', { skip: !existsSync(new URL('packs.json', SOUNDS_DIR)) }, () => {
  const parsed = parsePacksIndex(JSON.parse(readFileSync(new URL('packs.json', SOUNDS_DIR), 'utf8')))
  assert.deepEqual(parsed, [...FALLBACK_PACKS])
})

for (const pack of ['chime', 'mfc-classic']) {
  const manifestUrl = new URL(`${pack}/manifest.json`, SOUNDS_DIR)
  test(`FALLBACK_MANIFESTS.${pack} khop public/sounds/${pack}/manifest.json + file ton tai`, { skip: !existsSync(manifestUrl) }, () => {
    const parsed = parseManifest(JSON.parse(readFileSync(manifestUrl, 'utf8')))
    assert.deepEqual(parsed, MANIFESTS[pack])
    for (const file of new Set(Object.values(parsed?.cues ?? {}))) {
      assert.ok(existsSync(new URL(`${pack}/${file}`, SOUNDS_DIR)), `${pack}/${file} khong ton tai`)
    }
  })
}
