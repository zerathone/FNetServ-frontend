import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Minus, Plus } from '@phosphor-icons/react'
import {
  getServiceToppings,
  type ServiceItem,
  type ServiceTopping,
  type ServiceToppingOption,
} from '../../api/services'
import { Button, InlineAlert, StateView, StatusBadge } from '../../design-system/components'
import { formatAmount, toppingTagState } from '../services/serviceStockEstimate'
import { formatVnd } from './orderPayModel'
import { QTY_MIN } from './orderQueueModel'
import { stockLimit, toppingLimit, type CartToppingLine } from './staffOrderModel'

type Props = {
  service: ServiceItem
  pending: boolean
  onBack: () => void
  onConfirm: (quantity: number, toppings: CartToppingLine[]) => void
}

type MergedOption = {
  serviceId: number
  name: string
  price: number
  isDefault: boolean
  isCountable: boolean
  maxQty: number
  limit: number
  soldOut: boolean
  low: boolean
  portions: number | null
  detail: string
}

export function StaffOrderToppingPicker({ service, pending, onBack, onConfirm }: Props) {
  const mainMax = Math.max(QTY_MIN, stockLimit(service))
  const [mainQty, setMainQty] = useState(QTY_MIN)
  const [selected, setSelected] = useState<Record<number, number>>({})
  const [initialized, setInitialized] = useState(false)

  const toppingsQuery = useQuery({
    queryKey: ['services', 'toppings', service.id],
    queryFn: () => getServiceToppings(service.id),
    staleTime: 60_000,
    retry: false,
  })

  const metaById = useMemo(
    () => new Map<number, ServiceTopping>((service.toppings ?? []).map((t) => [t.serviceId, t])),
    [service.toppings],
  )

  const selectType = toppingsQuery.data?.selectType ?? 'MULTI_SELECT'
  const unsupported = toppingsQuery.data?.supported === false

  const options = useMemo<MergedOption[]>(() => {
    const rawOptions: ServiceToppingOption[] =
      toppingsQuery.data?.supported && toppingsQuery.data.options.length > 0
        ? toppingsQuery.data.options
        : (service.toppings ?? []).map((t, index) => ({
            optionId: t.serviceId,
            name: t.name,
            priceModifier: t.price,
            isDefault: 0,
            isCountable: 1,
            maxQty: 99,
            sortOrder: index,
            zRecipe: 0,
            inventoryManagement: t.inventoryManagement,
            zMaterialId: t.zMaterialId,
            toppingQty: t.toppingQty,
          }))

    return rawOptions.map((opt) => {
      const meta = metaById.get(opt.optionId)
      const tag = meta ? toppingTagState(meta) : null
      const limit = meta ? toppingLimit(meta, opt.maxQty) : opt.maxQty > 0 ? opt.maxQty : 99
      const soldOut = limit < QTY_MIN || Boolean(tag?.inactive) || Boolean(tag?.out)
      return {
        serviceId: opt.optionId,
        name: opt.name,
        price: opt.priceModifier,
        isDefault: opt.isDefault === 1,
        isCountable: opt.isCountable === 1,
        maxQty: opt.maxQty > 0 ? opt.maxQty : 99,
        limit,
        soldOut,
        low: !soldOut && Boolean(tag?.low),
        portions: tag?.portions ?? null,
        detail: tag?.detail ?? opt.name,
      }
    })
  }, [toppingsQuery.data, service.toppings, metaById])

  useEffect(() => {
    if (initialized || toppingsQuery.isLoading) return
    const defaults: Record<number, number> = {}
    for (const opt of options) {
      if (!opt.isDefault || opt.soldOut) continue
      defaults[opt.serviceId] = 1
      if (selectType === 'SINGLE_SELECT') break
    }
    setSelected(defaults)
    setInitialized(true)
  }, [initialized, toppingsQuery.isLoading, options, selectType])

  const toggleOption = (opt: MergedOption) => {
    if (opt.soldOut || unsupported) return
    setSelected((current) => {
      const has = (current[opt.serviceId] ?? 0) > 0
      if (selectType === 'SINGLE_SELECT') {
        return has ? {} : { [opt.serviceId]: 1 }
      }
      const next = { ...current }
      if (has) delete next[opt.serviceId]
      else next[opt.serviceId] = 1
      return next
    })
  }

  const setOptionQty = (opt: MergedOption, nextQty: number) => {
    if (opt.soldOut || unsupported) return
    const clamped = Math.max(0, Math.min(opt.limit, Math.trunc(nextQty)))
    setSelected((current) => {
      const next = selectType === 'SINGLE_SELECT' ? {} : { ...current }
      if (clamped < 1) delete next[opt.serviceId]
      else next[opt.serviceId] = clamped
      return next
    })
  }

  const chosenToppings: CartToppingLine[] = options
    .filter((opt) => (selected[opt.serviceId] ?? 0) > 0 && !opt.soldOut)
    .map((opt) => ({
      serviceId: opt.serviceId,
      quantity: selected[opt.serviceId],
      name: opt.name,
      price: opt.price,
    }))

  const previewTotal =
    mainQty * service.price + chosenToppings.reduce((sum, t) => sum + t.quantity * (t.price ?? 0), 0)

  return (
    <div className="staff-order__picker">
      <div className="staff-order__picker-head">
        <Button
          type="button"
          variant="ghost"
          icon={<ArrowLeft size={16} weight="bold" aria-hidden="true" />}
          disabled={pending}
          onClick={onBack}
        >
          Danh mục
        </Button>
        <div className="staff-order__picker-title">
          <strong>{service.name}</strong>
          <small>{formatVnd(service.price)}{service.unit ? ` / ${service.unit}` : ''}</small>
        </div>
        <div className="order-qty" role="group" aria-label={`Số lượng ${service.name}`}>
          <button
            type="button"
            className="order-qty__btn"
            disabled={pending || mainQty <= QTY_MIN}
            aria-label="Giảm số lượng món"
            onClick={() => setMainQty((q) => Math.max(QTY_MIN, q - 1))}
          >
            <Minus size={14} weight="bold" aria-hidden="true" />
          </button>
          <input
            className="order-qty__input"
            inputMode="numeric"
            value={mainQty}
            aria-label="Số lượng món"
            disabled={pending}
            onChange={(event) => {
              const digits = event.target.value.replace(/\D/g, '')
              if (digits) setMainQty(Math.max(QTY_MIN, Math.min(mainMax, Number(digits))))
            }}
          />
          <button
            type="button"
            className="order-qty__btn"
            disabled={pending || mainQty >= mainMax}
            aria-label="Tăng số lượng món"
            onClick={() => setMainQty((q) => Math.min(mainMax, q + 1))}
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="staff-order__picker-sub">
        {unsupported
          ? 'Bán kèm chưa bật ở máy chủ — có thể thêm món chính.'
          : selectType === 'SINGLE_SELECT'
            ? 'Món bán kèm (chọn tối đa 1):'
            : 'Món bán kèm (chọn nhiều, số lượng tính cho cả dòng):'}
      </p>

      {toppingsQuery.isLoading ? (
        <StateView title="Đang tải món bán kèm…" />
      ) : unsupported ? (
        <InlineAlert tone="info">Máy chủ chưa bật tính năng bán kèm.</InlineAlert>
      ) : toppingsQuery.isError && options.length === 0 ? (
        <InlineAlert tone="warning">
          Không tải được cấu hình bán kèm — vẫn có thể thêm món không kèm topping.
        </InlineAlert>
      ) : (
        <div className="staff-order__picker-list" role={selectType === 'SINGLE_SELECT' ? 'radiogroup' : 'group'} aria-label="Danh sách món bán kèm">
          {options.map((opt) => {
            const qty = selected[opt.serviceId] ?? 0
            const checked = qty > 0 && !opt.soldOut
            return (
              <div
                key={opt.serviceId}
                className={`staff-order__picker-row${checked ? ' is-selected' : ''}${opt.soldOut ? ' is-disabled' : ''}`}
                title={opt.detail}
              >
                <label className="staff-order__picker-check">
                  <input
                    type={selectType === 'SINGLE_SELECT' ? 'radio' : 'checkbox'}
                    name={selectType === 'SINGLE_SELECT' ? `topping-${service.id}` : undefined}
                    checked={checked}
                    disabled={pending || opt.soldOut}
                    onChange={() => toggleOption(opt)}
                    onClick={() => {
                      if (selectType === 'SINGLE_SELECT' && checked) toggleOption(opt)
                    }}
                  />
                  <span className="staff-order__service-main">
                    <strong>{opt.name}</strong>
                    <small>
                      {opt.price > 0 ? `+${formatVnd(opt.price)}` : 'Miễn phí'}
                      {opt.portions !== null ? (
                        <>
                          {' · '}
                          <span
                            className={`staff-order__stock-text is-${opt.soldOut ? 'danger' : opt.low ? 'warning' : 'success'}`}
                          >
                            {`còn ~${formatAmount(opt.portions)} phần`}
                          </span>
                        </>
                      ) : null}
                    </small>
                  </span>
                </label>
                <div className="staff-order__picker-actions">
                  {opt.soldOut ? (
                    <StatusBadge tone="danger">Hết hàng</StatusBadge>
                  ) : (
                    <>
                      {opt.low ? <StatusBadge tone="warning">Sắp hết</StatusBadge> : null}
                      {checked && opt.isCountable ? (
                        <div className="order-qty" role="group" aria-label={`Số lượng ${opt.name}`}>
                          <button
                            type="button"
                            className="order-qty__btn"
                            disabled={pending || qty <= 1}
                            aria-label={`Giảm ${opt.name}`}
                            onClick={() => setOptionQty(opt, qty - 1)}
                          >
                            <Minus size={14} weight="bold" aria-hidden="true" />
                          </button>
                          <input
                            className="order-qty__input"
                            inputMode="numeric"
                            value={qty}
                            aria-label={`Số lượng ${opt.name}`}
                            disabled={pending}
                            onChange={(event) => {
                              const digits = event.target.value.replace(/\D/g, '')
                              if (digits) setOptionQty(opt, Number(digits))
                            }}
                          />
                          <button
                            type="button"
                            className="order-qty__btn"
                            disabled={pending || qty >= opt.limit}
                            aria-label={`Tăng ${opt.name}`}
                            onClick={() => setOptionQty(opt, qty + 1)}
                          >
                            <Plus size={14} weight="bold" aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="staff-order__picker-foot">
        <span>
          Tạm tính: <strong>{formatVnd(previewTotal)}</strong>
        </span>
        <Button
          type="button"
          variant="primary"
          disabled={pending}
          onClick={() => onConfirm(mainQty, unsupported ? [] : chosenToppings)}
        >
          Thêm vào giỏ
        </Button>
      </div>
    </div>
  )
}
