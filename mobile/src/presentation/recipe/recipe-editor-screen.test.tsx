import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from 'expo-router'
import { ConnectorProvider } from '../../application/shared/connector-context.js'
import { FakeFridgeConnector } from '../../infrastructure/fake/fake-fridge-connector.js'
import { fakeAiSettings } from '../../infrastructure/fake/fixtures/ai-settings.fixture.js'
import { ThemeProvider } from '../shared/theme-provider.js'
import { RecipeEditorScreen } from './recipe-editor-screen.js'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canDismiss: () => true },
  usePreventRemove: (prevent: boolean, callback: () => void) => mockPreventRemove(prevent, callback),
}))
const mockPreventRemove = jest.fn()

// The recorder's own gesture is covered by voice-recorder.test.tsx; here it is
// a button that "records" one take, so the screen's wiring is what's tested.
jest.mock('./voice-recorder.js', () => {
  const { Pressable, Text } = jest.requireActual('react-native')
  return {
    VoiceRecorder: ({ onRecorded }: { onRecorded: (uri: string) => void }) => (
      <Pressable testID="voice-recorder-mic" onPress={() => onRecorded('file://take.m4a')}>
        <Text>mic</Text>
      </Pressable>
    ),
  }
})

function renderEditor(connector = new FakeFridgeConnector({ aiLatencyMs: 0, latencyMs: 0 })) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ConnectorProvider connector={connector}>
          <RecipeEditorScreen />
        </ConnectorProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
  return connector
}

beforeEach(() => jest.clearAllMocks())

test('a recipe typed by hand saves once, without any AI call', async () => {
  const connector = new FakeFridgeConnector({ aiLatencyMs: 0, latencyMs: 0 })
  const save = jest.spyOn(connector, 'saveRecipe')
  const parseText = jest.spyOn(connector, 'parseRecipeText')
  renderEditor(connector)

  fireEvent.changeText(screen.getByTestId('recipe-editor-title'), 'Salade')
  fireEvent.changeText(screen.getByTestId('recipe-editor-ingredient-0-label'), 'Tomate')
  fireEvent.changeText(screen.getByTestId('recipe-editor-ingredient-0-quantity'), '3')
  fireEvent.changeText(screen.getByTestId('recipe-editor-step-0'), 'Couper.')
  fireEvent.press(screen.getByTestId('recipe-editor-save'))

  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(save.mock.calls[0][0]).toMatchObject({ title: 'Salade', instructions: '1. Couper.' })
  expect(parseText).not.toHaveBeenCalled()
  await waitFor(() => expect(router.push).toHaveBeenCalled())
})

test('dictation fills the form and saves nothing until "Enregistrer"', async () => {
  const connector = new FakeFridgeConnector({ aiLatencyMs: 0, latencyMs: 0 })
  const save = jest.spyOn(connector, 'saveRecipe')
  renderEditor(connector)

  fireEvent.press(await screen.findByTestId('voice-recorder-mic'))

  await waitFor(() => expect(screen.getByTestId('recipe-editor-title').props.value).toBe('Crêpes de grand-mère'))
  expect(save).not.toHaveBeenCalled()
  // "Sel" came back without a quantity: flagged, not invented.
  expect(screen.getByTestId('recipe-editor-ingredient-3-uncertain')).toBeTruthy()
  expect(screen.getByTestId('recipe-editor-ingredient-3-quantity').props.value).toBe('')
})

test('an uncertain quantity does not block saving', async () => {
  const connector = new FakeFridgeConnector({ aiLatencyMs: 0, latencyMs: 0 })
  const save = jest.spyOn(connector, 'saveRecipe')
  renderEditor(connector)

  fireEvent.press(await screen.findByTestId('voice-recorder-mic'))
  await waitFor(() => expect(screen.getByTestId('recipe-editor-ingredient-3-uncertain')).toBeTruthy())
  fireEvent.press(screen.getByTestId('recipe-editor-save'))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
})

test('without audio dictation the mic is absent and pasting is offered', async () => {
  const connector = new FakeFridgeConnector({ aiLatencyMs: 0, latencyMs: 0 })
  jest.spyOn(connector, 'getAiSettings').mockResolvedValue({ ...fakeAiSettings, capabilities: { audioDictation: false } })
  const parseText = jest.spyOn(connector, 'parseRecipeText')
  renderEditor(connector)

  const paste = await screen.findByTestId('recipe-editor-paste')
  expect(screen.queryByTestId('voice-recorder-mic')).toBeNull()
  fireEvent.changeText(paste, 'Crêpes pour 4…')
  fireEvent.press(screen.getByTestId('recipe-editor-analyze'))
  await waitFor(() => expect(parseText).toHaveBeenCalledWith('Crêpes pour 4…'))
})

test('leaving with unsaved changes is guarded', async () => {
  renderEditor()
  expect(mockPreventRemove.mock.calls.at(-1)![0]).toBe(false)
  fireEvent.changeText(screen.getByTestId('recipe-editor-title'), 'Brouillon')
  await waitFor(() => expect(mockPreventRemove.mock.calls.at(-1)![0]).toBe(true))
})

test('save is disabled while the title is empty', () => {
  renderEditor()
  fireEvent.changeText(screen.getByTestId('recipe-editor-ingredient-0-label'), 'Tomate')
  fireEvent.changeText(screen.getByTestId('recipe-editor-step-0'), 'Couper.')
  expect(screen.getByTestId('recipe-editor-save')).toBeDisabled()
})
