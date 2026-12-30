import { Megaphone } from '@phosphor-icons/react'
import type { LabelGroup } from '../../api/labels'
import { Select } from '../../design-system/components'
import { Field } from '../customers/CustomerFormFields'
import { memberSourceOptions } from './labelsModel'

import './labels.css'

/** Một lựa chọn kèm chấm màu như ở phần thiết lập nhãn; nhãn chưa có màu thì chấm nét đứt để các dòng vẫn thẳng hàng. */
function SourceOption({ name, color }: { name: string; color: string }) {
  return (
    <span className="label-option">
      <span
        className={color ? 'label-swatch' : 'label-swatch label-swatch--none'}
        style={color ? { background: color } : undefined}
        aria-hidden="true"
      />
      {name}
    </span>
  )
}

type Props = {
  id: string
  group: LabelGroup
  /** `labelId` đang chọn; 0 = "Chưa rõ". */
  value: number
  onChange: (labelId: number) => void
  /** Thiếu quyền 21/22/223 hoặc đang lưu. */
  disabled?: boolean
  /** Giá trị đã lưu: khác `value` ⇒ tô ô chọn tới khi lưu (chỉ form sửa). */
  savedValue?: number
  hint?: string
}

/** Ô "Nguồn khách" dùng chung cho `CreateUserDialog` và `CustomerInspector`. Chỉ nhóm chọn một (MEMBER_SOURCE). */
export function MemberSourceField({ id, group, value, onChange, disabled, savedValue, hint }: Props) {
  const options = memberSourceOptions(group, value)
  return (
    <Field id={id} label="Nguồn khách" icon={<Megaphone size={18} weight="bold" aria-hidden="true" />} hint={hint}>
      <Select
        id={id}
        className="ds-select"
        value={value}
        disabled={disabled}
        dirty={savedValue !== undefined && savedValue !== value}
        aria-label="Nguồn khách"
        onChange={(event) => onChange(Number(event.target.value))}
      >
        <option value={0}>
          <SourceOption name="Chưa rõ" color="" />
        </option>
        {options.map((label) => (
          <option key={label.labelId} value={label.labelId}>
            <SourceOption name={label.name} color={label.color} />
          </option>
        ))}
      </Select>
    </Field>
  )
}
