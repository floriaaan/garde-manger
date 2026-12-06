// @testing-library/react-native v12.4+ (we're on v14) auto-extends Jest's `expect`
// with its matchers (toBeTruthy, toHaveTextContent, etc.) — the `extend-expect`
// subpath the brief specified no longer exists in this version and would fail to
// resolve. No import is needed here; this file is kept as the `setupFiles` entry
// point for any future global test setup.

// Tamagui components (YStack, Text, Button, Input…) call `getConfig()` at
// render time and throw "Missing tamagui config" unless `createTamagui()` has
// run first as a side effect. The app wires this by importing tamagui.config
// via ThemeProvider (src/app/_layout.tsx), but component tests (e.g.
// login-form.test.tsx) render a form directly without mounting ThemeProvider
// — so the config must be registered globally here instead.
import './tamagui.config'

// Keep the existing French assertions deterministic, independent of the host OS.
// Locale-specific tests override this getter to exercise English and fallback.
jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [{ languageTag: 'fr-FR', languageCode: 'fr' }]),
}))

type MockSwipeActions = (progress: { value: number }, translation: { value: number }, methods: { close: () => void }) => unknown

// Keep swipe actions testable without initializing a native worklet runtime.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const { createElement, Fragment } = jest.requireActual('react')
  return function MockSwipeable({ children, renderLeftActions, renderRightActions }: {
    children: unknown
    renderLeftActions?: MockSwipeActions
    renderRightActions?: MockSwipeActions
  }) {
    const closed = { value: 0 }
    const methods = { close: jest.fn() }
    return createElement(Fragment, null,
      renderLeftActions?.(closed, closed, methods),
      children,
      renderRightActions?.(closed, closed, methods),
    )
  }
})

// Remote avatars must not fetch over the network in component tests.
jest.mock('react-native-svg', () => {
  const actual = jest.requireActual('react-native-svg')
  const { createElement } = require('react')
  const { View } = require('react-native')
  function MockSvgUri(props: Record<string, unknown>) {
    return createElement(View, props)
  }
  return { ...actual, SvgUri: MockSvgUri }
})

// React Query's `notifyManager` batches subscriber notifications through a
// real `setTimeout(fn, 0)` by default — a macrotask nothing in RNTL's
// `waitFor`/`act` machinery waits on. A screen with more than one
// query/mutation (settings, home-assistant) can leave one of these timers
// still pending when a test ends; it then fires mid-setup of the *next*
// test in the same file, landing a state update outside any `act()` scope
// ("An update to X was not wrapped in act(...)", "overlapping act() calls")
// and intermittently making that next test's very first render query find
// nothing, even though the component it's querying was never broken.
// Notifying synchronously — React Query's own documented fix for test
// environments — removes the leftover timer entirely, so there is nothing
// left to bleed into the following test.
// import { notifyManager } from '@tanstack/react-query'
// notifyManager.setNotifyFunction((fn) => fn())
// notifyManager.setBatchNotifyFunction((fn) => fn())

// `@react-native-community/datetimepicker` is a native view (`DateField`, used
// by every expiry field) — under Jest it renders nothing testable and its real
// `onChange` only arrives from native code. This stand-in keeps the props on a
// host `View`, so a test picks a date the way a member does:
// `fireEvent(getByTestId('…-expires-at-picker'), 'change', { type: 'set' }, new Date(…))`.
jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react')
  const { View } = require('react-native')
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement(View, props),
  }
})

export {}

// Screens render sheet content inline in unit tests. Native navigation (which
// mounts a separate route on devices) is covered by native-sheet-store.test.ts.
jest.mock('./src/presentation/shared/action-sheet.js', () =>
  jest.requireActual('./src/presentation/shared/action-sheet.web.js'))
