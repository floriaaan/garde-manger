import type { Product } from "../fridge/product.js"
import type { Recipe } from "../recipe/recipe.js"
import { normalizeShoppingItemName as normalize, quantityFactor } from "./shopping-item-merge.js"
import type { ShoppingItem } from "./shopping-item.js"

export function availableStock(products: readonly Product[], now: number) {
  const date = new Date(now)
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return products.filter((product) =>
    product.quantity.amount > 0 && (!product.expiresAt || Date.parse(product.expiresAt) >= today),
  )
}

export interface PlannedItem {
  name: string
  amount: number
  unit: string
}

export function planShopping(
  recipes: readonly Recipe[],
  products: readonly Product[],
  items: readonly ShoppingItem[],
  defaultUnit: string,
  now: number,
): PlannedItem[] {
  const stock = availableStock(products, now).map((product) => ({
    id: product.id,
    name: product.name,
    ...product.quantity,
  }))
  const pending = items.filter((item) => !item.checked).map((item) => ({
    id: null,
    name: item.name,
    ...item.quantity,
  }))
  const plan = new Map<string, PlannedItem>()
  for (const recipe of recipes) {
    for (const ingredient of recipe.ingredients) {
      const linked = stock.find((product) => product.id === ingredient.productId)
      const name = linked?.name ?? ingredient.label
      const unit = ingredient.unit?.trim() || defaultUnit
      const metric = quantityFactor(unit)
      const scale = metric?.factor ?? 1
      const group = metric?.group ?? normalize(unit)
      let needed = (ingredient.quantity && ingredient.quantity > 0 ? ingredient.quantity : 1) * scale
      for (const row of [...stock, ...pending]) {
        if (normalize(row.name) !== normalize(name)) continue
        const conversion = quantityFactor(row.unit)
        if ((conversion?.group ?? normalize(row.unit)) !== group) continue
        const rowScale = conversion?.factor ?? 1
        const used = Math.min(row.amount * rowScale, needed)
        row.amount -= used / rowScale
        needed -= used
        if (needed <= 0) break
      }
      if (needed <= 0) continue
      const key = JSON.stringify([normalize(name), group])
      const previous = plan.get(key)
      plan.set(key, {
        name,
        unit: metric?.baseUnit ?? unit,
        amount: (previous?.amount ?? 0) + needed,
      })
    }
  }
  return [...plan.values()].map((item) => ({ ...item, amount: Math.ceil(item.amount) }))
}
