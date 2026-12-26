import { lazy, Suspense } from 'react'
import { View } from 'react-native'

// Decorative: a visitor who loses the network keeps an empty space, not an error.
const Player = lazy<typeof import('./empty-state-lottie-player.js').default>(() =>
  import('./empty-state-lottie-player.js').catch(() => ({ default: () => <View /> })),
)

/** The animated illustration of an empty library, loaded only when one is shown. */
export function EmptyStateLottie({
  animation,
  size = 96,
}: {
  animation: 'recipes' | 'shopping-list'
  size?: number
}) {
  return (
    // The space is held from the first frame, so nothing moves when it arrives.
    <View style={{ width: size, height: size }}>
      <Suspense fallback={null}>
        <Player animation={animation} size={size} />
      </Suspense>
    </View>
  )
}
