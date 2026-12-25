import { useTranslation } from '../../i18n/index.js'
import { router } from 'expo-router'
import { Text, YStack } from '../shared/tamagui-typed.js'
import { AuthButton } from '../identity/auth-button.js'
import { ClockIcon } from '../dashboard/dashboard-icons.js'
import type { SoftPalette } from '../dashboard/soft-palette.js'

/** End of the wait for a scan that will not show up: already imported, expired, or out of reach. */
export function ScanUnavailable({ palette, onRetry }: { palette: SoftPalette; onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <YStack flex={1} minHeight={0} alignItems="center">
      <YStack flex={1} alignItems="center" justifyContent="center" gap="$3" paddingTop="$6">
        <YStack width={64} height={64} borderRadius={999} backgroundColor={palette.soonBg} alignItems="center" justifyContent="center">
          <ClockIcon size={30} color={palette.soonText} />
        </YStack>
        <Text testID="scan-unavailable" fontSize={17} fontWeight="800" color={palette.ink} textAlign="center">
          {t('job.scan_unavailable')}
        </Text>
        <Text fontSize={13} fontWeight="500" color={palette.inkSecondary} textAlign="center" maxWidth={320} accessibilityLiveRegion="polite">
          {t('job.scan_unavailable_explanation')}
        </Text>
      </YStack>
      <YStack width="100%" gap="$2" paddingBottom="$2">
        <AuthButton testID="scan-unavailable-open-fridge" label={t('fridge.view_pantry')} onPress={() => router.replace('/(tabs)/fridge')} />
        <AuthButton testID="scan-unavailable-retry" label={t('dashboard.try_again')} variant="secondary" onPress={onRetry} />
      </YStack>
    </YStack>
  )
}
