import { useState } from "react"
import { Linking } from "react-native"
import * as Clipboard from "expo-clipboard"
import { useTranslation } from "../../i18n/index.js"
import { groceryDrives } from "../../application/shopping-list/grocery-drives.js"
import { getTelemetry } from "../../application/shared/telemetry.js"
import { formatDriveList } from "../../domain/shopping-list/grocery-drive.js"
import type { ShoppingItem } from "../../domain/shopping-list/shopping-item.js"
import type { SoftPalette } from "../dashboard/soft-palette.js"
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

export function DriveExport({ items, palette, householdId }: {
  items: readonly ShoppingItem[]
  palette: SoftPalette
  householdId: string
}) {
  const { t } = useTranslation()
  const [providerId, setProviderId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [feedback, setFeedback] = useState<"copied" | "copy_failed" | "open_failed" | null>(null)
  const provider = groceryDrives.find((entry) => entry.id === providerId)
  const list = formatDriveList(items)

  async function perform(action: "copy" | "open") {
    if (!provider || !list) return
    const started = Date.now()
    const operation = `shopping.drive.${action}`
    const attributes = () => ({
      householdId,
      "business.itemsCount": items.length,
      durationMs: Date.now() - started,
    })
    setFeedback(null)
    try {
      if (action === "open") await Linking.openURL(provider.storefront)
      else {
        const copied = await Clipboard.setStringAsync(list)
        if (!copied) throw new Error("clipboard_unavailable")
        setFeedback("copied")
      }
      getTelemetry().recordEvent?.(operation, "success", { attributes: attributes() })
    } catch (error) {
      setFeedback(action === "copy" ? "copy_failed" : "open_failed")
      getTelemetry().recordError("Drive export action failed", {
        error, attributes: { ...attributes(), "app.operation": operation },
      })
    }
  }

  if (!list) return null
  return (
    <YStack marginTop="$4" gap="$2">
      <PillButton label={t(expanded ? "shopping-plan.close_drive" : "shopping-plan.open_drive")} tone="quiet"
        palette={palette} onPress={() => setExpanded(!expanded)} />
      {expanded && (
        <YStack gap="$2">
          <Text color={palette.ink}>{t("shopping-plan.choose_drive")}</Text>
          <XStack gap="$2" flexWrap="wrap">
            {groceryDrives.map((entry) => (
              <PillButton key={entry.id} label={entry.name} palette={palette}
                tone={entry.id === providerId ? "accent" : "quiet"}
                onPress={() => { setProviderId(entry.id); setFeedback(null) }} />
            ))}
          </XStack>
          {provider && !provider.capabilities.writeBasket && (
            <>
              <Text color={palette.ink}>{t("shopping-plan.manual_drive")}</Text>
              <Text selectable color={palette.ink}>{list}</Text>
              <XStack gap="$2" flexWrap="wrap">
                <PillButton label={t("shopping-plan.copy")} palette={palette} onPress={() => void perform("copy")} />
                <PillButton label={t("shopping-plan.visit_drive", { name: provider.name })}
                  tone="quiet" palette={palette} onPress={() => void perform("open")} />
              </XStack>
            </>
          )}
          {feedback && <Text accessibilityLiveRegion="polite" color={palette.ink}>{t(`shopping-plan.${feedback}`)}</Text>}
        </YStack>
      )}
    </YStack>
  )
}
