import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { getServerUrl, OFFICIAL_SERVER_URL } from '../../application/shared/server-config.js'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { ThemeProvider } from '../shared/theme-provider.js'
import { ServerChoiceScreen } from './server-choice-screen.js'

jest.mock('../../application/shared/server-config.js', () => ({
  ...jest.requireActual('../../application/shared/server-config.js'),
  getServerUrl: jest.fn(),
}))

async function renderAfterStartupFailure(serverUrl: string) {
  jest.mocked(getServerUrl).mockReturnValue(serverUrl)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await expect(queryClient.fetchQuery({
    queryKey: ['session'],
    queryFn: async () => { throw new Error('Unreachable') },
  })).rejects.toThrow('Unreachable')

  const connector = new FakeFridgeConnector()
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } }}>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <ConnectorProvider connector={connector}>
            <ServerChoiceScreen onDone={jest.fn()} />
          </ConnectorProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  )
}

test('the official startup failure offers a retry and allows entering a self-hosted address', async () => {
  await renderAfterStartupFailure(OFFICIAL_SERVER_URL)

  await fireEvent.press(screen.getByTestId('server-choice-self-hosted'))
  await fireEvent.changeText(screen.getByTestId('server-choice-url'), 'https://fridge.example.com')
  await fireEvent.press(screen.getByTestId('server-choice-retry-official'))

  await waitFor(() => expect(screen.queryByTestId('server-choice-retry-official')).toBeNull())
  expect(screen.getByDisplayValue('https://fridge.example.com')).toBeTruthy()
})

test('a self-hosted startup failure does not show official recovery', async () => {
  await renderAfterStartupFailure('https://fridge.example.com')

  expect(screen.queryByTestId('server-choice-retry-official')).toBeNull()
  expect(screen.getByDisplayValue('https://fridge.example.com')).toBeTruthy()
})
