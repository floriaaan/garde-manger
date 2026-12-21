import { ActivityIndicator } from "react-native"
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
import { ChevronDownIcon, ClockIcon, EyeIcon, EyeOffIcon, PinIcon, PlusIcon } from '../dashboard/dashboard-icons.js'
import { Pressable } from '../shared/pressable.js'
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

function SuggestionAction({ label, accessibilityLabel, icon: Icon, palette, accent = false, disabled, busy, onPress }: {
  label: string
  accessibilityLabel?: string
  icon: typeof PlusIcon
  palette: SoftPalette
  accent?: boolean
  disabled: boolean
  busy?: boolean
  onPress: () => void
}) {
  const color = accent ? palette.accentLimeText : palette.ink
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={disabled}
      accessibilityState={{ disabled, busy }} style={{ flex: 1, minWidth: 0 }} onPress={onPress}>
      <XStack flex={1} minHeight={48} gap="$1.5" alignItems="center" justifyContent="center"
        paddingHorizontal="$2" paddingVertical="$1" borderRadius={999}
        backgroundColor={accent ? palette.accentLime : palette.cream} opacity={disabled ? 0.6 : 1}>
        <YStack width={16} alignItems="center">
          {busy ? <ActivityIndicator size="small" color={color} /> : <Icon size={15} color={color} />}
        </YStack>
        <Text flexShrink={1} textAlign="center" fontSize={13} fontWeight="700" color={color}>{label}</Text>
      </XStack>
    </Pressable>
  )
}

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
  const [addingId, setAddingId] = useState<string | null>(null)
  const [failed, setFailed] = useState<"add" | "preference" | null>(null)
  const [showRoutines, setShowRoutines] = useState(false)
  const busy = useRef(false)
  const [mountedAt] = useState(Date.now)
  const add = useCallback(async (item: ShoppingItem) => {
    if (busy.current) return
    busy.current = true
    setSaving(item.id)
    setAddingId(item.id)
    setFailed(null)
    const started = Date.now()
    try {
      const result = await create.mutateAsync({
        name: item.name, quantity: item.quantity, source: "routine", onDuplicate: "reject",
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
      setAddingId(null)
    }
  }, [client, create, householdId])
  const now = Math.max(mountedAt, preferencesQuery.dataUpdatedAt, products.dataUpdatedAt)
  const ready = preferencesQuery.isSuccess && products.isSuccess
  const unavailable = preferencesQuery.isError || products.isError
  const routines = ready ? shoppingRoutines(items, products.data ?? [], now) : []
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
    <YStack marginTop="$5">
      <XStack alignSelf="flex-start" alignItems="center" gap="$2" paddingHorizontal="$3"
        minHeight={34} borderTopLeftRadius={10} borderTopRightRadius={10} backgroundColor={palette.mintPale}>
        <ClockIcon size={15} color={palette.mintPaleText} />
        <Text accessibilityRole="header" fontSize={13} fontWeight="800" color={palette.ink}>
          {t('shopping-plan.suggestions')}
        </Text>
      </XStack>
      <YStack backgroundColor={palette.gradientBottom} borderTopRightRadius={14} borderBottomLeftRadius={14}
        borderBottomRightRadius={14} borderTopWidth={3} borderColor={palette.mintPale}
        paddingHorizontal="$4" paddingBottom="$2"
        style={{ shadowColor: palette.shadowCool, shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 2 }}>
        {suggestions.map((routine) => (
          <YStack key={routine.key} gap="$2" paddingVertical="$3"
            borderBottomWidth={1} borderColor={palette.creamPillEdge}>
            <YStack gap="$1">
              <Text fontSize={15} fontWeight="800" color={palette.ink}>{routine.item.name}</Text>
              <Text fontSize={13} lineHeight={18} color={palette.inkSecondary}>
                {t('shopping-plan.routine_reason', {
                  count: routine.interval, date: formatter.format(new Date(routine.next)),
                })}
              </Text>
            </YStack>
            <XStack gap="$2">
              <SuggestionAction
                label={t(addingId !== routine.item.id ? 'fridge.add'
                  : create.isPaused ? 'shopping-plan.waiting_connection' : 'shopping-plan.adding')}
                icon={addingId === routine.item.id && create.isPaused ? ClockIcon : PlusIcon} palette={palette} accent
                accessibilityLabel={t(addingId !== routine.item.id ? 'shopping-plan.add_item'
                  : create.isPaused ? 'shopping-plan.waiting_connection_item' : 'shopping-plan.adding_item', { name: routine.item.name })}
                disabled={saving !== null} busy={addingId === routine.item.id && !create.isPaused}
                onPress={() => void add(routine.item)} />
              <SuggestionAction label={t('shopping-plan.dismiss')} icon={ClockIcon} palette={palette}
                disabled={saving !== null} onPress={() => void change(routine.item.id, 'dismiss')} />
            </XStack>
            {addingId === routine.item.id && create.isPaused && (
              <Text fontSize={13} accessibilityLiveRegion="polite" color={palette.inkSecondary}>
                {t('shopping-plan.resume_when_online')}
              </Text>
            )}
          </YStack>
        ))}
        {failed && <Text accessibilityLiveRegion="polite" color={palette.ink}>
          {t(failed === 'add' ? 'shopping-plan.failed' : 'shopping-plan.preference_failed')}
        </Text>}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showRoutines }}
          onPress={() => setShowRoutines(!showRoutines)}>
          <XStack minHeight={48} gap="$2" alignItems="center">
            <Text flex={1} fontSize={13} fontWeight="700" color={palette.ink}>
              {t('shopping-plan.routines')}
            </Text>
            <YStack style={{ transform: [{ rotate: showRoutines ? '180deg' : '0deg' }] }}>
              <ChevronDownIcon size={16} color={palette.ink} />
            </YStack>
          </XStack>
        </Pressable>
        {showRoutines && (
          <YStack gap="$2" backgroundColor={palette.mintPale} borderRadius={12}
            paddingHorizontal="$3" paddingVertical="$3" marginBottom="$2">
            {unavailable && (
              <YStack gap="$2">
                <Text color={palette.ink}>{t('shopping-plan.routines_unavailable')}</Text>
                <PillButton label={t('dashboard.try_again')} tone="quiet" palette={palette} onPress={() => {
                  if (preferencesQuery.isError) void preferencesQuery.refetch()
                  if (products.isError) void products.refetch()
                }} />
              </YStack>
            )}
            {!unavailable && !ready && <Text color={palette.ink}>{t('shopping-plan.routines_loading')}</Text>}
            {ready && !routines.length && <Text color={palette.ink}>{t('shopping-plan.routines_empty')}</Text>}
            {routines.map(({ key, item }, index) => {
              const status = preferences.get(key)?.mode
              return (
                <YStack key={key} gap="$1" paddingTop={index === 0 ? 0 : "$2"}
                  borderTopWidth={index === 0 ? 0 : 1} borderColor={palette.creamPillEdge}>
                  <Text fontSize={15} color={palette.ink} fontWeight="800">{item.name}</Text>
                  <XStack gap="$2" paddingVertical="$1">
                    {([
                      { action: 'pin', active: status === 'pinned', icon: PinIcon, label: status === 'pinned' ? 'shopping-plan.unpin' : 'shopping-plan.pin' },
                      { action: 'mute', active: status === 'muted', icon: status === 'muted' ? EyeIcon : EyeOffIcon,
                        label: status === 'muted' ? 'shopping-plan.unmute' : 'shopping-plan.mute' },
                    ] as const).map(({ action, active, icon: Icon, label }) => (
                      <SuggestionAction key={action} label={t(label)} icon={Icon} palette={palette}
                        disabled={saving !== null} onPress={() => void change(item.id, active ? 'reset' : action)} />
                    ))}
                  </XStack>
                </YStack>
              )
            })}
          </YStack>
        )}
      </YStack>
    </YStack>
  )
}
