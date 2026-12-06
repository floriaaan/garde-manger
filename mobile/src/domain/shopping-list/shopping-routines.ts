import type { Product } from "../fridge/product.js"
import { normalizeShoppingItemName as normalize } from "./shopping-item-merge.js"
import type { ShoppingItem } from "./shopping-item.js"
import { availableStock } from "./shopping-plan.js"

export const day = 86_400_000

export function shoppingRoutines(items: readonly ShoppingItem[], products: readonly Product[], now: number) {
  const stocked = new Set(availableStock(products, now).map((product) => normalize(product.name)))
  const pending = new Set(items.filter((item) => !item.checked).map((item) => normalize(item.name)))
  const history = new Map<string, ShoppingItem[]>()
  for (const item of items) {
    if (!item.checked || !Number.isFinite(Date.parse(item.updatedAt))) continue
    const key = normalize(item.name)
    const group = history.get(key) ?? []
    group.push(item)
    history.set(key, group)
  }

  return [...history].flatMap(([key, group]) => {
    group.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    const [item] = group
    const last = Date.parse(item.updatedAt)
    // Keep distinct purchase days. Repeated check-offs on one trip carry one signal.
    const dates = [...new Set(group.map((entry) => Math.floor(Date.parse(entry.updatedAt) / day)))]
    if (dates.length < 2) return []
    const gaps = dates.slice(1).map((date, index) => dates[index] - date).sort((a, b) => a - b)
    const interval = gaps[Math.floor(gaps.length / 2)]
    const next = last + interval * day
    return [{
      key,
      item,
      last,
      next,
      interval,
      available: !stocked.has(key) && !pending.has(key),
      due: next <= now + Math.min(7, Math.ceil(interval / 4)) * day,
    }]
  }).sort((a, b) => a.next - b.next)
}

export interface ShoppingRoutinePreference {
  name: string
  mode: 'pinned' | 'muted' | null
  dismissedUntil: number | null
}

export type ShoppingRoutineAction = 'pin' | 'mute' | 'reset' | 'dismiss'
