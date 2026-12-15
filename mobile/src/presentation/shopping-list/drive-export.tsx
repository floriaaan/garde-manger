import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, Linking, Platform, type ImageSourcePropType } from 'react-native'
import * as Clipboard from "expo-clipboard"
import { useTranslation } from "../../i18n/index.js"
import { groceryDrives } from "../../application/shopping-list/grocery-drives.js"
import { getTelemetry } from "../../application/shared/telemetry.js"
import { formatDriveList } from "../../domain/shopping-list/grocery-drive.js"
import type { ShoppingItem } from "../../domain/shopping-list/shopping-item.js"
import type { SoftPalette } from "../dashboard/soft-palette.js"
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, LinkIcon, StoreIcon } from '../dashboard/dashboard-icons.js'
import { ActionSheet } from '../shared/action-sheet.js'
import { Pressable } from '../shared/pressable.js'
import { useReduceMotion } from '../shared/hover.js'
import { PillButton } from "../shared/pill-button.js"
import { Text, XStack, YStack } from "../shared/tamagui-typed.js"

// See docs/drive-feasibility.md for retailer logo sources.
const retailerLogos: Partial<Record<string, ImageSourcePropType>> = {
  carrefour: require('../../../assets/retailers/carrefour.png'),
  leclerc: require('../../../assets/retailers/leclerc.png'),
  auchan: require('../../../assets/retailers/auchan.png'),
  intermarche: require('../../../assets/retailers/intermarche.png'),
  'courses-u': require('../../../assets/retailers/courses-u.png'),
}

function DrivePreview({ children, reduceMotion }: { children: ReactNode; reduceMotion: boolean }) {
  const [progress] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (reduceMotion) return
    const reveal = Animated.timing(progress, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    })
    reveal.start()
    return () => reveal.stop()
  }, [progress, reduceMotion])

  return (
    <Animated.View style={reduceMotion ? undefined : {
      opacity: progress,
      transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }],
    }}>
      {children}
    </Animated.View>
  )
}

export function DriveExport({ items, palette, householdId }: {
  items: readonly ShoppingItem[]
  palette: SoftPalette
  householdId: string
}) {
  const { t } = useTranslation()
  const reduceMotion = useReduceMotion()
  const activeAction = useRef<symbol | null>(null)
  const [pending, setPending] = useState<'copy' | 'open' | null>(null)
  const [providerId, setProviderId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [preview, setPreview] = useState(false)
  const [feedback, setFeedback] = useState<"copied" | "copy_failed" | "open_failed" | null>(null)
  const provider = groceryDrives.find((entry) => entry.id === providerId)
  const list = formatDriveList(items)

  async function perform(action: "copy" | "open") {
    if (activeAction.current || !list || (action === 'open' && !provider)) return
    const request = Symbol(action)
    activeAction.current = request
    setPending(action)
    const started = Date.now()
    const operation = `shopping.drive.${action}`
    const attributes = () => ({
      householdId,
      "business.itemsCount": items.length,
      durationMs: Date.now() - started,
    })
    setFeedback(null)
    try {
      if (action === "open" && provider) await Linking.openURL(provider.storefront)
      else {
        const copied = await Clipboard.setStringAsync(list)
        if (!copied) throw new Error("clipboard_unavailable")
        if (activeAction.current === request) setFeedback("copied")
      }
      getTelemetry().recordEvent?.(operation, "success", { attributes: attributes() })
    } catch (error) {
      if (activeAction.current === request) {
        setFeedback(action === "copy" ? "copy_failed" : "open_failed")
        if (action === "copy") setPreview(true)
      }
      getTelemetry().recordError("Drive export action failed", {
        error, attributes: { ...attributes(), "app.operation": operation },
      })
    } finally {
      if (activeAction.current === request) {
        activeAction.current = null
        setPending(null)
      }
    }
  }

  const feedbackLabel = feedback ? t(`shopping-plan.${feedback}`) : null
  useEffect(() => {
    if (expanded && feedbackLabel && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(feedbackLabel)
    }
  }, [expanded, feedbackLabel])

  if (!list) return null
  return (
    <>
      <Pressable testID="shopping-list-drive" accessibilityRole="button"
        accessibilityLabel={t('shopping-plan.open_drive')} onPress={() => setExpanded(true)}>
        <XStack minHeight={48} paddingHorizontal="$3" borderRadius={999} alignItems="center"
          justifyContent="center" gap="$1.5" backgroundColor={palette.cream}>
          <YStack width={20} height={20} flexShrink={0} alignItems="center" justifyContent="center">
            <StoreIcon size={19} color={palette.ink} />
          </YStack>
          <Text fontSize={13} fontWeight="800" color={palette.ink}>{t('shopping-plan.drive_label')}</Text>
        </XStack>
      </Pressable>
      <ActionSheet
        visible={expanded}
        closeLabel={t('shopping-plan.close')}
        options={[]}
        onClose={() => {
          activeAction.current = null
          setPending(null)
          setExpanded(false)
          setPreview(false)
          setFeedback(null)
        }}
      >
        <Text accessibilityRole="header" fontSize={21} lineHeight={27} fontWeight="800"
          paddingTop="$1" color={palette.ink}>
          {t('shopping-plan.open_drive')}
        </Text>
        <YStack borderRadius={14} overflow="hidden" backgroundColor={palette.gradientBottom}
          accessibilityRole="radiogroup" accessibilityLabel={t('shopping-plan.choose_drive')}>
          {groceryDrives.map((entry, index) => {
            const selected = entry.id === providerId
            const logo = retailerLogos[entry.id]
            return (
              <Pressable key={entry.id} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: pending !== null }}
                accessibilityLabel={entry.name} disabled={pending !== null} onPress={() => { setProviderId(entry.id); if (feedback === 'open_failed') setFeedback(null) }}>
                <XStack minHeight={52} alignItems="center" gap="$3" paddingHorizontal="$3" paddingVertical="$1"
                  borderTopWidth={index === 0 ? 0 : 1} borderColor={palette.creamPillEdge}
                  backgroundColor={selected ? palette.mintPale : palette.gradientBottom}>
                  <YStack width={52} height={32} flexShrink={0} backgroundColor={logo ? "#FFF" : palette.cream} borderRadius={8}
                    alignItems="center" justifyContent="center">
                    {logo ? (
                      <Image source={logo} style={{ width: 44, height: 26 }}
                        resizeMode="contain" accessible={false} />
                    ) : <StoreIcon size={17} color={palette.ink} />}
                  </YStack>
                  <Text flex={1} fontSize={14} fontWeight="700" color={palette.ink}>{entry.name}</Text>
                  {selected && <CheckIcon size={18} color={palette.mintPaleText} />}
                </XStack>
              </Pressable>
            )
          })}
        </YStack>
        <YStack borderRadius={12} overflow="hidden" backgroundColor={palette.paperCard}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: preview }}
            accessibilityLabel={t(preview ? 'shopping-plan.hide_drive_items' : 'shopping-plan.show_drive_items')}
            onPress={() => setPreview(!preview)}>
            <XStack gap="$2" minHeight={48} alignItems="center" paddingHorizontal="$3">
              <Text flex={1} fontSize={13} fontWeight="700" color={palette.ink}>
                {t('shopping-plan.drive_items', { count: items.length })}
              </Text>
              {preview
                ? <ChevronDownIcon size={16} color={palette.ink} />
                : <ChevronRightIcon size={16} color={palette.ink} />}
            </XStack>
          </Pressable>
          {preview && (
            <DrivePreview reduceMotion={reduceMotion}>
              <Text selectable fontSize={13} lineHeight={20} color={palette.ink}
                paddingHorizontal="$3" paddingBottom="$3">{list}</Text>
            </DrivePreview>
          )}
        </YStack>
        <PillButton label={t('shopping-plan.copy')} palette={palette} fullWidth
          disabled={pending !== null} busy={pending === 'copy'}
          icon={(color) => <CopyIcon size={16} color={color} />} onPress={() => void perform('copy')} />
        {feedback && feedback !== 'open_failed' && (
          <Text accessibilityLiveRegion="polite" fontSize={13} paddingHorizontal="$2"
            color={feedback === 'copied' ? palette.mintPaleText : palette.expiredText}>
            {feedbackLabel}
          </Text>
        )}
        <Pressable accessibilityRole="link"
          accessibilityState={{ disabled: !provider || Boolean(provider.capabilities.writeBasket) || pending !== null, busy: pending === 'open' }}
          disabled={!provider || Boolean(provider.capabilities.writeBasket) || pending !== null}
          onPress={() => void perform('open')}>
          <XStack minHeight={48} alignItems="center" justifyContent="center" gap="$2" paddingHorizontal="$2"
            opacity={provider && !provider.capabilities.writeBasket ? 1 : 0.6}>
            <LinkIcon size={16} color={palette.ink} />
            <Text flexShrink={1} fontSize={14} fontWeight="700" color={palette.ink}>
              {provider ? t('shopping-plan.visit_drive', { name: provider.name }) : t('shopping-plan.open_retailer')}
            </Text>
          </XStack>
        </Pressable>
        {feedback === 'open_failed' && (
          <Text accessibilityLiveRegion="polite" fontSize={13} paddingHorizontal="$2" color={palette.expiredText}>
            {feedbackLabel}
          </Text>
        )}
      </ActionSheet>
    </>
  )
}
