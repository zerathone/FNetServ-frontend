import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Play, SpeakerHigh, SpeakerLow, SpeakerSlash } from '@phosphor-icons/react'
import { IconButton, InlineAlert, RadioCards, Segmented, StatusBadge, Switch, Button } from '../../design-system/components'
import type { RadioCardOption, SegmentedOption } from '../../design-system/components'
import { isFullShell } from '../../shell/fnetShell'
import { useSoundOutput, refreshSoundOutput } from '../../store/soundOutput'
import { useSoundPrefs } from '../../store/soundPrefs'
import type { SoundCue } from '../sound/soundCues'
import { getPackCatalog, loadPackCatalog, preloadSounds, previewCue } from '../sound/soundEngine'
import type { PackInfo } from '../sound/soundPacks'
import { isCueEnabled, resolveEffectiveEnabled, resolvePackId } from '../sound/soundPrefsModel'
import type { SoundVoiceGender, SoundVoiceRegion } from '../sound/soundPrefsModel'
import {
  CUE_GROUP_TITLE,
  cueLabel,
  cueNotes,
  cuesOfGroup,
  hasVoicePacks,
  isVoicePackId,
  masterSwitchOn,
  packDescription,
  plainPacks,
  VOICE_CHOICE,
  voicePackFor,
  volumePercent,
} from '../sound/soundSettingsModel'
import { getSharedAudioContext } from './notificationSound'
import { SettingsCard } from './SettingsCard'
import { SoundSharedSection } from './SoundSharedSection'

// task sound-web S3 — thẻ "Âm thanh" của /notification-settings. Chỉ là lớp VẼ: bật/tắt, gói, âm lượng, từng cue đều đi qua store
// `soundPrefs` + engine của S1 (`previewCue`, `resolveEffectiveEnabled`). Mô hình hiển thị thuần nằm ở `sound/soundSettingsModel.ts`.

const VOLUME_PREVIEW_DEBOUNCE_MS = 350

const GENDER_OPTIONS: readonly SegmentedOption<SoundVoiceGender>[] = [
  { value: 'female', label: 'Nữ' },
  { value: 'male', label: 'Nam' },
]
const REGION_OPTIONS: readonly SegmentedOption<SoundVoiceRegion>[] = [
  { value: 'north', label: 'Miền Bắc' },
  { value: 'south', label: 'Miền Nam' },
]

/** Bấm vào trang là cách duy nhất để trình duyệt cho phát: gọi `resume()` ngay trong thao tác của người dùng. */
function unlockAudio() {
  try {
    void getSharedAudioContext()?.resume().catch(() => undefined)
  } catch {
    // âm thanh chỉ là phụ trợ
  }
}

export function SoundSettingsCard() {
  const prefs = useSoundPrefs()
  const output = useSoundOutput((state) => state.output)
  const [expanded, setExpanded] = useState(true)
  const [catalog, setCatalog] = useState<readonly PackInfo[]>(() => getPackCatalog())
  const [blocked, setBlocked] = useState(false)
  const volumeTimer = useRef<number | null>(null)
  const volumeId = useId()
  const fullShell = isFullShell()

  const effective = resolveEffectiveEnabled({ enabled: prefs.enabled, output, fullShell })
  const switchOn = masterSwitchOn(prefs.enabled, output, fullShell)
  // Chưa bật (hoặc đang tắt) ⇒ khoá mọi tuỳ chỉnh nhưng GIỮ lựa chọn cũ; máy chủ đang phát ⇒ chỉ khoá phát/nghe thử.
  const locked = !switchOn
  const previewLocked = !effective
  const packId = resolvePackId(prefs, fullShell)
  const packLabel = catalog.find((pack) => pack.id === packId)?.label ?? packId
  const percent = volumePercent(prefs.volume)

  // Mở thẻ: đọc lại nơi phát từ máy chủ, nạp danh sách gói, nạp trước file âm của gói đang chọn.
  useEffect(() => {
    let cancelled = false
    void refreshSoundOutput()
    void loadPackCatalog().then((loaded) => {
      if (!cancelled) setCatalog([...loaded])
    })
    void preloadSounds()
    return () => {
      cancelled = true
    }
  }, [])

  // Trình duyệt thường: theo dõi trạng thái AudioContext để hiện dòng hướng dẫn khi bị chặn tự phát.
  useEffect(() => {
    if (!effective || fullShell) {
      setBlocked(false)
      return
    }
    const context = getSharedAudioContext()
    if (!context) return
    const sync = () => setBlocked(context.state !== 'running')
    sync()
    context.addEventListener('statechange', sync)
    return () => context.removeEventListener('statechange', sync)
  }, [effective, fullShell])

  useEffect(
    () => () => {
      if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current)
    },
    [],
  )

  const preview = useCallback((cue: SoundCue) => {
    void previewCue(cue).then(() => {
      if (!isFullShell()) {
        const context = getSharedAudioContext()
        setBlocked(context ? context.state !== 'running' : false)
      }
    })
  }, [])

  const choosePack = (id: string | null) => {
    if (!id) return
    prefs.setPack(id)
    preview('chat') // đổi gói ⇒ phát một lần câu mẫu
  }

  const onPackChoice = (choice: string) => {
    if (choice === VOICE_CHOICE) {
      choosePack(voicePackFor(catalog, prefs.voice.gender, prefs.voice.region)?.id ?? null)
      return
    }
    choosePack(choice)
  }

  const onVoiceChange = (next: { gender?: SoundVoiceGender; region?: SoundVoiceRegion }) => {
    const gender = next.gender ?? prefs.voice.gender
    const region = next.region ?? prefs.voice.region
    prefs.setVoice({ gender, region })
    choosePack(voicePackFor(catalog, gender, region)?.id ?? null)
  }

  const onVolumeChange = (value: number) => {
    prefs.setVolume(value / 100)
    // Kéo thanh trượt bắn nhiều sự kiện: chờ dừng tay rồi mới phát câu mẫu một lần.
    if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current)
    volumeTimer.current = window.setTimeout(() => {
      volumeTimer.current = null
      preview('chat')
    }, VOLUME_PREVIEW_DEBOUNCE_MS)
  }

  const onMasterChange = (value: boolean) => {
    prefs.setEnabled(value) // luôn ghi giá trị tường minh true/false
    if (value) unlockAudio()
  }

  const packOptions: RadioCardOption<string>[] = plainPacks(catalog).map((pack) => ({
    value: pack.id,
    label: pack.label,
    description: packDescription(pack),
  }))
  const voiceAvailable = hasVoicePacks(catalog)
  if (voiceAvailable) packOptions.push({ value: VOICE_CHOICE, label: 'Giọng nói', description: 'Đọc to nội dung tin báo.' })
  const packChoice = voiceAvailable && isVoicePackId(catalog, packId) ? VOICE_CHOICE : packId

  const statusBadge =
    output === 'server' ? (
      <StatusBadge tone="info">Máy chủ phát</StatusBadge>
    ) : effective ? (
      <StatusBadge tone="success">Đang bật</StatusBadge>
    ) : (
      <StatusBadge tone="neutral">Đang tắt</StatusBadge>
    )
  const hint =
    output === 'server'
      ? 'Máy chủ đang phát âm thanh, máy này tạm im lặng'
      : effective
        ? `Gói ${packLabel}, âm lượng ${percent}%`
        : 'Tiếng báo khi có tin mới trên máy này'

  return (
    <SettingsCard
      icon={effective ? <SpeakerHigh size={24} weight="duotone" /> : <SpeakerSlash size={24} weight="duotone" />}
      title="Âm thanh"
      hint={hint}
      badge={statusBadge}
      dimmed={locked}
      expanded={expanded}
      onToggleExpanded={() => setExpanded((value) => !value)}
      control={<Switch aria-label="Bật hoặc tắt âm thanh trên máy này" checked={switchOn} onCheckedChange={onMasterChange} />}
    >
      <div className="sound-card">
        {output === 'server' || locked || (blocked && effective && !fullShell) ? (
          <div className="sound-card__notices">
            {output === 'server' ? (
              <InlineAlert tone="info" icon={<SpeakerSlash size={18} weight="bold" />}>
                Máy chủ đang phát âm thanh. Máy này tạm im lặng.
              </InlineAlert>
            ) : null}
            {locked && output !== 'server' ? (
              <InlineAlert tone="warning">Tắt âm thanh sẽ không còn tiếng báo khi mất tiền.</InlineAlert>
            ) : null}
            {blocked && effective && !fullShell ? (
              <p className="sound-card__note">Trình duyệt chỉ cho phát sau khi bạn bấm vào trang.</p>
            ) : null}
          </div>
        ) : null}

        <section className="sound-card__section" aria-labelledby={`${volumeId}-pack`}>
          <h3 className="sound-card__title" id={`${volumeId}-pack`}>
            Kiểu âm thanh
          </h3>
          <RadioCards<string>
            ariaLabel="Chọn kiểu âm thanh"
            value={packChoice}
            options={packOptions}
            disabled={locked}
            onChange={onPackChoice}
          />
          {/* Chỉ hiện khi packs.json có gói kind:'voice' (S5). */}
          {voiceAvailable && packChoice === VOICE_CHOICE ? (
            <div className="sound-card__voice">
              <Segmented<SoundVoiceGender>
                ariaLabel="Giới tính giọng nói"
                value={prefs.voice.gender}
                options={GENDER_OPTIONS}
                disabled={locked}
                onChange={(gender) => onVoiceChange({ gender })}
              />
              <Segmented<SoundVoiceRegion>
                ariaLabel="Giọng theo miền"
                value={prefs.voice.region}
                options={REGION_OPTIONS}
                disabled={locked}
                onChange={(region) => onVoiceChange({ region })}
              />
            </div>
          ) : null}
        </section>

        <section className="sound-card__section">
          <label className="sound-card__title" htmlFor={volumeId}>
            Âm lượng
          </label>
          <div className="sound-card__volume">
            <SpeakerLow size={20} weight="bold" aria-hidden="true" />
            <input
              id={volumeId}
              className="sound-card__slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={percent}
              disabled={locked}
              aria-valuetext={`${percent} phần trăm`}
              onChange={(event) => onVolumeChange(Number(event.target.value))}
            />
            <SpeakerHigh size={20} weight="bold" aria-hidden="true" />
            <output className="sound-card__percent" htmlFor={volumeId}>
              {percent}%
            </output>
            <Button
              type="button"
              variant="secondary"
              icon={<Play size={16} weight="fill" />}
              disabled={previewLocked}
              onClick={() => preview('chat')}
            >
              Nghe thử
            </Button>
          </div>
        </section>

        {(['basic', 'advanced'] as const).map((group) => (
          <section className="sound-card__group" key={group}>
            <h3 className="sound-card__group-title">{CUE_GROUP_TITLE[group]}</h3>
            <ul className={`notif-settings-list sound-card__list${locked ? ' is-locked' : ''}`}>
              {cuesOfGroup(group).map((def) => {
                const planned = def.availability === 'planned'
                const cueOn = !planned && isCueEnabled(prefs, def.id)
                const notes = cueNotes(def)
                return (
                  <li key={def.id} className={`sound-card__row${planned ? ' is-planned' : ''}`}>
                    <span className="sound-card__row-copy">
                      <strong>{def.label}</strong>
                      {notes.length > 0 ? <small>{notes.join(' ')}</small> : null}
                    </span>
                    <IconButton
                      label={`Nghe thử tiếng: ${cueLabel(def.id)}`}
                      icon={<Play size={16} weight="fill" />}
                      disabled={planned || previewLocked}
                      onClick={() => preview(def.id)}
                    />
                    <Switch
                      aria-label={`Bật hoặc tắt tiếng: ${def.label}`}
                      checked={cueOn}
                      disabled={locked || planned}
                      onCheckedChange={(value) => prefs.setCue(def.id, value)}
                    />
                    {def.id === 'booking' ? (
                      <label className="sound-card__sub">
                        <input
                          type="checkbox"
                          checked={prefs.bookingInfo}
                          disabled={locked || !cueOn}
                          onChange={(event) => prefs.setBookingInfo(event.target.checked)}
                        />
                        <span>Cả đơn đã xác nhận / đã huỷ</span>
                      </label>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}

        {/* task sound-web S7d: khối ADMIN âm thanh dùng chung (máy chủ) — cuối thân thẻ. */}
        <SoundSharedSection />
      </div>
    </SettingsCard>
  )
}
