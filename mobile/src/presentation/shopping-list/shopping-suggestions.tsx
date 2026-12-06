import { useCallback, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "../../i18n/index.js"
import { useProductsQuery } from "../../application/fridge/products.query.js"
import { useCreateShoppingItemMutation } from "../../application/shopping-list/create-shopping-item.mutation.js"
import { shoppingRoutinesKey, useSetShoppingRoutineMutation, useShoppingRoutinesQuery } from "../../application/shopping-list/shopping-routines.query.js"
import { getTelemetry } from "../../application/shared/telemetry.js"
import type { ShoppingItem } from "../../domain/shopping-list/shopping-item.js"
import { shoppingRoutines, type ShoppingRoutineAction } from "../../domain/shopping-list/shopping-routines.js"
import type { SoftPalette } from "../dashboard/soft-palette.js"
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

export function ShoppingSuggestions({ items, householdId, palette }: {
  items: readonly ShoppingItem[]
  householdId: string
  palette: SoftPalette
}) {
  const { t, i18n } = useTranslation()
  const products = useProductsQuery()
  const client = useQueryClient()
  const create = useCreateShoppingItemMutation()
  const preferencesQuery = useShoppingRoutinesQuery(householdId)
  const setPreference = useSetShoppingRoutineMutation()
  const preferences = new Map(preferencesQuery.data?.map((entry) => [entry.name, entry]))
  const [saving, setSaving] = useState<string | null>(null)
  const [failed, setFailed] = useState<"add" | "preference" | null>(null)
  const [showRoutines, setShowRoutines] = useState(false)
  const busy = useRef(false)
  const [mountedAt] = useState(Date.now)
  const add = useCallback(async (item: ShoppingItem) => {
    if (busy.current) return
    busy.current = true
    setSaving(item.id)
    setFailed(null)
    const started = Date.now()
    try {
      const result = await create.mutateAsync({
        name: item.name, quantity: item.quantity, source: "manual", onDuplicate: "reject",
      })
      if (!result.ok && result.error.type !== "shopping_item_exists") setFailed("add")
      await client.invalidateQueries({ queryKey: ["shopping-items"] })
    } catch (error) {
      setFailed("add")
      getTelemetry().recordError("Shopping suggestion failed", { error, attributes: {
        householdId, "entity.id": item.id, "app.operation": "shopping.routine.add", durationMs: Date.now() - started,
      } })
    } finally {
      busy.current = false
      setSaving(null)
    }
  }, [client, create, householdId])
  if (!preferencesQuery.isSuccess || !products.isSuccess) return null
  const now = Math.max(mountedAt, preferencesQuery.dataUpdatedAt, products.dataUpdatedAt)
  const routines = shoppingRoutines(items, products.data, now)
  if (!routines.length) return null
  const suggestions = routines.filter((routine) => {
    const preference = preferences.get(routine.key)
    return routine.available && preference?.mode !== "muted" &&
      (preference?.dismissedUntil ?? 0) <= now &&
      (routine.due || preference?.mode === "pinned")
  }).sort((a, b) => Number(preferences.get(b.key)?.mode === "pinned") -
    Number(preferences.get(a.key)?.mode === "pinned")).slice(0, 3)

  async function change(itemId: string, action: ShoppingRoutineAction) {
    if (busy.current) return
    busy.current = true
    setSaving(itemId)
    setFailed(null)
    try {
      const result = await setPreference.mutateAsync({ itemId, action })
      if (result.ok) await client.invalidateQueries({ queryKey: [...shoppingRoutinesKey, householdId] })
      else setFailed("preference")
    } catch {
      setFailed("preference")
    } finally {
      busy.current = false
      setSaving(null)
    }
  }

  const formatter = new Intl.DateTimeFormat(i18n.language, { month: "short", day: "numeric" })
  return (
    <YStack marginTop="$5" gap="$3" padding="$4" backgroundColor={palette.mintPale} borderRadius={16}>
      {suggestions.length > 0 && <Text color={palette.ink} fontWeight="800">{t("shopping-plan.suggestions")}</Text>}
      {suggestions.map((routine) => (
        <YStack key={routine.key} gap="$2">
          <Text color={palette.ink} fontWeight="700">{routine.item.name}</Text>
          <Text color={palette.ink}>{t("shopping-plan.routine_reason", {
            count: routine.interval, date: formatter.format(new Date(routine.next)),
          })}</Text>
          <XStack gap="$2" flexWrap="wrap">
            <PillButton label={t("fridge.add")} palette={palette} disabled={saving !== null}
              accessibilityLabel={t("shopping-plan.add_item", { name: routine.item.name })}
              busy={saving === routine.item.id} onPress={() => void add(routine.item)} />
            <PillButton label={t("shopping-plan.dismiss")} palette={palette} tone="quiet"
              disabled={saving !== null} onPress={() => void change(routine.item.id, "dismiss")} />
          </XStack>
        </YStack>
      ))}
      {failed && <Text accessibilityLiveRegion="polite" color={palette.ink}>{t(failed === "add" ? "shopping-plan.failed" : "shopping-plan.preference_failed")}</Text>}
      <PillButton label={t(showRoutines ? "shopping-plan.hide_routines" : "shopping-plan.routines")}
        tone="quiet" palette={palette} onPress={() => setShowRoutines(!showRoutines)} />
      {showRoutines && routines.map(({ key, item }) => {
        const status = preferences.get(key)?.mode
        return (
          <YStack key={key} gap="$1">
            <Text color={palette.ink} fontWeight="700">{item.name}</Text>
            <XStack gap="$2" flexWrap="wrap">
              <PillButton label={t(status === "pinned" ? "shopping-plan.unpin" : "shopping-plan.pin")}
                palette={palette} tone="quiet" disabled={saving !== null}
                onPress={() => void change(item.id, status === "pinned" ? "reset" : "pin")} />
              <PillButton label={t(status === "muted" ? "shopping-plan.unmute" : "shopping-plan.mute")}
                palette={palette} tone="quiet" disabled={saving !== null}
                onPress={() => void change(item.id, status === "muted" ? "reset" : "mute")} />
            </XStack>
          </YStack>
        )
      })}
    </YStack>
  )
}
