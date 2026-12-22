import type { TranscriptionPort } from '#domain/recipe/interfaces/transcription-port.interface'
import type { RecipeAudioInput } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'
import { fetchWithRetry } from './fetch-with-retry.js'

/**
 * Optional speech-to-text service speaking the OpenAI `/audio/transcriptions`
 * dialect (self-hosted Whisper servers, speaches, LocalAI…). Configured via
 * `TRANSCRIPTION_URL` / `TRANSCRIPTION_MODEL` / `TRANSCRIPTION_API_KEY`.
 */
export class OpenAiCompatibleTranscriptionAdapter implements TranscriptionPort {
  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly apiKey: string,
  ) {}

  async transcribe({ buffer, mimeType }: RecipeAudioInput): Promise<string> {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), 'recipe.m4a')
    form.append('model', this.model)

    const response = await fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
      method: 'POST',
      headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {},
      body: form,
    }).catch((error: unknown) => {
      logAiAdapterFailure('transcription', 'openai-compatible', error, `unreachable at ${this.baseUrl}`)
      throw error
    })
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`)
      logAiAdapterFailure('transcription', 'openai-compatible', error)
      throw error
    }
    const body = (await response.json()) as { text?: string }
    return body.text ?? ''
  }
}
