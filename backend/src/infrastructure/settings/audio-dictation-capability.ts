import env from '#start/env'
import type { AiProvider } from '#domain/settings/ai-provider.vo'

/** Which providers take audio natively — the one table both the registry and the settings read. */
const NATIVE_AUDIO: Record<AiProvider, boolean> = { gemini: true, openai: true, ollama: false }

export function transcriptionServiceUrl(): string {
  return env.get('TRANSCRIPTION_URL', '')
}

export function providerHasNativeAudio(provider: AiProvider): boolean {
  return NATIVE_AUDIO[provider]
}

/** Whether recipe dictation by audio works with this provider on this instance. */
export function providerSupportsAudioDictation(provider: AiProvider): boolean {
  return providerHasNativeAudio(provider) || transcriptionServiceUrl() !== ''
}
