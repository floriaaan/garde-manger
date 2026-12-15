import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import * as SecureStore from 'expo-secure-store'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { ThemeProvider } from '../shared/theme-provider.js'
import { DebugScreen } from './debug-screen.js'
import { getLocaleOverride, i18n, setLocaleOverride } from '../../i18n/index.js'
import { setOfflineSimulation } from '../../application/shared/connectivity-simulation.js'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useFocusEffect: jest.fn(),
}))
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}))

afterEach(async () => { await act(() => setOfflineSimulation(false)); setLocaleOverride(null) })

test('switches rendered labels immediately and returns to the system locale', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(<ThemeProvider><QueryClientProvider client={client}>
    <ConnectorProvider connector={new FakeFridgeConnector()}><DebugScreen /></ConnectorProvider>
  </QueryClientProvider></ThemeProvider>)

  expect(screen.getByTestId('debug-locale-system').props.accessibilityState.selected).toBe(true)
  await fireEvent.press(screen.getByTestId('debug-locale-en'))
  await waitFor(() => expect(screen.getByText('Current server')).toBeTruthy())
  expect(screen.getByText('Scan a receipt')).toBeTruthy()
  expect(screen.getByTestId('debug-locale-en').props.accessibilityState.selected).toBe(true)
  expect(i18n.language).toBe('en')

  await fireEvent.press(screen.getByTestId('debug-locale-fr'))
  await waitFor(() => expect(screen.getByText('Serveur actuel')).toBeTruthy())
  expect(screen.getByText('Scanner un ticket')).toBeTruthy()
  expect(getLocaleOverride()).toBe('fr')

  await fireEvent.press(screen.getByTestId('debug-locale-system'))
  expect(getLocaleOverride()).toBeNull()
  expect(screen.getByTestId('debug-locale-system').props.accessibilityState.selected).toBe(true)
  client.clear()
})

test('replays onboarding from debug without resetting the session', async () => {
  const connector = new FakeFridgeConnector()
  await connector.signInSocial()
  const signOut = jest.spyOn(connector, 'signOut')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(<ThemeProvider><QueryClientProvider client={client}>
    <ConnectorProvider connector={connector}><DebugScreen /></ConnectorProvider>
  </QueryClientProvider></ThemeProvider>)

  await waitFor(() => expect(screen.getByTestId('debug-replay-onboarding')).not.toBeDisabled())
  await fireEvent.press(screen.getByTestId('debug-replay-onboarding'))

  await waitFor(() => expect(router.navigate).toHaveBeenCalledWith('/(tabs)'))
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('garde-manger.first-run-tour.armed', '1')
  expect(signOut).not.toHaveBeenCalled()
  client.clear()
})

test('the native debug switch toggles the session-only disconnection simulation', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = await render(<ThemeProvider><QueryClientProvider client={client}>
    <ConnectorProvider connector={new FakeFridgeConnector()}><DebugScreen /></ConnectorProvider>
  </QueryClientProvider></ThemeProvider>)
  const control = () => screen.getByRole('switch', { name: 'Simuler une déconnexion' })
  expect(control().props.value).toBe(false)
  await fireEvent(control(), 'valueChange', true)
  expect(control().props.value).toBe(true)
  await fireEvent(control(), 'valueChange', false)
  expect(control().props.value).toBe(false)
  await view.unmount()
  client.clear()
})
