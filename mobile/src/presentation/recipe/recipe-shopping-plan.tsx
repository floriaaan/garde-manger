import { useRef, useState } from "react"
import { TextInput } from "react-native"
import { useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "../../i18n/index.js"
import { useRecipesQuery } from "../../application/recipe/recipes.query.js"
import { useShoppingItemsQuery } from "../../application/shopping-list/shopping-items.query.js"
import { useCreateShoppingItemMutation } from "../../application/shopping-list/create-shopping-item.mutation.js"
import { getTelemetry } from "../../application/shared/telemetry.js"
import { Quantity } from "../../domain/fridge/quantity.js"
import type { Product } from "../../domain/fridge/product.js"
import type { Recipe } from "../../domain/recipe/recipe.js"
import { planShopping } from "../../domain/shopping-list/shopping-plan.js"
import type { SoftPalette } from "../dashboard/soft-palette.js"
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

interface DraftLine {
  id: number
  name: string
  amount: string
  unit: string
}

export function RecipeShoppingPlan({
  recipe, products, palette, householdId, onClose,
}: {
  recipe: Recipe
  products: readonly Product[]
  palette: SoftPalette
  householdId: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const recipes = useRecipesQuery()
  const shopping = useShoppingItemsQuery()
  const create = useCreateShoppingItemMutation()
  const client = useQueryClient()
  const lock = useRef(false)
  const [openedAt] = useState(Date.now)
  const [selected, setSelected] = useState<string[]>([])
  const [chooseRecipes, setChooseRecipes] = useState(false)
  const [draft, setDraft] = useState<DraftLine[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<"saved" | "failed" | null>(null)
  const otherRecipes = (recipes.data ?? []).filter((entry) => entry.id !== recipe.id && !entry.isArchived)
  const lines = draft ?? planShopping(
    [recipe, ...otherRecipes.filter((entry) => selected.includes(entry.id))],
    products,
    shopping.data ?? [],
    t("recipe.unit"),
    openedAt,
  ).map((item, id) => ({ ...item, id, amount: String(item.amount) }))
  const valid = lines.every((line) => /^[0-9]+$/.test(line.amount.trim()) &&
    Number(line.amount) <= 2_147_483_647 && Quantity.create(Number(line.amount), line.unit).ok &&
    line.name.trim().length > 0 && line.name.trim().length <= 120)

  function edit(id: number, patch: Partial<DraftLine>) {
    setDraft(lines.map((line) => line.id === id ? { ...line, ...patch } : line))
  }

  async function save() {
    if (lock.current || !valid || !lines.length || !shopping.isSuccess) return
    lock.current = true
    setSaving(true)
    const started = Date.now()
    const failed: DraftLine[] = []
    let failure: unknown
    try {
      for (const line of lines) {
        try {
          const result = await create.mutateAsync({
            name: line.name.trim(),
            quantity: { amount: Number(line.amount), unit: line.unit.trim() },
            source: "recipe",
          })
          if (!result.ok) {
            failure ??= { code: result.error.type }
            failed.push(line)
          }
        } catch (error) {
          failure ??= error
          failed.push(line)
        }
      }
      setDraft(failed)
      setFeedback(failed.length ? "failed" : "saved")
      const attributes = {
        householdId,
        "entity.id": recipe.id,
        "business.itemsCount": lines.length,
        durationMs: Date.now() - started,
      }
      const operation = "shopping.plan.apply"
      if (failed.length) {
        getTelemetry().recordError("Shopping plan failed", {
          error: failure,
          attributes: { ...attributes, "app.operation": operation },
        })
      } else {
        getTelemetry().recordEvent?.(operation, "success", { attributes })
      }
      await client.invalidateQueries({ queryKey: ["shopping-items"] })
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  const fieldStyle = {
    color: palette.ink,
    backgroundColor: palette.paperCard,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 10,
  }

  return (
    <YStack marginTop="$4" gap="$3" padding="$4" backgroundColor={palette.mintPale} borderRadius={16}>
      <Text fontWeight="800" color={palette.ink}>{t("shopping-plan.review")}</Text>
      {draft === null && otherRecipes.length > 0 && (
        <PillButton label={t("shopping-plan.more_recipes")} tone="quiet" palette={palette}
          onPress={() => setChooseRecipes(!chooseRecipes)} />
      )}
      {draft === null && chooseRecipes && otherRecipes.map((entry) => (
        <PillButton key={entry.id} label={entry.title} palette={palette}
          tone={selected.includes(entry.id) ? "accent" : "quiet"}
          accessibilityLabel={t(selected.includes(entry.id) ? "shopping-plan.remove_recipe" : "shopping-plan.select_recipe", { name: entry.title })}
          onPress={() => setSelected(selected.includes(entry.id)
            ? selected.filter((id) => id !== entry.id)
            : [...selected, entry.id])} />
      ))}
      {shopping.isPending && <Text color={palette.ink}>{t("shopping-list.loading_list")}</Text>}
      {shopping.isError && <PillButton label={t("dashboard.try_again")} palette={palette}
        onPress={() => void shopping.refetch()} />}
      {shopping.isSuccess && lines.map((line) => (
        <YStack key={line.id} gap="$2">
          <TextInput value={line.name} editable={!saving} maxLength={120} style={fieldStyle}
            accessibilityLabel={t("shopping-plan.name")} onChangeText={(name) => edit(line.id, { name })} />
          <XStack gap="$2" flexWrap="wrap" alignItems="center">
            <TextInput value={line.amount} editable={!saving} keyboardType="number-pad"
              accessibilityLabel={t("shopping-plan.quantity", { name: line.name })}
              style={{ ...fieldStyle, width: 76 }} onChangeText={(amount) => edit(line.id, { amount })} />
            <TextInput value={line.unit} editable={!saving} style={{ ...fieldStyle, flex: 1, minWidth: 75 }}
              accessibilityLabel={t("shopping-plan.unit", { name: line.name })}
              onChangeText={(unit) => edit(line.id, { unit })} />
            <PillButton label={t("shopping-plan.remove")} palette={palette} tone="quiet" disabled={saving}
              accessibilityLabel={t("shopping-plan.remove_item", { name: line.name })}
              onPress={() => setDraft(lines.filter((entry) => entry.id !== line.id))} />
          </XStack>
        </YStack>
      ))}
      {shopping.isSuccess && !lines.length && !feedback && (
        <Text color={palette.ink}>{t(draft === null ? "shopping-plan.covered" : "shopping-plan.empty")}</Text>
      )}
      {feedback && <Text accessibilityLiveRegion="polite" color={palette.ink}>{t(`shopping-plan.${feedback}`)}</Text>}
      {!valid && <Text color={palette.ink}>{t("shopping-plan.invalid")}</Text>}
      <XStack gap="$2" flexWrap="wrap">
        {shopping.isSuccess && lines.length > 0 && (
          <PillButton label={t("shopping-plan.add")} palette={palette} disabled={saving || !valid} busy={saving}
            onPress={() => void save()} />
        )}
        <PillButton label={t("shopping-plan.close")} palette={palette} tone="quiet" disabled={saving} onPress={onClose} />
      </XStack>
    </YStack>
  )
}
