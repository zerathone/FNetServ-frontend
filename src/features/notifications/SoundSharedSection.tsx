import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Play, SpeakerHigh, TrashSimple, UploadSimple } from '@phosphor-icons/react'
import { ApiError, isForbiddenError } from '../../api/client'
import { deleteSoundClip, putSoundClip, putSoundOutput, testSoundOnServer } from '../../api/sound'
import type { SoundOutputChoice } from '../../api/sound'
import { Button, ConfirmAction, IconButton, InlineAlert, RadioCards, StatusBadge } from '../../design-system/components'
import type { RadioCardOption } from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { refreshSoundOutput, useSoundOutput } from '../../store/soundOutput'
import { pushToast } from '../../store/toast'
import { ClipPrepError } from '../sound/soundClipPrep'
import { prepareClipFile } from '../sound/soundClipPrepBrowser'
import type { SoundCue } from '../sound/soundCues'
import { auditionCue } from '../sound/soundEngine'
import {
  describeSharedClipError,
  SERVER_CANNOT_PLAY_TEXT,
  SHARED_FOOTER_TEXT,
  SHARED_NON_ADMIN_TEXT,
  sharedCueRows,
} from '../sound/soundSharedModel'
import type { SharedClipAction } from '../sound/soundSharedModel'
import { getSharedAudioContext } from './notificationSound'

// task sound-web S7d — khối ADMIN "Âm thanh dùng chung (máy chủ)" nằm cuối thẻ "Âm thanh". Chỉ là lớp VẼ + gọi API:
// logic chuẩn bị tệp ở `sound/soundClipPrep.ts`, mô hình dòng/câu lỗi ở `sound/soundSharedModel.ts`, đồng bộ/phát ở engine S1+S7.
// Không-ADMIN: chỉ NGHE THỬ (máy chủ từ chối mọi thao tác ghi bằng "forbidden").

const ERROR_KEY_OUTPUT = '__output__'

function unlockAudio() {
  try {
    void getSharedAudioContext()?.resume().catch(() => undefined)
  } catch {
    // âm thanh chỉ là phụ trợ
  }
}

// task sound-web S7 fix: lấy `data.reason` / `data.field` từ `ApiError.details` (object hoặc chuỗi JSON); không đụng api/client.
function detailString(details: unknown, key: 'reason' | 'field'): string | undefined {
  let obj: unknown = details
  if (typeof obj === 'string') {
    try {
      obj = JSON.parse(obj)
    } catch {
      return undefined
    }
  }
  if (obj && typeof obj === 'object') {
    const value = (obj as Record<string, unknown>)[key]
    if (typeof value === 'string') return value
  }
  return undefined
}

function errorText(error: unknown, action: SharedClipAction): string {
  if (error instanceof ClipPrepError) return error.message
  if (error instanceof ApiError) {
    return describeSharedClipError(
      {
        message: error.message,
        code: error.code,
        reason: detailString(error.details, 'reason'),
        field: detailString(error.details, 'field'),
        httpStatus: error.httpStatus,
        forbidden: isForbiddenError(error),
      },
      action,
    )
  }
  return describeSharedClipError({ network: true }, action)
}

export function SoundSharedSection() {
  const isAdmin = useAuthStore((state) => state.isAdmin)
  const output = useSoundOutput((state) => state.output)
  const settings = useSoundOutput((state) => state.settings)
  const headingId = useId()
  const keepId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const pickCue = useRef<SoundCue | null>(null)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [keepOriginal, setKeepOriginal] = useState(false)
  const [deleteCue, setDeleteCue] = useState<SoundCue | null>(null)
  const [retrying, setRetrying] = useState(false)

  // Mở khối: đọc lại cấu hình NGAY (không dùng request cũ) để bảng luôn đúng với máy chủ.
  useEffect(() => {
    void refreshSoundOutput(true)
  }, [])

  const supportsClips = settings !== null && settings.clips !== undefined
  const serverCanPlay = settings?.serverCanPlay !== false
  const rows = useMemo(
    () => sharedCueRows(settings?.clips, output, serverCanPlay),
    [settings?.clips, output, serverCanPlay],
  )

  const setBusyKey = useCallback((key: string, value: boolean) => {
    setBusy((current) => ({ ...current, [key]: value }))
  }, [])
  const setErrorKey = useCallback((key: string, message: string | null) => {
    setErrors((current) => {
      const next = { ...current }
      if (message) next[key] = message
      else delete next[key]
      return next
    })
  }, [])

  const changeOutput = async (choice: string) => {
    if (!isAdmin || (choice !== 'server' && choice !== 'desktop') || choice === output) return
    setBusyKey(ERROR_KEY_OUTPUT, true)
    setErrorKey(ERROR_KEY_OUTPUT, null)
    try {
      await putSoundOutput(choice as SoundOutputChoice)
      pushToast(choice === 'server' ? 'Máy chủ sẽ phát âm thanh.' : 'Các máy fnet-desktop sẽ phát âm thanh.', 'success')
    } catch (error) {
      setErrorKey(ERROR_KEY_OUTPUT, errorText(error, 'output'))
    } finally {
      await refreshSoundOutput(true)
      setBusyKey(ERROR_KEY_OUTPUT, false)
    }
  }

  const startPick = (cue: SoundCue) => {
    pickCue.current = cue
    setErrorKey(cue, null)
    fileInput.current?.click()
  }

  const onFileChosen = async (files: FileList | null) => {
    const cue = pickCue.current
    const file = files?.[0]
    pickCue.current = null
    if (fileInput.current) fileInput.current.value = '' // cho phép chọn lại đúng tệp đó lần sau
    if (!cue || !file) return
    setBusyKey(cue, true)
    setErrorKey(cue, null)
    try {
      const prepared = await prepareClipFile(file, keepOriginal)
      await putSoundClip({
        cue,
        name: prepared.name.slice(0, 80),
        mime: prepared.mime,
        dataBase64: prepared.dataBase64,
        durationMs: prepared.durationMs,
        gainDb: prepared.gainDb,
      })
      pushToast('Đã lưu tệp âm thanh riêng.', 'success')
      await refreshSoundOutput(true)
    } catch (error) {
      setErrorKey(cue, errorText(error, 'upload'))
    } finally {
      setBusyKey(cue, false)
    }
  }

  const confirmDelete = async () => {
    const cue = deleteCue
    if (!cue) return
    setBusyKey(cue, true)
    setErrorKey(cue, null)
    try {
      await deleteSoundClip(cue)
      pushToast('Đã xóa tệp riêng, dùng lại âm mặc định.', 'success')
      await refreshSoundOutput(true)
      setDeleteCue(null)
    } catch (error) {
      setDeleteCue(null)
      setErrorKey(cue, errorText(error, 'delete'))
    } finally {
      setBusyKey(cue, false)
    }
  }

  const listen = (cue: SoundCue) => {
    unlockAudio()
    setErrorKey(cue, null)
    void auditionCue(cue).then((played) => {
      if (!played) setErrorKey(cue, 'Không nghe thử được trên máy này. Hãy bấm vào trang rồi thử lại.')
    })
  }

  const serverTest = async (cue: SoundCue) => {
    const key = `${cue}:test`
    setBusyKey(key, true)
    setErrorKey(cue, null)
    try {
      const result = await testSoundOnServer(cue)
      if (result?.queued === false) setErrorKey(cue, 'Máy chủ không phát thử được lúc này. Hãy thử lại sau.')
      else pushToast('Đã gửi lệnh phát thử tới máy chủ.', 'success')
    } catch (error) {
      setErrorKey(cue, errorText(error, 'test'))
    } finally {
      setBusyKey(key, false)
    }
  }

  const retry = async () => {
    setRetrying(true)
    try {
      await refreshSoundOutput(true)
    } finally {
      setRetrying(false)
    }
  }

  const outputOptions: RadioCardOption<string>[] = [
    {
      value: 'server',
      label: 'Máy chủ',
      description: serverCanPlay ? 'Máy cài FNet Server phát bằng loa của nó.' : SERVER_CANNOT_PLAY_TEXT,
      disabled: !serverCanPlay,
      title: serverCanPlay ? undefined : SERVER_CANNOT_PLAY_TEXT,
    },
    { value: 'desktop', label: 'Các máy fnet-desktop', description: 'Mỗi máy fnet-desktop tự phát, máy chủ im lặng.' },
  ]
  const outputValue = output === 'server' || output === 'desktop' ? output : ''
  const outputBusy = busy[ERROR_KEY_OUTPUT] === true

  return (
    <section className="sound-card__section sound-shared" id="setting-sound-shared" aria-labelledby={headingId}>
      <div className="sound-shared__head">
        <h3 className="sound-card__title" id={headingId}>
          Âm thanh dùng chung (máy chủ)
        </h3>
        <StatusBadge tone={isAdmin ? 'info' : 'neutral'}>{isAdmin ? 'Quản trị viên' : 'Chỉ nghe thử'}</StatusBadge>
      </div>

      {!isAdmin ? <InlineAlert tone="info">{SHARED_NON_ADMIN_TEXT}</InlineAlert> : null}
      {settings === null ? (
        <InlineAlert tone="warning">
          <span className="sound-shared__inline">
            Chưa đọc được cấu hình âm thanh từ máy chủ.
            <Button type="button" variant="secondary" loading={retrying} onClick={() => void retry()}>
              Thử lại
            </Button>
          </span>
        </InlineAlert>
      ) : null}
      {settings !== null && !supportsClips ? (
        <InlineAlert tone="warning">Máy chủ chưa hỗ trợ tệp âm thanh riêng. Hãy cập nhật máy chủ để dùng tính năng này.</InlineAlert>
      ) : null}

      <div className="sound-shared__block">
        <h4 className="sound-shared__subtitle">Nơi phát</h4>
        <RadioCards<string>
          ariaLabel="Chọn nơi phát âm thanh"
          value={outputValue}
          options={outputOptions}
          disabled={!isAdmin || outputBusy || settings === null}
          onChange={(choice) => void changeOutput(choice)}
        />
        {errors[ERROR_KEY_OUTPUT] ? (
          <p className="sound-shared__error" role="alert">
            {errors[ERROR_KEY_OUTPUT]}
          </p>
        ) : null}
      </div>

      <div className="sound-shared__block">
        <h4 className="sound-shared__subtitle">Âm thanh từng tín hiệu</h4>
        {isAdmin ? (
          <label className="sound-card__sub" htmlFor={keepId}>
            <input
              id={keepId}
              type="checkbox"
              checked={keepOriginal}
              onChange={(event) => setKeepOriginal(event.target.checked)}
            />
            <span>Giữ nguyên độ to gốc (không tự cân độ to)</span>
          </label>
        ) : null}
        <p className="sound-card__note">Tệp tối đa 2 MB và dài tối đa 8 giây (WAV, MP3, OGG…). Tệp được đổi sang WAV nhẹ trước khi gửi.</p>

        <ul className="sound-shared__list">
          {rows.map((row) => {
            const rowBusy = busy[row.cue] === true
            const testBusy = busy[`${row.cue}:test`] === true
            const error = errors[row.cue]
            return (
              <li key={row.cue} className={`sound-shared__row${row.dimmed ? ' is-dimmed' : ''}`}>
                <span className="sound-shared__copy">
                  <strong>{row.label}</strong>
                  <small className={row.kind === 'custom' ? 'is-custom' : undefined}>{row.statusText}</small>
                  {row.note ? <small>{row.note}</small> : null}
                </span>
                <span className="sound-shared__actions">
                  <IconButton
                    label={`Nghe thử tiếng: ${row.label}`}
                    icon={<Play size={16} weight="fill" />}
                    disabled={rowBusy}
                    onClick={() => listen(row.cue)}
                  />
                  {isAdmin ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        icon={<UploadSimple size={18} weight="bold" />}
                        loading={rowBusy}
                        disabled={!supportsClips}
                        aria-label={`Chọn tệp âm thanh cho: ${row.label}`}
                        onClick={() => startPick(row.cue)}
                      >
                        Chọn tệp…
                      </Button>
                      <IconButton
                        label={`Xóa tệp riêng của: ${row.label}`}
                        icon={<TrashSimple size={16} weight="bold" />}
                        variant="danger-outline"
                        disabled={row.kind !== 'custom' || rowBusy}
                        onClick={() => setDeleteCue(row.cue)}
                      />
                      {row.canServerTest ? (
                        <Button
                          type="button"
                          variant="ghost"
                          icon={<SpeakerHigh size={18} weight="bold" />}
                          loading={testBusy}
                          aria-label={`Phát thử ở máy chủ: ${row.label}`}
                          onClick={() => void serverTest(row.cue)}
                        >
                          Phát thử ở máy chủ
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </span>
                {error ? (
                  <p className="sound-shared__error" role="alert">
                    {error}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.aac,.flac"
        className="sound-shared__file"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void onFileChosen(event.target.files)}
      />

      <p className="sound-card__note">{SHARED_FOOTER_TEXT}</p>

      <ConfirmAction
        open={deleteCue !== null}
        title="Xóa tệp âm thanh riêng"
        description={deleteCue ? rows.find((row) => row.cue === deleteCue)?.label : undefined}
        confirmLabel="Xác nhận xóa"
        danger
        pending={deleteCue !== null && busy[deleteCue] === true}
        onCancel={() => setDeleteCue(null)}
        onConfirm={() => void confirmDelete()}
      >
        <InlineAlert tone="warning">Sau khi xóa, tín hiệu này dùng lại âm mặc định của gói đang chọn trên mọi máy.</InlineAlert>
      </ConfirmAction>
    </section>
  )
}
