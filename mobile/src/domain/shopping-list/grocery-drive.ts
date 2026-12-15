import type { ShoppingItem } from "./shopping-item.js"

export interface DriveProduct {
  id: string
  name: string
  available?: boolean
  price?: { amount: number; currency: string }
}

export type DriveMatch =
  | { kind: "exact" | "approximate"; product: DriveProduct; confidence: number; alternatives: DriveProduct[] }
  | { kind: "unresolved"; alternatives: DriveProduct[] }

export interface GroceryDriveConnector {
  id: string
  name: string
  storefront: string
  capabilities: {
    authenticate?: () => Promise<void>
    stores?: () => Promise<{ id: string; name: string }[]>
    search?: (storeId: string, query: string) => Promise<DriveProduct[]>
    match?: (storeId: string, item: ShoppingItem) => Promise<DriveMatch>
    writeBasket?: (input: {
      storeId: string
      idempotencyKey: string
      lines: { itemId: string; productId: string; units: number }[]
    }) => Promise<{ addedItemIds: string[]; basketUrl?: string }>
    availability: boolean
    prices: boolean
  }
}

export function formatDriveList(items: readonly ShoppingItem[]): string {
  return items.filter((item) => !item.checked)
    .map((item) => `${item.name} — ${item.quantity.amount} ${item.quantity.unit}`)
    .join("\n")
}
