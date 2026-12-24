import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowCounterClockwise,
  Bell,
  CalendarCheck,
  // CaretDown, // task sound-web S3: dùng trong ./SettingsCard.tsx
  ClipboardText,
  CurrencyCircleDollar,
  DesktopTower,
  PaperPlaneTilt,
  ShieldCheck,
} from '@phosphor-icons/react'
import { Button, InlineAlert, PageHeader, StatusBadge, Switch } from '../../design-system/components'
import { useAuthStore } from '../../store/auth'
import { useNotificationPrefs } from '../../store/notificationPrefs'
import { NotifyServerSection } from '../settings/NotifyServerSection'
import { pushToast } from '../../store/toast'
import {
  groupSummary,
  isGroupOn,
  isTypeOn,
  NOTIFICATION_GROUPS,
  SEVERITY_LABEL,
  severityBadgeTone,
  type NotificationGroupDef,
} from './notificationPrefsModel'
// import { playNotificationSound } from './notificationSound'
// task sound-web S3: tiếng đi qua engine mới (thẻ "Âm thanh"); SettingsCard tách ra file riêng để SoundSettingsCard dùng chung.
import { isSoundEffectivelyEnabled, previewCue } from '../sound/soundEngine'
import { useSoundPrefs } from '../../store/soundPrefs'
import { SettingsCard } from './SettingsCard'
import { SoundSettingsCard } from './SoundSettingsCard'
import './notification-settings.css'

const GROUP_ICON: Record<string, ReactNode> = {
  payment: <CurrencyCircleDollar size={24} weight="duotone" />,
  workstation: <DesktopTower size={24} weight="duotone" />,
  order: <ClipboardText size={24} weight="duotone" />,
  booking: <CalendarCheck size={24} weight="duotone" />,
  system: <ShieldCheck size={24} weight="duotone" />,
}

// task sound-web S3: SettingsCard chuyển sang ./SettingsCard.tsx (nguyên văn); bản cũ giữ dạng comment.
// function SettingsCard({
//   icon,
//   title,
//   hint,
//   badge,
//   control,
//   expanded,
//   onToggleExpanded,
//   dimmed = false,
//   children,
// }: { ... }) { ... }  — xem ./SettingsCard.tsx

function GroupCard({ group }: { group: NotificationGroupDef }) {
  const prefs = useNotificationPrefs()
  const [expanded, setExpanded] = useState(true)
  const groupOn = isGroupOn(prefs, group.id)
  const { on, total } = groupSummary(prefs, group)
  // Công tắc tổng tắt ⇒ cả khối mờ + không bấm được, nhưng KHÔNG xoá lựa chọn riêng của từng loại
  // (bật lại là về đúng trạng thái cũ, giống Windows).
  const locked = !prefs.enabled || !groupOn

  return (
    <SettingsCard
      icon={GROUP_ICON[group.id]}
      title={group.label}
      hint={group.hint}
      dimmed={!prefs.enabled}
      expanded={expanded}
      onToggleExpanded={() => setExpanded((value) => !value)}
      badge={
        <span className="notif-settings-card__count" title="Số loại đang bật / tổng số loại">
          {groupOn ? on : 0}/{total}
        </span>
      }
      control={
        <Switch
          aria-label={`Bật hoặc tắt cả nhóm ${group.label}`}
          checked={groupOn}
          disabled={!prefs.enabled}
          onCheckedChange={(value) => prefs.setGroup(group.id, value)}
        />
      }
    >
      <ul className={`notif-settings-list${locked ? ' is-locked' : ''}`}>
        {group.types.map((item) => (
          <li key={item.type}>
            <Switch
              label={item.label}
              description={
                <>
                  {item.hint}
                  <span className="notif-settings-list__levels">
                    {item.severities.map((severity) => (
                      <StatusBadge key={severity} tone={severityBadgeTone(severity)}>
                        {SEVERITY_LABEL[severity]}
                      </StatusBadge>
                    ))}
                  </span>
                </>
              }
              checked={isTypeOn(prefs, item.type)}
              disabled={locked}
              onCheckedChange={(value) => prefs.setType(item.type, value)}
            />
          </li>
        ))}
      </ul>
    </SettingsCard>
  )
}

export function NotificationSettingsPage() {
  const prefs = useNotificationPrefs()
  const [masterExpanded, setMasterExpanded] = useState(true)
  const isAdmin = useAuthStore((state) => state.isAdmin)
  // Đến từ tìm kiếm menu (?focus=notify-server): cuộn tới khối thông báo trên máy chủ + nháy sáng.
  const [searchParams] = useSearchParams()
  const focusAnchor = searchParams.get('focus')

  useEffect(() => {
    if (!focusAnchor) return
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`setting-${focusAnchor}`)
      if (!target) return
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      target.classList.add('ops-flash')
      window.setTimeout(() => target.classList.remove('ops-flash'), 2200)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusAnchor])

  const soundPrefs = useSoundPrefs()

  const sendTest = () => {
    pushToast('Đây là thông báo thử — thông báo nổi đang hoạt động.', 'info')
    // if (prefs.sound) playNotificationSound('urgent')
    // task sound-web S3: tiếng thử chỉ phát khi âm thanh hiệu lực đang bật (công tắc tổng + nơi phát ở thẻ "Âm thanh").
    if (isSoundEffectivelyEnabled()) void previewCue('service_order')
  }

  const resetAll = () => {
    prefs.reset()
    soundPrefs.reset() // "Khôi phục mặc định" cũng đưa thẻ Âm thanh về mặc định
  }

  return (
    <section className="notif-settings-page">
      <PageHeader
        eyebrow="Thông báo"
        title="Thiết lập thông báo"
        description="Chọn loại tin nào được hiện thông báo nổi, và cài tiếng báo ở thẻ Âm thanh. Mọi lựa chọn áp dụng riêng cho máy này."
        actions={
          <Button
            type="button"
            variant="ghost"
            icon={<ArrowCounterClockwise size={18} weight="bold" />}
            onClick={resetAll}
          >
            Khôi phục mặc định
          </Button>
        }
      />

      <InlineAlert tone="info">
        Tắt một loại chỉ ẩn thông báo nổi — tin vẫn nằm đủ trong hộp thông báo (biểu tượng chuông) để
        không bỏ sót. Tiếng báo được cài riêng ở thẻ <strong>Âm thanh</strong>, không phụ thuộc thông
        báo nổi. Tin mức <strong>Nghiêm trọng</strong> (mất tiền, đã ghi một phần) luôn hiện, không
        tắt được.
      </InlineAlert>

      <SettingsCard
        icon={<Bell size={24} weight="duotone" />}
        title="Thông báo"
        hint="Hiện thông báo nổi khi có tin vận hành mới"
        expanded={masterExpanded}
        onToggleExpanded={() => setMasterExpanded((value) => !value)}
        control={
          <Switch
            aria-label="Bật hoặc tắt toàn bộ thông báo nổi"
            checked={prefs.enabled}
            onCheckedChange={prefs.setEnabled}
          />
        }
      >
        <div className="notif-settings-list">
          {/* task sound-web S3: Switch "Phát âm báo khi có tin mới" đã chuyển sang thẻ "Âm thanh" bên dưới
              (store cũ `prefs.sound` giữ nguyên, không còn ghi).
          <Switch
            label="Phát âm báo khi có tin mới"
            description="Từ mức Cần để ý trở lên; tin Thông tin không kêu. Trình duyệt chỉ cho phát sau khi bạn đã bấm vào trang."
            checked={prefs.sound}
            disabled={!prefs.enabled}
            onCheckedChange={prefs.setSound}
          /> */}
          <div className="notif-settings-list__test">
            <Button
              type="button"
              variant="secondary"
              icon={<PaperPlaneTilt size={18} weight="bold" />}
              onClick={sendTest}
            >
              Gửi thử
            </Button>
          </div>
        </div>
      </SettingsCard>

      {/* task sound-web S3: thẻ "Âm thanh" ngay dưới thẻ "Thông báo". */}
      <SoundSettingsCard />

      {NOTIFICATION_GROUPS.map((group) => (
        <GroupCard key={group.id} group={group} />
      ))}

      {/* Khối ADMIN riêng: cờ của cả máy chủ (task settings-opts), tách rõ với tùy chọn lưu ở trình duyệt phía trên. */}
      <div className="ops-notify-server">
        <NotifyServerSection isAdmin={isAdmin} />
      </div>
    </section>
  )
}
