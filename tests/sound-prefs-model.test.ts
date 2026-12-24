import assert from 'node:assert/strict'
import test from 'node:test'
import { SOUND_CUES } from '../src/features/sound/soundCues.ts'
import {
  clampVolume,
  DEFAULT_SOUND_PREFS,
  DEFAULT_SOUND_VOLUME,
  defaultPackId,
  initialSoundPrefs,
  isCueEnabled,
  migrateFromNotificationPrefs,
  normalizeSoundOutput,
  resolveEffectiveEnabled,
  resolvePackId,
  sanitizeSoundPrefs,
} from '../src/features/sound/soundPrefsModel.ts'
import type { SoundOutput } from '../src/features/sound/soundPrefsModel.ts'

type Enabled = boolean | null

function effective(enabled: Enabled, output: SoundOutput, fullShell: boolean) {
  return resolveEffectiveEnabled({ enabled, output, fullShell })
}

test('resolveEffectiveEnabled: bang 4.5 day du', () => {
  // output=server => im, bat ke enabled va bat ke loai client
  for (const fullShell of [true, false]) {
    for (const enabled of [true, false, null] as Enabled[]) {
      assert.equal(effective(enabled, 'server', fullShell), false, `server enabled=${enabled} full=${fullShell}`)
    }
  }
  // enabled=true + desktop/unknown => bat
  assert.equal(effective(true, 'desktop', false), true)
  assert.equal(effective(true, 'unknown', false), true)
  assert.equal(effective(true, 'unknown', true), true)
  // enabled=false => tat
  for (const output of ['desktop', 'unknown'] as SoundOutput[]) {
    assert.equal(effective(false, output, true), false)
    assert.equal(effective(false, output, false), false)
  }
  // enabled=null: chi bat khi desktop + full shell
  assert.equal(effective(null, 'desktop', true), true)
  assert.equal(effective(null, 'desktop', false), false)
  assert.equal(effective(null, 'unknown', true), false)
  assert.equal(effective(null, 'unknown', false), false)
})

test('normalizeSoundOutput: gia tri la / thieu => unknown', () => {
  assert.equal(normalizeSoundOutput('server'), 'server')
  assert.equal(normalizeSoundOutput('desktop'), 'desktop')
  for (const bad of ['', 'both', 'Server', undefined, null, 1, {}]) assert.equal(normalizeSoundOutput(bad), 'unknown')
})

test('goi mac dinh: mfc-classic o vo Electron, beep o noi khac; prefs.pack uu tien', () => {
  assert.equal(defaultPackId(true), 'mfc-classic')
  assert.equal(defaultPackId(false), 'beep')
  assert.equal(resolvePackId({ pack: null }, true), 'mfc-classic')
  assert.equal(resolvePackId({ pack: null }, false), 'beep')
  assert.equal(resolvePackId({ pack: 'chime' }, true), 'chime')
})

test('isCueEnabled: co ban bat, nang cao tat (S2/S6: login/shutdown/reserved_in_use nay ready, bat duoc)', () => {
  const cues = DEFAULT_SOUND_PREFS.cues
  for (const cue of ['chat', 'service_order', 'combo_order', 'service_debt'] as const) {
    assert.equal(isCueEnabled({ cues }, cue), true, cue)
  }
  for (const cue of ['booking', 'alert', 'reserved_in_use', 'login', 'shutdown'] as const) {
    assert.equal(isCueEnabled({ cues }, cue), false, cue)
    // Tick bat thi bat (khong con cue planned nao).
    assert.equal(isCueEnabled({ cues: { [cue]: true } }, cue), true, `${cue} bat`)
  }
})

test('isCueEnabled: tat tung cue; critical cua alert luon keu', () => {
  assert.equal(isCueEnabled({ cues: { chat: false } }, 'chat'), false)
  assert.equal(isCueEnabled({ cues: { alert: true } }, 'alert'), true)
  assert.equal(isCueEnabled({ cues: { alert: false } }, 'alert', 'normal'), false)
  assert.equal(isCueEnabled({ cues: { alert: false } }, 'alert', 'critical'), true)
  assert.equal(isCueEnabled({ cues: {} }, 'alert', 'critical'), true)
})

test('migrate: sound=true + enabled cu true/thieu + chua co khoa moi => enabled=true, pack=beep, volume=1', () => {
  for (const state of [{ enabled: true, sound: true }, { sound: true }]) {
    const raw = JSON.stringify({ state, version: 0 })
    const result = migrateFromNotificationPrefs(raw, false)
    assert.ok(result)
    assert.equal(result.enabled, true)
    assert.equal(result.pack, 'beep')
    assert.equal(result.volume, 1)
    assert.equal(result.bookingInfo, false)
    // Cue co nguon tu thong bao cu bat (ca booking/alert); planned + cue moi S2/S6 (login/shutdown/reserved_in_use) khong
    for (const def of SOUND_CUES) {
      if (def.availability === 'planned' || ['login', 'shutdown', 'reserved_in_use'].includes(def.id)) {
        assert.notEqual(result.cues[def.id], true, def.id)
      } else assert.equal(result.cues[def.id], true, def.id)
    }
  }
})

test('migrate: chap nhan dang khong boc {state}', () => {
  const result = migrateFromNotificationPrefs(JSON.stringify({ sound: true, enabled: true }), false)
  assert.equal(result?.enabled, true)
})

test('migrate: sound=true nhung enabled cu false => khong migrate (enabled=null)', () => {
  const raw = JSON.stringify({ state: { enabled: false, sound: true }, version: 0 })
  assert.equal(migrateFromNotificationPrefs(raw, false), null)
  assert.equal(initialSoundPrefs(raw, false).enabled, null)
})

test('migrate: da co khoa moi => khong de', () => {
  const raw = JSON.stringify({ state: { enabled: true, sound: true }, version: 0 })
  assert.equal(migrateFromNotificationPrefs(raw, true), null)
  assert.equal(initialSoundPrefs(raw, true).enabled, null)
})

test('migrate: sound=false / thieu / raw rong => enabled=null', () => {
  for (const raw of [
    JSON.stringify({ state: { enabled: true, sound: false }, version: 0 }),
    JSON.stringify({ state: { enabled: true }, version: 0 }),
    JSON.stringify({ state: {}, version: 0 }),
    '',
    null,
    undefined,
  ]) {
    assert.equal(migrateFromNotificationPrefs(raw, false), null)
    assert.equal(initialSoundPrefs(raw, false).enabled, null)
  }
})

test('migrate: raw hong (khong phai JSON / khong phai object) => enabled=null, khong nem loi', () => {
  for (const raw of ['{not json', 'null', '[]', '123', '"sound"', '{"state": 5}']) {
    assert.doesNotThrow(() => migrateFromNotificationPrefs(raw, false))
    assert.equal(migrateFromNotificationPrefs(raw, false), null, raw)
    assert.equal(initialSoundPrefs(raw, false).enabled, null, raw)
  }
})

test('initialSoundPrefs khong dung chung tham chieu voi DEFAULT', () => {
  const a = initialSoundPrefs(null, false)
  a.cues.chat = false
  a.voice.gender = 'male'
  assert.deepEqual(DEFAULT_SOUND_PREFS.cues, {})
  assert.equal(DEFAULT_SOUND_PREFS.voice.gender, 'female')
  assert.equal(DEFAULT_SOUND_PREFS.volume, DEFAULT_SOUND_VOLUME)
  assert.equal(DEFAULT_SOUND_PREFS.enabled, null)
})

test('sanitizeSoundPrefs: du lieu hong roi ve mac dinh, am luong duoc kep 0..1', () => {
  assert.deepEqual(sanitizeSoundPrefs(undefined), DEFAULT_SOUND_PREFS)
  assert.deepEqual(sanitizeSoundPrefs('xx'), DEFAULT_SOUND_PREFS)
  const cleaned = sanitizeSoundPrefs({
    enabled: 'yes',
    pack: '',
    volume: 9,
    cues: { chat: false, alert: 'x', khong_co: true },
    bookingInfo: 1,
    voice: { gender: 'male', region: 'south' },
  })
  assert.equal(cleaned.enabled, null)
  assert.equal(cleaned.pack, null)
  assert.equal(cleaned.volume, 1)
  assert.deepEqual(cleaned.cues, { chat: false })
  assert.equal(cleaned.bookingInfo, false)
  assert.deepEqual(cleaned.voice, { gender: 'male', region: 'south' })
  assert.equal(sanitizeSoundPrefs({ enabled: true, pack: 'chime', volume: 0 }).volume, 0)
})

test('clampVolume', () => {
  assert.equal(clampVolume(0.4), 0.4)
  assert.equal(clampVolume(-1), 0)
  assert.equal(clampVolume(2), 1)
  assert.equal(clampVolume(Number.NaN), DEFAULT_SOUND_VOLUME)
  assert.equal(clampVolume('1'), DEFAULT_SOUND_VOLUME)
})
