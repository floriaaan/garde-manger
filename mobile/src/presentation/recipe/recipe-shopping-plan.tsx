import { useEffect, useMemo, useRef, useState } from "react"
import { AccessibilityInfo, Platform, TextInput } from "react-native"
import { onlineManager, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "../../i18n/index.js"
import { useRecipesQuery } from "../../application/recipe/recipes.query.js"
import { useShoppingItemsQuery } from "../../application/shopping-list/shopping-items.query.js"
import { useCreateShoppingItemMutation } from "../../application/shopping-list/create-shopping-item.mutation.js"
import { getTelemetry } from "../../application/shared/telemetry.js"
import { Quantity } from "../../domain/fridge/quantity.js"
import type { Product } from "../../domain/fridge/product.js"
import type { Recipe } from "../../domain/recipe/recipe.js"
import { normalizeShoppingItemName, quantityFactor } from "../../domain/shopping-list/shopping-item-merge.js"
import { shoppingCoverageKey, shoppingNeeds } from "../../domain/shopping-list/shopping-plan.js"
import type { SoftPalette } from "../dashboard/soft-palette.js"
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CircleCheckIcon, PlusIcon } from '../dashboard/dashboard-icons.js'
import { Pressable } from '../shared/pressable.js'
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

interface DraftLine {
  id: string
  name: string
  amount: string
  unit: string
  covered?: boolean
}

type LineEdit = Partial<Omit<DraftLine, 'id' | 'covered'>> & {
  previousNeed: number
  replacementCoverage?: number
}

function lineError(line: DraftLine): string | null {
  if (!line.name.trim() || line.name.trim().length > 120) return 'shopping-plan.invalid_name'
  if (!line.unit.trim()) return 'shopping-plan.invalid_unit'
  const amount = Number(line.amount)
  if (!/^[0-9]+$/.test(line.amount.trim()) || amount > 2_147_483_647 || !Quantity.create(amount, line.unit).ok) {
    return 'shopping-plan.invalid_amount'
  }
  return null
}

export function RecipeShoppingPlan({
  recipe, products, palette, householdId, visible, openedAt, onSaved,
}: {
  recipe: Recipe
  products: readonly Product[]
  palette: SoftPalette
  householdId: string
  visible: boolean
  openedAt: number
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const recipes = useRecipesQuery()
  const shopping = useShoppingItemsQuery()
  // Check-offs can queue offline. A plan depends on live household quantities.
  const create = useCreateShoppingItemMutation({ networkMode: 'always', retry: false })
  const client = useQueryClient()
  const lock = useRef(false)
  const [selected, setSelected] = useState<string[]>([])
  const [chooseRecipes, setChooseRecipes] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, LineEdit>>({})
  const [excluded, setExcluded] = useState<string[]>([])
  const [reservations, setReservations] = useState<{ coverage: Record<string, number>; added: Record<string, number> }>({
    coverage: {},
    added: {},
  })
  const refetchShopping = shopping.refetch
  useEffect(() => {
    if (visible) void refetchShopping({ cancelRefetch: false })
  }, [visible, refetchShopping])
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<"saved" | "failed" | "interrupted" | null>(null)
  const otherRecipes = (recipes.data ?? []).filter((entry) => entry.id !== recipe.id && !entry.isArchived)
  const defaultUnit = t('recipe.unit')
  const needs = useMemo(() => shoppingNeeds(
    [recipe, ...(recipes.data ?? []).filter((entry) => !entry.isArchived && selected.includes(entry.id))],
    products,
    shopping.data ?? [],
    defaultUnit,
    openedAt,
    reservations.added,
  ).map((item) => ({
    ...item,
    id: JSON.stringify([normalizeShoppingItemName(item.name), normalizeShoppingItemName(item.unit)]),
  })), [recipe, recipes.data, selected, products, shopping.data, defaultUnit, openedAt, reservations.added])
  function replacementCoverage(name: string, unit: string) {
    const [need] = shoppingNeeds([{
      ...recipe,
      ingredients: [{ id: 'replacement', label: name, quantity: 1, unit, productId: null }],
    }], products, shopping.data ?? [], defaultUnit, openedAt)
    if (!need) return 0
    const scale = quantityFactor(unit)?.factor ?? 1
    return (scale - need.amount + need.surplus) / scale
  }

  // Original ingredients have already drawn on the shared stock and shopping list.
  const originalCoverage = new Map(needs.flatMap((need) => {
    const editedName = edits[need.id]?.name
    return editedName !== undefined && normalizeShoppingItemName(editedName) !== normalizeShoppingItemName(need.name)
      ? []
      : [[shoppingCoverageKey(need.name, need.unit), need.surplus] as const]
  }))
  // Replacements share what's left after original ingredients and completed additions.
  const unclaimedCoverage = new Map<string, number>()
  const allocatedCoverage = new Map<string, number>()
  const lines: DraftLine[] = needs.flatMap((need) => {
    if (excluded.includes(need.id)) return []
    const edit = edits[need.id]
    if (need.amount === 0 && edit?.amount === undefined) return []
    const unit = edit?.unit ?? need.unit
    const name = edit?.name ?? need.name
    let amount = edit?.amount ?? String(need.amount)
    if (edit?.replacementCoverage !== undefined && normalizeShoppingItemName(name) !== normalizeShoppingItemName(need.name)) {
      if (/^[0-9]+$/.test(amount.trim()) && Number(amount) > 0) {
        const metric = quantityFactor(unit)
        const scale = metric?.factor ?? 1
        const key = shoppingCoverageKey(name, unit)
        let available = unclaimedCoverage.get(key)
        if (available === undefined) {
          const forOriginals = originalCoverage.get(key)
          const pool = forOriginals ?? replacementCoverage(name, unit) * scale
          const reserved = (reservations.coverage[key] ?? 0) - (forOriginals === undefined ? 0 : (reservations.added[key] ?? 0))
          available = Math.max(0, pool - reserved)
        }
        const allocated = Math.min(available / scale, Number(amount) + edit.replacementCoverage)
        allocatedCoverage.set(need.id, allocated)
        unclaimedCoverage.set(key, available - allocated * scale)
        const covered = Math.max(0, allocated - edit.replacementCoverage)
        const remaining = Math.ceil(Number(amount) - covered)
        if (remaining <= 0) {
          return editing === need.id ? [{ id: need.id, name, amount, unit, covered: true }] : []
        }
        amount = String(remaining)
      }
      return [{ id: need.id, name, amount, unit }]
    }
    if (edit?.amount !== undefined && /^[0-9]+$/.test(edit.amount.trim()) && Number(edit.amount) > 0) {
      const currentMetric = quantityFactor(need.unit)
      const editedMetric = quantityFactor(unit)
      const sameUnit = normalizeShoppingItemName(need.unit) === normalizeShoppingItemName(unit)
      const equivalentUnits = currentMetric && editedMetric && currentMetric.group === editedMetric.group
      if (sameUnit || equivalentUnits) {
        const covered = Math.max(0, edit.previousNeed - need.amount + need.surplus)
        const ratio = equivalentUnits ? currentMetric.factor / editedMetric.factor : 1
        const remaining = Math.ceil(Number(edit.amount) - covered * ratio)
        if (remaining <= 0) return []
        amount = String(remaining)
      }
    }
    return [{ id: need.id, name: edit?.name ?? need.name, amount, unit }]
  })
  const planSignature = JSON.stringify(lines.map(({ id, name, amount, unit }) => [id, name, amount, unit]))
  const amounts = new Map(lines.map(({ id, name, amount, unit }) => [id, { name, amount: `${amount} ${unit}` }]))
  const [lastReview, setLastReview] = useState({
    items: shopping.data,
    products,
    signature: planSignature,
    amounts,
    openedAt,
    adjusted: [] as string[],
  })
  if (visible && shopping.isSuccess && !shopping.isFetching && (
    lastReview.items !== shopping.data || lastReview.products !== products || lastReview.openedAt !== openedAt || lastReview.signature !== planSignature
  )) {
    const sourceChanged = lastReview.items !== shopping.data || lastReview.products !== products || lastReview.openedAt !== openedAt
    const changed = [...new Set([...lastReview.amounts.keys(), ...amounts.keys()])].flatMap((id) => {
      const previous = lastReview.amounts.get(id)
      const next = amounts.get(id)
      return previous?.amount === next?.amount ? [] : [next?.name ?? previous?.name ?? '']
    })
    setLastReview({
      items: shopping.data,
      products,
      signature: planSignature,
      amounts,
      openedAt,
      adjusted: sourceChanged && lastReview.items !== undefined
        ? (changed.length ? changed : lastReview.adjusted)
        : [],
    })
  }
  const refreshStatus = !visible || !shopping.isSuccess || saving ? null
    : shopping.isFetching ? t('shopping-plan.refreshing')
    : lastReview.adjusted.length ? t('shopping-plan.adjusted_items', { items: lastReview.adjusted.join(', ') }) : null
  const offline = shopping.fetchStatus === 'paused'
  const readingError = shopping.isError
  const readStatus = offline ? t('shopping-plan.offline')
    : readingError ? t('shopping-plan.refresh_failed') : null
  const failureStatus = feedback === 'interrupted' ? t('shopping-plan.add_interrupted')
    : feedback === 'failed' ? t('shopping-plan.failed') : null
  const status = !visible ? null : feedback === 'saved' ? t('shopping-plan.saved')
    : readStatus ?? refreshStatus ?? failureStatus
  useEffect(() => {
    if (status && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(status)
  }, [status])

  const submitLines = lines.filter((line) => !line.covered)
  const valid = submitLines.every((line) => !lineError(line))
  const readOnly = saving || offline || shopping.isError

  function edit(line: DraftLine, patch: Partial<Omit<DraftLine, 'id' | 'covered'>>) {
    const need = needs.find((entry) => entry.id === line.id)
    if (!need) return
    const netNeed = need.amount - need.surplus
    const name = patch.name ?? line.name
    const unit = patch.unit ?? line.unit
    const replacement = normalizeShoppingItemName(name) !== normalizeShoppingItemName(need.name)
    const previous = edits[line.id]
    const changingName = patch.name !== undefined
    const oldScale = quantityFactor(line.unit)?.factor ?? 1
    const newScale = quantityFactor(unit)?.factor ?? 1
    const replacementBaseline = replacement
      ? changingName ? 0 : (allocatedCoverage.get(line.id) ?? 0) * oldScale / newScale
      : undefined
    setEdits((current) => ({
      ...current,
      [line.id]: {
        ...previous,
        ...patch,
        previousNeed: patch.amount !== undefined || patch.unit !== undefined || !replacement
          ? netNeed : (previous?.previousNeed ?? netNeed),
        replacementCoverage: replacementBaseline,
        amount: patch.amount ?? (changingName && previous?.replacementCoverage !== undefined
          ? previous.amount : patch.unit !== undefined || replacement ? line.amount : previous?.amount),
      },
    }))
  }

  async function save() {
    if (lock.current || !valid || !submitLines.length || !shopping.isSuccess || shopping.isFetching || offline) return
    lock.current = true
    setSaving(true)
    const started = Date.now()
    const failed: DraftLine[] = []
    const completedCoverage: Record<string, number> = {}
    const completedAdditions: Record<string, number> = {}
    let failure: unknown
    let interrupted = false
    const operation = 'shopping.plan.apply'
    try {
      if (!onlineManager.isOnline()) {
        setFeedback('interrupted')
        getTelemetry().recordError('Shopping plan was not submitted', {
          error: { code: 'network_error' }, attributes: {
            householdId, 'entity.id': recipe.id, 'app.operation': operation, durationMs: Date.now() - started,
          },
        })
        return
      }
      const refreshed = await refetchShopping({ cancelRefetch: false })
      if (!refreshed.isSuccess || refreshed.data !== shopping.data) {
        getTelemetry().recordEvent?.(operation, 'completed', {
          attributes: { householdId, 'entity.id': recipe.id, durationMs: Date.now() - started },
        })
        return
      }
      for (const line of submitLines) {
        if (interrupted || !onlineManager.isOnline()) {
          interrupted = true
          failure ??= { code: 'network_error' }
          failed.push(line)
          continue
        }
        try {
          const result = await create.mutateAsync({
            name: line.name.trim(),
            quantity: { amount: Number(line.amount), unit: line.unit.trim() },
            source: "recipe",
          })
          if (!result.ok) {
            failure ??= { code: result.error.type }
            interrupted = result.error.type === 'network_error'
            failed.push(line)
          } else if (edits[line.id]?.replacementCoverage !== undefined) {
            const key = shoppingCoverageKey(line.name, line.unit)
            const scale = quantityFactor(line.unit)?.factor ?? 1
            const allocated = allocatedCoverage.get(line.id) ?? 0
            const added = Number(line.amount) * scale
            completedAdditions[key] = (completedAdditions[key] ?? 0) + added
            completedCoverage[key] = (completedCoverage[key] ?? 0) + allocated * scale + added
          }
        } catch (error) {
          failure ??= error
          failed.push(line)
        }
      }
      setEditing(null)
      setReservations((current) => {
        const coverage = { ...current.coverage }
        const added = { ...current.added }
        for (const [key, amount] of Object.entries(completedCoverage)) {
          coverage[key] = (coverage[key] ?? 0) + amount
          added[key] = (added[key] ?? 0) + completedAdditions[key]
        }
        return { coverage, added }
      })
      const failedIds = new Set(failed.map((line) => line.id))
      setExcluded((current) => [...current, ...submitLines.filter((line) => !failedIds.has(line.id)).map((line) => line.id)])
      setFeedback(interrupted ? "interrupted" : failed.length ? "failed" : "saved")
      const attributes = {
        householdId,
        "entity.id": recipe.id,
        "business.itemsCount": submitLines.length,
        durationMs: Date.now() - started,
      }
      if (failed.length) {
        getTelemetry().recordError("Shopping plan failed", {
          error: failure,
          attributes: { ...attributes, "app.operation": operation },
        })
      } else {
        getTelemetry().recordEvent?.(operation, "success", { attributes })
      }
      await client.invalidateQueries({ queryKey: ["shopping-items"] })
      if (!failed.length) onSaved()
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  const fieldStyle = {
    color: palette.ink,
    backgroundColor: palette.gradientBottom,
    borderRadius: 12,
    minHeight: Platform.OS === 'android' ? 48 : 44,
    paddingHorizontal: 10,
  }

  return (
    <YStack marginTop={-20} paddingTop={20} backgroundColor={palette.cream} overflow="hidden"
      borderTopLeftRadius={20} borderTopRightRadius={14} borderBottomRightRadius={20} borderBottomLeftRadius={14}>
      <YStack gap="$2" paddingHorizontal="$4" paddingVertical="$3">
        <Text accessibilityRole="header" fontSize={15} fontWeight="800" color={palette.ink}>
          {t('shopping-plan.review')}
        </Text>
        {feedback === null && otherRecipes.length > 0 && (
          <YStack>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: chooseRecipes, disabled: readOnly }}
              disabled={readOnly} onPress={() => {
                setEditing(null)
                setChooseRecipes(!chooseRecipes)
              }}>
              <XStack minHeight={48} gap="$2" alignItems="center" paddingHorizontal="$3" borderRadius={12} backgroundColor={palette.mintPale}>
                <PlusIcon size={16} color={palette.ink} />
                <Text flex={1} fontSize={14} fontWeight="700" color={palette.ink}>
                  {t(selected.length ? 'shopping-plan.manage_recipes' : 'shopping-plan.more_recipes')}
                  {selected.length ? ` (${selected.length})` : ''}
                </Text>
                {chooseRecipes ? <ChevronDownIcon size={16} color={palette.ink} /> : <ChevronRightIcon size={16} color={palette.ink} />}
              </XStack>
            </Pressable>
            {chooseRecipes && otherRecipes.map((entry) => {
              const included = selected.includes(entry.id)
              return (
                <Pressable key={entry.id} accessibilityRole="checkbox" accessibilityLabel={entry.title}
                  disabled={readOnly} accessibilityState={{ checked: included, disabled: readOnly }}
                  onPress={() => setSelected((current) => current.includes(entry.id)
                    ? current.filter((id) => id !== entry.id)
                    : [...current, entry.id])}>
                  <XStack minHeight={48} alignItems="center" gap="$2" paddingHorizontal="$2">
                    <Text flex={1} fontSize={14} color={palette.ink}>{entry.title}</Text>
                    {included && <CheckIcon size={16} color={palette.ink} />}
                  </XStack>
                </Pressable>
              )
            })}
          </YStack>
        )}
        {offline && <Text accessibilityLiveRegion="polite" color={palette.ink}>{t('shopping-plan.offline')}</Text>}
        {shopping.isPending && !offline && <Text color={palette.ink}>{t('shopping-list.loading_list')}</Text>}
        {feedback !== 'saved' && refreshStatus && (
          <Text accessibilityLiveRegion="polite" color={palette.ink}>{refreshStatus}</Text>
        )}
        {shopping.isError && (
          <YStack gap="$2">
            <Text accessibilityLiveRegion="polite" color={palette.expiredText}>{t('shopping-plan.refresh_failed')}</Text>
            <PillButton label={t('dashboard.try_again')} palette={palette} onPress={() => void shopping.refetch()} />
          </YStack>
        )}
        {shopping.data && lines.length > 0 && (
          <YStack backgroundColor={palette.paperCard} borderRadius={12} overflow="hidden">
            {lines.map((line, index) => {
              const isEditing = editing === line.id && !readOnly
              const error = line.covered ? null : lineError(line)
              const rowStatus = line.covered ? 'shopping-plan.item_covered' : error
              return (
                <YStack key={line.id} borderTopWidth={index === 0 ? 0 : 1} borderColor={palette.creamPillEdge}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: isEditing, disabled: readOnly }}
                    accessibilityLabel={t('shopping-plan.edit_item', { name: line.name, quantity: `${line.amount} ${line.unit}` }) + (rowStatus ? `. ${t(rowStatus)}` : '')}
                    disabled={readOnly} onPress={() => {
                      setChooseRecipes(false)
                      setEditing(isEditing ? null : line.id)
                    }}>
                    <XStack gap="$2" minHeight={52} alignItems="center" padding="$3">
                      <YStack flex={1}>
                        <Text fontSize={14} fontWeight="700" color={palette.ink}>{line.name}</Text>
                        {line.covered && <Text fontSize={12} color={palette.inkSecondary}>{t('shopping-plan.item_covered')}</Text>}
                        {error && <Text fontSize={12} color={palette.expiredText}>{t(error)}</Text>}
                      </YStack>
                      <Text fontSize={13} color={palette.ink}>{line.amount} {line.unit}</Text>
                      {isEditing ? <ChevronDownIcon size={16} color={palette.ink} /> : <ChevronRightIcon size={16} color={palette.ink} />}
                    </XStack>
                  </Pressable>
                  {isEditing && (
                    <YStack gap="$2" backgroundColor={palette.cream} padding="$3">
                      <Text fontSize={12} color={palette.ink}>{t('shopping-plan.name')}</Text>
                      <TextInput value={line.name} editable={!saving} maxLength={120} style={fieldStyle}
                        accessibilityLabel={t('shopping-plan.name')} onChangeText={(name) => edit(line, { name })} />
                      <XStack gap="$2" flexWrap="wrap">
                        <YStack flex={1} minWidth={76} gap="$1">
                          <Text fontSize={12} color={palette.ink}>{t('shopping-plan.amount_label')}</Text>
                          <TextInput value={line.amount} editable={!saving} keyboardType="number-pad" style={fieldStyle}
                            accessibilityLabel={t('shopping-plan.quantity', { name: line.name })}
                            onChangeText={(amount) => edit(line, { amount })} />
                        </YStack>
                        <YStack flex={1} minWidth={76} gap="$1">
                          <Text fontSize={12} color={palette.ink}>{t('shopping-plan.unit_label')}</Text>
                          <TextInput value={line.unit} editable={!saving} style={fieldStyle}
                            accessibilityLabel={t('shopping-plan.unit', { name: line.name })}
                            onChangeText={(unit) => edit(line, { unit })} />
                        </YStack>
                      </XStack>
                      <Pressable accessibilityRole="button" disabled={saving}
                        accessibilityLabel={t('shopping-plan.remove_item', { name: line.name })}
                        onPress={() => {
                          setExcluded((current) => [...current, line.id])
                          setEditing(null)
                        }}>
                        <XStack minHeight={48} alignItems="center">
                          <Text fontSize={13} fontWeight="700" color={palette.expiredText}>{t('shopping-plan.remove')}</Text>
                        </XStack>
                      </Pressable>
                    </YStack>
                  )}
                </YStack>
              )
            })}
          </YStack>
        )}
        {shopping.isSuccess && !lines.length && !feedback && (
          <Text color={palette.ink}>{t(excluded.length === 0 ? 'shopping-plan.covered' : 'shopping-plan.empty')}</Text>
        )}
        {feedback === 'saved' && (
          <XStack alignItems="center" gap="$2" padding="$3" backgroundColor={palette.mintPale} borderRadius={12}>
            <CircleCheckIcon size={18} color={palette.mintPaleText} />
            <Text flex={1} fontWeight="700" accessibilityLiveRegion="polite" color={palette.mintPaleText}>
              {t('shopping-plan.saved')}
            </Text>
          </XStack>
        )}
        {failureStatus && <Text accessibilityLiveRegion="polite" color={palette.expiredText}>{failureStatus}</Text>}
        {shopping.isSuccess && lines.length > 0 && (
          <PillButton label={t('shopping-plan.add')} palette={palette} fullWidth
            icon={(color) => <PlusIcon size={16} color={color} />}
            disabled={readOnly || shopping.isFetching || !valid || submitLines.length === 0} busy={saving} onPress={() => void save()} />
        )}
      </YStack>
    </YStack>
  )
}
