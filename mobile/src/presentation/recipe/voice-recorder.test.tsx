import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { ThemeProvider } from '../shared/theme-provider.js'
import { lightPaletteForTests } from '../dashboard/soft-palette.js'
import { VoiceRecorder, formatElapsed, CANCEL_SLIDE_PX } from './voice-recorder.js'
import { normalizeMetering, MAX_RECORDING_MS } from './use-voice-recording.js'

const recorder = {
  prepareToRecordAsync: jest.fn().mockResolvedValue(undefined),
  record: jest.fn(),
  stop: jest.fn().mockResolvedValue(undefined),
  uri: 'file://recording.m4a',
}
let recorderState = { isRecording: false, durationMillis: 0, metering: -160 }
const permission = { granted: true }

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: jest.fn(() => Promise.resolve(permission)),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioRecorder: () => recorder,
  useAudioRecorderState: () => recorderState,
}))
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Medium: 'medium', Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}))

function touch(dx = 0) {
  return {
    nativeEvent: { touches: [{ pageX: 200 + dx, pageY: 0 }], changedTouches: [], pageX: 200 + dx, pageY: 0, timestamp: Date.now() },
    touchHistory: { mostRecentTimeStamp: Date.now(), numberActiveTouches: 1, indexOfSingleActiveTouch: 0, touchBank: [] },
  }
}

function renderRecorder(onRecorded = jest.fn()) {
  const view = render(
    <ThemeProvider>
      <VoiceRecorder palette={lightPaletteForTests} onRecorded={onRecorded} />
    </ThemeProvider>,
  )
  return { view, onRecorded }
}

beforeEach(() => {
  jest.clearAllMocks()
  recorderState = { isRecording: false, durationMillis: 0, metering: -160 }
  permission.granted = true
})

test('formatElapsed renders m:ss', () => {
  expect(formatElapsed(0)).toBe('0:00')
  expect(formatElapsed(65_400)).toBe('1:05')
})

test('normalizeMetering maps dBFS to 0..1', () => {
  expect(normalizeMetering(-160)).toBe(0)
  expect(normalizeMetering(0)).toBe(1)
  expect(normalizeMetering(-30)).toBeCloseTo(0.5)
  expect(normalizeMetering(undefined)).toBe(0)
})

test('holding the mic records and shows the timer; releasing sends the take', async () => {
  const { view, onRecorded } = renderRecorder()
  const mic = (await view).getByTestId('voice-recorder-mic')

  await act(async () => fireEvent(mic, 'responderGrant', touch()))
  await waitFor(async () => expect((await view).getByTestId('voice-recorder-timer')).toBeTruthy())
  expect((await view).getByTestId('voice-recorder-timer').props.children).toBe('0:00')
  expect(recorder.record).toHaveBeenCalledTimes(1)

  await act(async () => fireEvent(mic, 'responderRelease', touch()))
  await waitFor(() => expect(onRecorded).toHaveBeenCalledWith('file://recording.m4a'))
})

test('sliding left past the threshold cancels without sending', async () => {
  const { view, onRecorded } = renderRecorder()
  const mic = (await view).getByTestId('voice-recorder-mic')

  await act(async () => fireEvent(mic, 'responderGrant', touch()))
  await waitFor(async () => expect((await view).getByTestId('voice-recorder-timer')).toBeTruthy())
  await act(async () => fireEvent(mic, 'responderMove', { ...touch(-CANCEL_SLIDE_PX - 10), dx: -CANCEL_SLIDE_PX - 10 }))
  await act(async () => fireEvent(mic, 'responderRelease', touch(-CANCEL_SLIDE_PX - 10)))

  expect(onRecorded).not.toHaveBeenCalled()
})

test('stops on its own at 5 minutes and sends the take', async () => {
  const { view, onRecorded } = renderRecorder()
  const mic = (await view).getByTestId('voice-recorder-mic')
  await act(async () => fireEvent(mic, 'responderGrant', touch()))
  await waitFor(async () => expect((await view).getByTestId('voice-recorder-timer')).toBeTruthy())

  recorderState = { isRecording: true, durationMillis: MAX_RECORDING_MS, metering: -20 }
  ;(await view).rerender(
    <ThemeProvider>
      <VoiceRecorder palette={lightPaletteForTests} onRecorded={onRecorded} />
    </ThemeProvider>,
  )
  await waitFor(() => expect(onRecorded).toHaveBeenCalledWith('file://recording.m4a'))
})

test('a refused microphone says so and records nothing', async () => {
  permission.granted = false
  const { view } = renderRecorder()
  const mic = (await view).getByTestId('voice-recorder-mic')
  await act(async () => fireEvent(mic, 'responderGrant', touch()))
  await waitFor(async () => expect((await view).getByText(/Micro refusé/)).toBeTruthy())
  expect(recorder.record).not.toHaveBeenCalled()
})

test('releasing before the recorder has started throws the take away', async () => {
  let grant!: (value: { granted: boolean }) => void
  const audio = jest.requireMock('expo-audio')
  audio.requestRecordingPermissionsAsync.mockImplementationOnce(
    () => new Promise((resolve) => { grant = resolve }),
  )
  const { view, onRecorded } = renderRecorder()
  const mic = (await view).getByTestId('voice-recorder-mic')

  await act(async () => fireEvent(mic, 'responderGrant', touch()))
  // The permission dialog steals the gesture before recording starts.
  await act(async () => fireEvent(mic, 'responderTerminate', touch()))
  await act(async () => grant({ granted: true }))

  await waitFor(() => expect(recorder.stop).toHaveBeenCalled())
  expect((await view).queryByTestId('voice-recorder-timer')).toBeNull()
  expect(onRecorded).not.toHaveBeenCalled()
})
