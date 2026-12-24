import assert from 'node:assert/strict'
import test from 'node:test'
import { SOUND_CUE_IDS } from '../src/features/sound/soundCues.ts'
import type { SoundCue } from '../src/features/sound/soundCues.ts'
import {
  FALLBACK_MANIFESTS,
  isBeepStep,
  isPackClipStep,
  isServerClipStep,
  resolveClipChain,
  walkChain,
} from '../src/features/sound/soundPacks.ts'
import type { ChainStep, PackManifest } from '../src/features/sound/soundPacks.ts'
import { resolveEffectiveEnabled } from '../src/features/sound/soundPrefsModel.ts'
import { sharedCueRows, describeSharedClipError, clipForCue } from '../src/features/sound/soundSharedModel.ts'

const MANIFESTS = FALLBACK_MANIFESTS as Readonly<Record<string, PackManifest>>
const SHA = 'a'.repeat(64)

test('co tep rieng cua server: chuoi = clip server -> goi dang chon -> chuong -> bip', () => {
  const chain = resolveClipChain('mfc-classic', 'chat', MANIFESTS, 'attention', { chat: { sha256: SHA } })
  assert.deepEqual(chain, [
    { server: 'chat', sha256: SHA },
    { pack: 'mfc-classic', file: 'new_message.wav' },
    { pack: 'chime', file: 'message.wav' },
    { beep: 'attention' },
  ])
})

test('khong co tep rieng (hoac khong truyen): chuoi giu y nhu truoc S7, voi moi goi va moi cue', () => {
  for (const pack of ['beep', 'chime', 'mfc-classic', 'khong-co-goi']) {
    for (const cue of SOUND_CUE_IDS) {
      const before = resolveClipChain(pack, cue, MANIFESTS, 'attention')
      assert.deepEqual(resolveClipChain(pack, cue, MANIFESTS, 'attention', undefined), before)
      assert.deepEqual(resolveClipChain(pack, cue, MANIFESTS, 'attention', {}), before)
      assert.ok(before.every((step) => !isServerClipStep(step)))
      assert.ok(isBeepStep(before[before.length - 1]), 'luon ket thuc bang bip')
    }
  }
})

test('tep rieng cua mot cue khong doi chuoi cua cue khac', () => {
  const clips: Partial<Record<SoundCue, { sha256: string }>> = { chat: { sha256: SHA } }
  for (const cue of SOUND_CUE_IDS) {
    if (cue === 'chat') continue
    assert.deepEqual(
      resolveClipChain('chime', cue, MANIFESTS, 'attention', clips),
      resolveClipChain('chime', cue, MANIFESTS, 'attention'),
    )
  }
})

test('goi beep + tep rieng: server -> bip (khong chuong)', () => {
  assert.deepEqual(resolveClipChain('beep', 'alert', MANIFESTS, 'urgent', { alert: { sha256: SHA } }), [
    { server: 'alert', sha256: SHA },
    { beep: 'urgent' },
  ])
})

test('clip server hong (khong giai ma duoc / thieu byte) => roi xuong goi, khong im', async () => {
  const chain = resolveClipChain('mfc-classic', 'chat', MANIFESTS, 'attention', { chat: { sha256: SHA } })
  const tried: ChainStep[] = []
  const played = await walkChain(chain, async (step) => {
    tried.push(step)
    if (isServerClipStep(step)) throw new Error('decodeAudioData')
    return true
  })
  assert.deepEqual(played, { pack: 'mfc-classic', file: 'new_message.wav' })
  assert.equal(tried.length, 2)
})

test('clip server va goi deu hong => roi xuong chuong, roi bip', async () => {
  const chain = resolveClipChain('mfc-classic', 'chat', MANIFESTS, 'attention', { chat: { sha256: SHA } })
  const viaChime = await walkChain(chain, (step) => (isServerClipStep(step) ? false : isPackClipStep(step) && step.pack === 'chime'))
  assert.deepEqual(viaChime, { pack: 'chime', file: 'message.wav' })
  const viaBeep = await walkChain(chain, (step) => isBeepStep(step))
  assert.deepEqual(viaBeep, { beep: 'attention' })
})

test('clip server phat duoc => dung ngay, khong phat them goi', async () => {
  const chain = resolveClipChain('chime', 'service_order', MANIFESTS, 'attention', { service_order: { sha256: SHA } })
  const tried: ChainStep[] = []
  const played = await walkChain(chain, (step) => {
    tried.push(step)
    return true
  })
  assert.deepEqual(played, { server: 'service_order', sha256: SHA })
  assert.equal(tried.length, 1)
})

test('output = server => web im (tep rieng khong lam web kem phat)', () => {
  assert.equal(resolveEffectiveEnabled({ enabled: true, output: 'server', fullShell: true }), false)
  assert.equal(resolveEffectiveEnabled({ enabled: null, output: 'unknown', fullShell: true }), false) // chưa chọn + chưa biết nơi phát
  assert.equal(resolveEffectiveEnabled({ enabled: true, output: 'desktop', fullShell: true }), true)
  assert.equal(resolveEffectiveEnabled({ enabled: false, output: 'desktop', fullShell: true }), false)
})

test('bang khoi ADMIN: 9 dong, Mac dinh / Tep rieng, reserved_in_use mo khi may chu phat', () => {
  const clips = [{ cue: 'chat', name: 'chuong-nha.wav', durationMs: 2400 }]
  const rows = sharedCueRows(clips, 'server', true)
  assert.equal(rows.length, 9)
  const chat = rows.find((row) => row.cue === 'chat')
  assert.equal(chat?.kind, 'custom')
  assert.equal(chat?.statusText, 'Tệp riêng: chuong-nha.wav · 2,4 giây')
  assert.equal(chat?.canServerTest, true)
  const booking = rows.find((row) => row.cue === 'booking')
  assert.equal(booking?.kind, 'default')
  assert.equal(booking?.statusText, 'Mặc định')
  const reserved = rows.find((row) => row.cue === 'reserved_in_use')
  assert.equal(reserved?.dimmed, true)
  assert.equal(reserved?.canServerTest, false)
  assert.equal(reserved?.note, 'Chỉ có khi phát tại máy fnet-desktop.')
  // máy chủ không phát được ⇒ không có "Phát thử ở máy chủ"; output desktop ⇒ không mờ
  assert.ok(sharedCueRows(clips, 'server', false).every((row) => !row.canServerTest))
  assert.ok(sharedCueRows(clips, 'desktop', true).every((row) => !row.dimmed && !row.canServerTest))
})

test('clipForCue chap nhan ten server message cho cue chat', () => {
  assert.equal(clipForCue([{ cue: 'message' }], 'chat')?.cue, 'message')
  assert.equal(clipForCue([{ cue: 'message' }], 'booking'), null)
  assert.equal(clipForCue(undefined, 'chat'), null)
})

test('cau loi API: forbidden / invalid_request / too_long / db_error / mang / 404', () => {
  assert.match(describeSharedClipError({ message: 'forbidden' }, 'upload'), /Chỉ quản trị viên/)
  assert.match(describeSharedClipError({ forbidden: true }, 'delete'), /Chỉ quản trị viên/)
  assert.match(describeSharedClipError({ code: 'invalid_request' }, 'upload'), /từ chối tệp này/)
  // task sound-web S7 fix: too_long = DUNG LƯỢNG (không nhắc 8 giây); quá 8 giây = invalid_request + reason.
  // assert.match(describeSharedClipError({ code: 'too_long' }, 'upload'), /8 giây/)
  const tooLong = describeSharedClipError({ code: 'too_long' }, 'upload')
  assert.match(tooLong, /quá lớn.*1 MB/)
  assert.doesNotMatch(tooLong, /8 giây/)
  assert.match(describeSharedClipError({ code: 'too_long' }, 'output'), /vượt giới hạn/)
  assert.match(describeSharedClipError({ code: 'io_error' }, 'upload'), /quyền ghi thư mục âm thanh/)
  const reasons: Array<[string, RegExp]> = [
    ['too_long_duration', /dài quá 8 giây/],
    ['sample_rate', /8\.000 đến 48\.000 Hz/],
    ['not_mono', /một kênh/],
    ['not_16bit', /16 bit/],
    ['not_pcm', /không nén/],
    ['empty', /không có dữ liệu/],
    ['base64', /mã hóa/],
    ['not_wav', /hỏng hoặc không đọc được/],
    ['fmt_inconsistent', /hỏng hoặc không đọc được/],
  ]
  for (const [reason, re] of reasons) {
    const text = describeSharedClipError({ code: 'invalid_request', reason }, 'upload')
    assert.match(text, re)
    assert.doesNotMatch(text, new RegExp(reason))
  }
  assert.match(describeSharedClipError({ code: 'invalid_request', field: 'mime' }, 'upload'), /âm thanh WAV/)
  assert.match(describeSharedClipError({ code: 'invalid_request', reason: 'lạ_xyz' }, 'upload'), /từ chối tệp này/)
  assert.match(describeSharedClipError({ code: 'invalid_request' }, 'upload'), /từ chối tệp này/)
  assert.match(describeSharedClipError({ code: 'db_error' }, 'upload'), /không ghi được/)
  assert.match(describeSharedClipError({ network: true }, 'test'), /kết nối/)
  assert.match(describeSharedClipError({ httpStatus: 404 }, 'upload'), /cập nhật máy chủ/)
  for (const text of [
    describeSharedClipError({ code: 'xyz_unknown' }, 'output'),
    describeSharedClipError({ code: 'invalid_request' }, 'upload'),
  ]) {
    assert.doesNotMatch(text, /invalid_request|xyz_unknown|undefined/)
  }
})
