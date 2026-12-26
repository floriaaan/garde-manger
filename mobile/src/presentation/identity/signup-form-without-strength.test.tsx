import { render, screen, fireEvent, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { ThemeProvider } from '../shared/theme-provider.js'
import { SignupForm } from './signup-form.js'

// The strength dictionary loads on its own: here its download fails.
jest.mock('./load-password-estimator.js', () => ({
  loadPasswordEstimator: () => Promise.reject(new Error('file not reachable')),
}))

test('an account can be created when the strength meter never loads', async () => {
  const onSuccess = jest.fn()
  await render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ConnectorProvider connector={new FakeFridgeConnector()}><SignupForm onSuccess={onSuccess} /></ConnectorProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
  await fireEvent.changeText(screen.getByTestId('signup-name'), 'Alice')
  await fireEvent.changeText(screen.getByTestId('signup-email'), 'alice@example.com')
  await fireEvent.changeText(screen.getByTestId('signup-password'), 'correct-horse-battery-staple')
  await fireEvent.press(screen.getByTestId('signup-submit'))
  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
  expect(screen.queryByText(/Force du mot de passe/)).toBeNull()
})
