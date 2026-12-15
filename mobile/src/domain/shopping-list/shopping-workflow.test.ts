import { fakeProducts } from "../../infrastructure/fake/fixtures/product.fixture.js"
import { fakeRecipes } from "../../infrastructure/fake/fixtures/recipe.fixture.js"
import { formatDriveList } from "./grocery-drive.js"
import { planShopping } from "./shopping-plan.js"
import { day, shoppingRoutines } from "./shopping-routines.js"
import type { ShoppingItem } from "./shopping-item.js"

const now = Date.parse("2026-10-25T12:00:00Z")

function item(id: string, daysAgo: number, checked = true): ShoppingItem {
  return {
    id,
    name: "Riz basmati",
    quantity: { amount: 100, unit: "g" },
    checked,
    source: "manual",
    createdAt: new Date(now - daysAgo * day).toISOString(),
    updatedAt: new Date(now - daysAgo * day).toISOString(),
  }
}

test("shares stock and pending purchases across recipes and preserves metric quantities", () => {
  const product = { ...fakeProducts[0], name: "Riz basmati", quantity: { amount: 1, unit: "kg" }, expiresAt: null }
  const recipes = [700, 600].map((quantity, index) => ({
    ...fakeRecipes[0],
    id: String(index),
    ingredients: [{ id: String(index), productId: null, label: "Riz basmati", quantity, unit: "g" }],
  }))

  expect(planShopping(recipes, [product], [item("pending", 1, false)], "unité", now)).toEqual([
    { name: "Riz basmati", amount: 200, unit: "g" },
  ])
})

test("suggestions require distinct purchase days and exclude current stock and pending lines", () => {
  const latest = item("latest", 7)
  const older = item("older", 14)
  const pending = item("pending", 1, false)
  const stock = { ...fakeProducts[0], name: latest.name, expiresAt: null }

  expect(shoppingRoutines([latest, { ...latest, id: "same-trip" }], [], now)).toEqual([])
  expect(shoppingRoutines([latest, older], [], now)).toMatchObject([{ next: now, available: true, due: true }])
  expect(shoppingRoutines([latest, older], [stock], now)).toMatchObject([{ available: false }])
  expect(shoppingRoutines([latest, older, pending], [], now)).toMatchObject([{ available: false }])
  expect(formatDriveList([latest, pending])).toBe("Riz basmati — 100 g")
})
