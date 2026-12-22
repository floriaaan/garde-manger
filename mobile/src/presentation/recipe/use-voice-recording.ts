import { useCallback, useEffect, useRef, useState } from 'react'
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio'

/** Spec: a dictated recipe is capped at 5 minutes (≈ 10 MB in AAC). */
export const MAX_RECORDING_MS = 5 * 60 * 1000
/** How many level bars the waveform keeps — the most recent on the right. */
export const LEVEL_BAR_COUNT = 30

export type VoiceRecordingState = 'idle' | 'recording' | 'denied'

/** expo-audio meters in dBFS (≈ -160…0); a voice lives in the top 60 dB. */
export function normalizeMetering(db: number | undefined): number {
  if (db === undefined || !Number.isFinite(db)) return 0
  return Math.min(1, Math.max(0, (db + 60) / 60))
}

/**
 * Voice-message recording: `start` on press, `stop` on release hands back the
 * file URI, `cancel` throws the take away. Stops on its own at 5 minutes.
 */
export function useVoiceRecording(onAutoStop?: (uri: string | null) => void) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true })
  const status = useAudioRecorderState(recorder, 80)
  const [state, setState] = useState<VoiceRecordingState>('idle')
  const [levels, setLevels] = useState<number[]>([])
  const stateRef = useRef(state)
  stateRef.current = state

  // Feed the rolling waveform from the meter while recording.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (state !== 'recording') return
    setLevels((previous) => [...previous, normalizeMetering(status.metering)].slice(-LEVEL_BAR_COUNT))
  }, [state, status.metering, status.durationMillis])
  /* eslint-enable react-hooks/set-state-in-effect */

  const stop = useCallback(async (): Promise<string | null> => {
    if (stateRef.current !== 'recording') return null
    stateRef.current = 'idle'
    setState('idle')
    await recorder.stop()
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    return recorder.uri ?? null
  }, [recorder])

  useEffect(() => {
    if (state === 'recording' && status.durationMillis >= MAX_RECORDING_MS) {
      void stop().then((uri) => onAutoStop?.(uri))
    }
  }, [state, status.durationMillis, stop, onAutoStop])

  const start = useCallback(async () => {
    const permission = await requestRecordingPermissionsAsync()
    if (!permission.granted) {
      setState('denied')
      return
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    await recorder.prepareToRecordAsync()
    setLevels([])
    recorder.record()
    // Synchronously, so a release racing this start sees it and can cancel.
    stateRef.current = 'recording'
    setState('recording')
  }, [recorder])

  const cancel = useCallback(async () => {
    if (stateRef.current !== 'recording') return
    stateRef.current = 'idle'
    setState('idle')
    await recorder.stop()
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {})
    setLevels([])
  }, [recorder])

  return { state, elapsedMs: status.durationMillis ?? 0, levels, start, stop, cancel }
}
