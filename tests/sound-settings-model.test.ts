import assert from 'node:assert/strict'
import test from 'node:test'
import { SOUND_CUES } from '../src/features/sound/soundCues.ts'
import { FALLBACK_PACKS } from '../src/features/sound/soundPacks.ts'
import type { PackInfo } from '../src/features/sound/soundPacks.ts'
import {
  cueNotes,
  cuesOfGroup,
  hasVoicePacks,
  isVoicePackId,
  masterSwitchOn,
  packDescription,
  plainPacks,
  voicePackFor,
  volumePercent,
} from '../src/features/sound/soundSettingsModel.ts'

const VOICES: PackInfo[] = [
  { id: 'voice-f-north', label: 'Nữ miền Bắc', kind: 'voice', gender: 'female', region: 'north' },
  { id: 'voice-m-north', label: 'Nam miền Bắc', kind: 'voice', gender: 'male', region: 'north' },
  { id: 'voice-m-south', label: 'Nam miền Nam', kind: 'voice', gender: 'male', region: 'south' },
]

test('hai nhom cue: 4 tieng co ban + 5 tieng nang cao, du 9 cue', () => {
  assert.equal(cuesOfGroup('basic').length, 4)
  assert.equal(cuesOfGroup('advanced').length, 5)
  assert.equal(cuesOfGroup('basic').length + cuesOfGroup('advanced').length, SOUND_CUES.length)
})

test('cong tac tong hien thi: da chon thi theo lua chon, chua chon thi theo mac dinh noi chay', () => {
  assert.equal(masterSwitchOn(true, 'server', false), true)
  assert.equal(masterSwitchOn(false, 'desktop', true), false)
  assert.equal(masterSwitchOn(null, 'desktop', true), true)
  assert.equal(masterSwitchOn(null, 'desktop', false), false)
  assert.equal(masterSwitchOn(null, 'server', true), false)
  assert.equal(masterSwitchOn(null, 'unknown', true), false)
})

test('ghi chu dong cue: planned, needsServer, alert, login/shutdown', () => {
  const byId = (id: string) => SOUND_CUES.find((def) => def.id === id)!
  assert.deepEqual(cueNotes(byId('chat')), [])
  assert.deepEqual(cueNotes(byId('combo_order')), ['Cần máy chủ bản mới hơn để phân biệt với đơn dịch vụ.'])
  assert.deepEqual(cueNotes(byId('alert')), ['Tin Nghiêm trọng luôn kêu.'])
  // S2/S6: reserved_in_use/login/shutdown da ready (khong con ghi chu "Chua hoat dong").
  assert.deepEqual(cueNotes(byId('reserved_in_use')), ['Máy này tự kiểm tra đơn đặt máy khi bật tiếng này.'])
  assert.deepEqual(cueNotes(byId('login')), ['Hay kêu ở tiệm đông.', 'Kêu cả khi nhân viên mở máy cho khách.'])
  assert.deepEqual(cueNotes(byId('shutdown')), ['Hay kêu ở tiệm đông.'])
  // Cue chua co nguon (planned) van duoc ghi chu.
  assert.ok(cueNotes({ id: 'login', availability: 'planned' }).includes('Chưa hoạt động ở bản này.'))
})

test('chi cac cue planned co ghi chu "Chua hoat dong"', () => {
  for (const def of SOUND_CUES) {
    assert.equal(cueNotes(def).includes('Chưa hoạt động ở bản này.'), def.availability === 'planned', def.id)
  }
})

test('goi giong chi hien khi packs.json co goi kind voice (S1 chua co => an)', () => {
  assert.equal(hasVoicePacks(FALLBACK_PACKS), false)
  assert.equal(plainPacks(FALLBACK_PACKS).length, 3)
  assert.equal(hasVoicePacks([...FALLBACK_PACKS, ...VOICES]), true)
  assert.equal(plainPacks([...FALLBACK_PACKS, ...VOICES]).length, 3)
  assert.equal(isVoicePackId([...FALLBACK_PACKS, ...VOICES], 'voice-m-south'), true)
  assert.equal(isVoicePackId([...FALLBACK_PACKS, ...VOICES], 'beep'), false)
})

test('ghep goi giong tu gioi tinh x mien; thieu to hop thi lay cung gioi tinh', () => {
  assert.equal(voicePackFor(VOICES, 'female', 'north')?.id, 'voice-f-north')
  assert.equal(voicePackFor(VOICES, 'male', 'south')?.id, 'voice-m-south')
  assert.equal(voicePackFor(VOICES, 'female', 'south')?.id, 'voice-f-north') // thiếu nữ miền Nam
  assert.equal(voicePackFor(FALLBACK_PACKS, 'female', 'north'), null)
})

test('mo ta goi da biet, goi la khong co mo ta; am luong ra phan tram da kep', () => {
  assert.ok(packDescription(FALLBACK_PACKS[0]))
  assert.equal(packDescription({ id: 'x', label: 'X', kind: 'file' }), undefined)
  assert.equal(volumePercent(0.7), 70)
  assert.equal(volumePercent(1.4), 100)
  assert.equal(volumePercent(-1), 0)
})
