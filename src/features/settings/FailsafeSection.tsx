import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ApiError } from '../../api/client'
import {
  getFailsafeRule,
  getFailsafeStatus,
  setFailsafeMaintenance,
  setFailsafeRule,
  type FailsafeStatus,
} from '../../api/failsafe'
import { Button, InlineAlert, Select, StateView, StatusBadge, changedClass } from '../../design-system/components'
import { pushToast } from '../../store/toast'
import { SettingsConfirmDialog } from './SettingsConfirmDialog'
import { OpsErrorState } from './SettingsOpsKit'
import {
  clientSupportText,
  failsafeEnableConsequences,
  failsafeErrorMessage,
  FAILSAFE_MAINT_DEFAULT_MINUTES,
  FAILSAFE_MAINT_OPTIONS,
  FAILSAFE_RULE_MAX_MINUTES,
  FAILSAFE_RULE_MIN_MINUTES,
  FAILSAFE_RULE_SUGGESTED,
  FAILSAFE_STATUS_POLL_MS,
  formatMaintCountdown,
  formatMinutesVi,
  isFailsafeRuleInDomain,
  keyStateInfo,
  maintenanceOutcome,
  normalizeFailsafeStatus,
  parseFailsafeRuleText,
  unsupportedClientCount,
  validateFailsafeRuleText,
} from './failsafeModel'

const RULE_KEY = ['failsafe', 'rule'] as const
const STATUS_KEY = ['failsafe', 'status'] as const
const CLIENT_RUNTIME_KEY = ['settings', 'client-runtime'] as const

const apiErrorText = (err: Error) => failsafeErrorMessage({ message: err.message, details: (err as ApiError).details })

/**
 * Cài đặt → Máy trạm → "Chống ngắt kết nối máy chủ" (task ws-failsafe, Track B1). CHỈ ADMIN thấy (máy chủ vẫn là nơi chặn).
 * Ba phần: (1) ô số phút của luật — ghi qua PUT /settings/client-runtime; (2) trạng thái (GET /failsafe/status, hỏi nhẹ
 * theo chu kỳ khi trang mở); (3) Bảo trì (POST /failsafe/maintenance) để tạm dừng luật khi cần tắt máy chủ lâu.
 */
export function FailsafeSection({ isAdmin }: { isAdmin: boolean }) {
  const queryClient = useQueryClient()
  const ruleInputId = useId()
  const ruleErrorId = useId()
  const ruleHintId = useId()
  const ruleApplyId = useId()
  const maintLabelId = useId()

  const ruleQuery = useQuery({ queryKey: RULE_KEY, queryFn: getFailsafeRule, retry: false, enabled: isAdmin })
  const statusQuery = useQuery({
    queryKey: STATUS_KEY,
    queryFn: async () => normalizeFailsafeStatus(await getFailsafeStatus()),
    retry: false,
    enabled: isAdmin,
    // Chỉ chạy khi trang đang mở; tab ẩn thì React Query tự dừng (refetchIntervalInBackground mặc định tắt).
    refetchInterval: FAILSAFE_STATUS_POLL_MS,
  })

  const [draft, setDraft] = useState<string | undefined>(undefined)
  const [serverError, setServerError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [maintMinutes, setMaintMinutes] = useState(String(FAILSAFE_MAINT_DEFAULT_MINUTES))

  const saved = ruleQuery.data
  const status = statusQuery.data
  const ruleText = draft ?? (saved === undefined ? '' : String(saved))
  const fieldError = draft === undefined ? null : validateFailsafeRuleText(draft)
  const parsed = draft === undefined ? null : parseFailsafeRuleText(draft)
  const dirty = draft !== undefined && parsed !== null && parsed !== saved

  const refreshAfterRuleChange = () => {
    void queryClient.invalidateQueries({ queryKey: STATUS_KEY })
    void queryClient.invalidateQueries({ queryKey: CLIENT_RUNTIME_KEY })
  }

  const ruleMutation = useMutation({
    mutationFn: setFailsafeRule,
    onSuccess: (value) => {
      queryClient.setQueryData(RULE_KEY, value)
      setDraft(undefined)
      setServerError('')
      setConfirmOpen(false)
      refreshAfterRuleChange()
      pushToast(
        value === 0
          ? 'Đã tắt tính năng chống ngắt kết nối máy chủ.'
          : `Đã bật: máy trạm đang có phiên sẽ tự khởi động lại nếu mất kết nối máy chủ quá ${value} phút.`,
        'success',
      )
    },
    onError: (err: Error) => {
      // 500 FAILSAFE_KEY_ERROR: máy chủ KHÔNG lưu và KHÔNG bật — giữ nguyên ô nhập để người dùng thử lại.
      const text = apiErrorText(err)
      setConfirmOpen(false)
      setServerError(text)
      pushToast(text, 'error')
    },
  })

  const maintMutation = useMutation({
    mutationFn: setFailsafeMaintenance,
    onSuccess: (result, minutes) => {
      queryClient.setQueryData<FailsafeStatus | undefined>(STATUS_KEY, (current) =>
        current ? { ...current, ruleMin: result.ruleMin, maintRemainingMin: result.maintRemainingMin } : current,
      )
      void queryClient.invalidateQueries({ queryKey: STATUS_KEY })
      const outcome = maintenanceOutcome(result, minutes)
      pushToast(outcome.message, outcome.tone === 'success' ? 'success' : 'info')
    },
    onError: (err: Error) => pushToast(apiErrorText(err), 'error'),
  })

  if (!isAdmin) return null

  const requestSave = (event: FormEvent) => {
    event.preventDefault()
    if (!dirty || fieldError || parsed === null || ruleMutation.isPending) return
    setServerError('')
    if (parsed > 0) {
      setConfirmOpen(true)
      return
    }
    ruleMutation.mutate(parsed)
  }

  const renderStatus = () => {
    if (statusQuery.isLoading) return <StateView title="Đang tải trạng thái" />
    // Chỉ coi là lỗi toàn khối khi CHƯA có dữ liệu; refetch nền lỗi thì giữ dữ liệu cũ (cảnh báo nằm ở `staleWarning`).
    if (!status) {
      return <OpsErrorState error={statusQuery.error} onRetry={() => void statusQuery.refetch()} />
    }
    const key = keyStateInfo(status.keyState)
    const unsupported = unsupportedClientCount(status.capableClients, status.totalClients)
    const supportTone = status.ruleMin > 0 && unsupported > 0 ? 'warning' : 'neutral'
    return (
      <div className="failsafe-status" role="group" aria-label="Trạng thái chống ngắt kết nối máy chủ">
        <div className="failsafe-status__item">
          <span className="failsafe-status__label">Máy trạm hỗ trợ</span>
          <span>
            <StatusBadge tone={supportTone}>{clientSupportText(status.capableClients, status.totalClients)}</StatusBadge>
          </span>
          <span className="ops-hint">
            Máy hỗ trợ là máy đang kết nối và cài phần mềm
            {status.minClientVersion ? ` từ phiên bản ${status.minClientVersion}` : ' đủ mới'} trở lên.
            {status.ruleMin > 0 && unsupported > 0
              ? ` ${unsupported} máy còn lại chưa cập nhật nên sẽ không tự khởi động lại.`
              : ''}
          </span>
        </div>
        <div className="failsafe-status__item">
          <span className="failsafe-status__label">Khóa định danh máy chủ</span>
          <span>
            <StatusBadge tone={key.tone}>{key.label}</StatusBadge>
          </span>
          <span className="ops-hint">{key.hint}</span>
        </div>
        <div className="failsafe-status__item">
          <span className="failsafe-status__label">Mã nhận dạng khóa</span>
          <code className="failsafe-kid">{status.kid || 'Chưa có'}</code>
          <span className="ops-hint">Mã nhận dạng ngắn của khóa, dùng để đối chiếu khi cần hỗ trợ.</span>
        </div>
      </div>
    )
  }

  const renderMaintenance = () => {
    if (!status) return null
    const countdown = formatMaintCountdown(status.maintRemainingMin)
    const ruleOff = status.ruleMin === 0
    const minutes = Number(maintMinutes)
    const busy = maintMutation.isPending
    return (
      <div className="failsafe-block" id="setting-failsafe-maintenance">
        <h3 className="failsafe-block__title">Bảo trì máy chủ</h3>
        <p className="ops-hint">
          {ruleOff
            ? 'Chưa bật tính năng, bảo trì chưa có tác dụng.'
            : `Muốn tắt hoặc dừng máy chủ lâu hơn ${status.ruleMin} phút, hãy bấm bảo trì trước: trong thời gian này máy trạm không tự khởi động lại. Nếu không, các máy đang chơi sẽ tự khởi động lại.`}
        </p>
        <div aria-live="polite">
          {countdown ? <StatusBadge tone="warning">{countdown}</StatusBadge> : <span className="ops-hint">Hiện không có bảo trì.</span>}
        </div>
        <div className="ops-field__row">
          <span className="ds-field__label" id={maintLabelId}>
            Thời gian bảo trì
          </span>
          <Select
            aria-labelledby={maintLabelId}
            value={maintMinutes}
            disabled={ruleOff || busy}
            onChange={(event: { target: { value: string } }) => setMaintMinutes(event.target.value)}
          >
            {FAILSAFE_MAINT_OPTIONS.map((value) => (
              <option key={value} value={String(value)}>
                {formatMinutesVi(value)}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            variant="primary"
            disabled={ruleOff || busy || !FAILSAFE_MAINT_OPTIONS.includes(minutes)}
            loading={busy && maintMutation.variables !== 0}
            onClick={() => maintMutation.mutate(minutes)}
          >
            {countdown ? 'Đặt lại thời gian bảo trì' : 'Bắt đầu bảo trì'}
          </Button>
          {countdown ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              loading={busy && maintMutation.variables === 0}
              onClick={() => maintMutation.mutate(0)}
            >
              Hủy bảo trì
            </Button>
          ) : null}
        </div>
        {countdown ? (
          <p className="ops-hint">Đặt lại sẽ tính từ bây giờ, không cộng dồn vào thời gian còn lại.</p>
        ) : null}
      </div>
    )
  }

  const savedOutOfDomain = saved !== undefined && !isFailsafeRuleInDomain(saved)

  return (
    <section id="setting-failsafe" className="settings-section">
      <header>
        <h2>Chống ngắt kết nối máy chủ</h2>
        <p>
          Khách cắt mạng hoặc chặn kết nối tới máy chủ tiền để thoát kiểm soát thì máy trạm tự khởi động lại. Chỉ áp dụng
          cho máy đang có phiên; không áp dụng cho máy đang chờ và tài khoản quản trị.
        </p>
      </header>
      {ruleQuery.isLoading ? (
        <StateView title="Đang tải cấu hình" />
      ) : saved === undefined ? (
        <OpsErrorState error={ruleQuery.error} onRetry={() => void ruleQuery.refetch()} />
      ) : (
        <>
          {ruleQuery.isError ? (
            <InlineAlert tone="warning">
              Không cập nhật được cấu hình mới nhất; đang hiển thị dữ liệu lần trước.{' '}
              <Button type="button" variant="secondary" onClick={() => void ruleQuery.refetch()}>
                Thử lại
              </Button>
            </InlineAlert>
          ) : null}
          {savedOutOfDomain ? (
            <InlineAlert tone="warning">
              Số phút đang lưu là {saved}, ngoài khoảng cho phép (0 hoặc {FAILSAFE_RULE_MIN_MINUTES} đến{' '}
              {FAILSAFE_RULE_MAX_MINUTES}). Hãy nhập lại giá trị hợp lệ nếu cần đổi.
            </InlineAlert>
          ) : null}
          {serverError ? <InlineAlert tone="danger">{serverError}</InlineAlert> : null}

          <form className="failsafe-rule" onSubmit={requestSave} noValidate>
            <div className="ops-field" id="setting-failsafe-rule">
              <label className="ds-field settings-short-field" htmlFor={ruleInputId}>
                <span className="ds-field__label">Tự khởi động lại máy trạm khi mất kết nối máy chủ (phút)</span>
              </label>
              <span className="ops-field__row">
                <input
                  id={ruleInputId}
                  className={`ds-input${changedClass(ruleText, String(saved))}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={ruleText}
                  disabled={ruleMutation.isPending}
                  aria-invalid={fieldError ? true : undefined}
                  aria-describedby={[fieldError ? ruleErrorId : '', ruleHintId, ruleApplyId].filter(Boolean).join(' ')}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    setServerError('')
                  }}
                />
                <span className="ops-field__unit">
                  phút (0 = tắt, hoặc {FAILSAFE_RULE_MIN_MINUTES} đến {FAILSAFE_RULE_MAX_MINUTES})
                </span>
                <Button type="submit" variant="primary" disabled={!dirty || fieldError !== null} loading={ruleMutation.isPending && !confirmOpen}>
                  Lưu cấu hình
                </Button>
              </span>
              {fieldError ? (
                <span id={ruleErrorId} className="ds-field__error" role="alert">
                  {fieldError}
                </span>
              ) : null}
              <p className="ops-hint" id={ruleHintId}>
                Gợi ý nên đặt {FAILSAFE_RULE_SUGGESTED} phút. Mặc định 0 là tắt. Máy trạm mất kết nối máy chủ quá số phút này
                sẽ tự khởi động lại.
              </p>
              <p className="ops-hint ops-hint--apply" id={ruleApplyId}>
                Máy trạm nhận ngay khi đang kết nối; máy kết nối lại sau sẽ nhận lúc vào lại.
              </p>
            </div>
          </form>

          <div className="failsafe-block">
            <h3 className="failsafe-block__title">Trạng thái</h3>
            {status && statusQuery.isError ? (
              <InlineAlert tone="warning">
                Không cập nhật được trạng thái mới nhất; trạng thái và bảo trì bên dưới đang hiển thị dữ liệu lần trước.{' '}
                <Button type="button" variant="secondary" onClick={() => void statusQuery.refetch()}>
                  Thử lại
                </Button>
              </InlineAlert>
            ) : null}
            {renderStatus()}
          </div>

          {renderMaintenance()}
        </>
      )}
      <SettingsConfirmDialog
        open={confirmOpen}
        title="Bật tự khởi động lại máy trạm khi mất kết nối máy chủ?"
        consequences={parsed !== null && parsed > 0 ? failsafeEnableConsequences(parsed) : []}
        confirmLabel="Xác nhận và bật"
        danger
        pending={ruleMutation.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          if (parsed !== null && parsed > 0) ruleMutation.mutate(parsed)
        }}
      />
    </section>
  )
}
