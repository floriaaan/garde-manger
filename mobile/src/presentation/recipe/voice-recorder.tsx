import { useCallback, useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated, PanResponder, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import Svg, { Path, Rect } from 'react-native-svg'
import { useTranslation } from '../../i18n/index.js'
import { Text, XStack, YStack } from '../shared/tamagui-typed.js'
import { haptic } from '../shared/haptics.js'
import type { SoftPalette } from '../dashboard/soft-palette.js'
import { LEVEL_BAR_COUNT, useVoiceRecording } from './use-voice-recording.js'

/** How far left (px) a held finger must slide to throw the take away. */
export const CANCEL_SLIDE_PX = 90

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
}

function MicGlyph({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="9" y="2" width="6" height="12" rx="3" stroke={color} />
      <Path d="M19 10v1a7 7 0 0 1-14 0v-1" stroke={color} />
      <Path d="M12 18v4" stroke={color} />
    </Svg>
  )
}

/**
 * The voice-message gesture people already know — hold the mic, talk, release
 * to send, slide left to cancel — drawn in garde-manger's own material: the
 * lime accent for the mic, cream for the recording pill, `expiredText` for
 * the live dot. Copies no particular messenger.
 */
export function VoiceRecorder({
  palette,
  onRecorded,
  disabled = false,
}: {
  palette: SoftPalette
  onRecorded: (uri: string) => void
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const onAutoStop = useCallback((uri: string | null) => {
    haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
    if (uri) onRecorded(uri)
  }, [onRecorded])
  const { state, elapsedMs, levels, start, stop, cancel } = useVoiceRecording(onAutoStop)

  const slide = useRef(new Animated.Value(0)).current
  const scale = useRef(new Animated.Value(1)).current
  const pulse = useRef(new Animated.Value(1)).current
  const cancelled = useRef(false)
  // Set as soon as the finger leaves (or the gesture is stolen, e.g. by the
  // permission dialog): a `start()` still awaiting permission/prepare must
  // then throw its take away instead of recording with nobody holding.
  const released = useRef(true)
  const reduceMotion = useRef(false)

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => (reduceMotion.current = value))
  }, [])

  useEffect(() => {
    if (state !== 'recording' || reduceMotion.current) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.3, duration: 600, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [state, pulse])

  const begin = useCallback(async () => {
    if (disabled) return
    cancelled.current = false
    released.current = false
    haptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium))
    if (!reduceMotion.current) Animated.spring(scale, { toValue: 1.25, useNativeDriver: true }).start()
    await start()
    if (released.current) await cancel()
  }, [cancel, disabled, scale, start])

  const finish = useCallback(async () => {
    released.current = true
    Animated.spring(scale, { toValue: 1, useNativeDriver: true }).start()
    Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start()
    if (cancelled.current) return
    const uri = await stop()
    if (uri) {
      haptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
      onRecorded(uri)
    }
  }, [onRecorded, scale, slide, stop])

  const discard = useCallback(async () => {
    cancelled.current = true
    released.current = true
    haptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))
    Animated.spring(scale, { toValue: 1, useNativeDriver: true }).start()
    Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start()
    await cancel()
  }, [cancel, scale, slide])

  const beginRef = useRef(begin)
  const finishRef = useRef(finish)
  const discardRef = useRef(discard)
  beginRef.current = begin
  finishRef.current = finish
  discardRef.current = discard
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !disabledRef.current,
    onPanResponderGrant: () => void beginRef.current(),
    onPanResponderMove: (_, gesture) => {
      if (cancelled.current) return
      slide.setValue(Math.min(0, gesture.dx))
      if (gesture.dx < -CANCEL_SLIDE_PX) void discardRef.current()
    },
    onPanResponderRelease: () => void finishRef.current(),
    onPanResponderTerminate: () => void finishRef.current(),
  })).current

  const recording = state === 'recording'
  const bars = Array.from({ length: LEVEL_BAR_COUNT }, (_, i) => levels[i - (LEVEL_BAR_COUNT - levels.length)] ?? 0)

  return (
    <YStack gap="$2">
      <XStack alignItems="center" gap="$3">
        <XStack
          flex={1}
          minHeight={52}
          alignItems="center"
          gap="$3"
          paddingHorizontal="$4"
          borderRadius={26}
          backgroundColor={palette.cream}
        >
          {recording ? (
            <>
              <Animated.View style={{ opacity: pulse }}>
                <View testID="voice-recorder-live-dot" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: palette.expiredText }} />
              </Animated.View>
              <Text testID="voice-recorder-timer" fontSize={15} fontWeight="700" color={palette.ink} style={{ fontVariant: ['tabular-nums'] }}>
                {formatElapsed(elapsedMs)}
              </Text>
              <XStack flex={1} height={28} alignItems="center" gap={2} overflow="hidden">
                {bars.map((level, index) => (
                  <View
                    key={index}
                    style={{ flex: 1, height: 4 + level * 24, borderRadius: 2, backgroundColor: palette.ink, opacity: 0.25 + level * 0.75 }}
                  />
                ))}
              </XStack>
              <Text fontSize={12} fontWeight="600" color={palette.inkSecondary}>
                {t('recipe.dictation.slide_to_cancel')}
              </Text>
            </>
          ) : (
            <Text fontSize={14} fontWeight="600" color={palette.inkSecondary} flex={1}>
              {state === 'denied' ? t('recipe.dictation.microphone_denied') : t('recipe.dictation.hold_to_record')}
            </Text>
          )}
        </XStack>
        <Animated.View
          {...responder.panHandlers}
          testID="voice-recorder-mic"
          accessibilityRole="button"
          accessibilityLabel={t('recipe.dictation.hold_to_record')}
          accessibilityState={{ disabled }}
          style={{
            width: 52,
            height: 52,
            borderRadius: 26,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.accentLime,
            opacity: disabled ? 0.5 : 1,
            transform: [{ translateX: slide }, { scale }],
          }}
        >
          <MicGlyph size={22} color={palette.accentLimeText} />
        </Animated.View>
      </XStack>
    </YStack>
  )
}
