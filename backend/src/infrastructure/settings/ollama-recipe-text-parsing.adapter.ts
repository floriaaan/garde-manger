import type { AiLanguage } from '#domain/shared/ai-language'
import type { RecipeTextParsingPort } from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { buildRecipeTextParsingPrompt } from '#domain/recipe/recipe-text-parsing-prompt'
import { parseParsedRecipeDraftJson } from '#domain/recipe/parsed-recipe-draft-parser'
import {
  AudioDictationUnavailableError,
  RecipeTextParsingUnavailableError,
} from '#domain/recipe/recipe-text-parsing.errors'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'
import { fetchWithRetry } from './fetch-with-retry.js'

const FEATURE = 'recipe-text-parsing'

/** Text only — Ollama has no speech input; the registry may wrap it with a transcription service. */
export class OllamaRecipeTextParsingAdapter implements RecipeTextParsingPort {
  readonly supportsAudio = false

  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
  ) {}

  async parseText({ text, language }: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    if (!this.model) throw new RecipeTextParsingUnavailableError('ollama')

    let response: Response
    try {
      response = await fetchWithRetry(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          system: buildRecipeTextParsingPrompt(language),
          prompt: text,
          format: 'json',
          stream: false,
        }),
      })
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'ollama', error, `unreachable at ${this.baseUrl}`)
      throw new RecipeTextParsingUnavailableError('ollama')
    }
    if (!response.ok) {
      logAiAdapterFailure(FEATURE, 'ollama', new Error(`HTTP ${response.status}`))
      throw new RecipeTextParsingUnavailableError('ollama')
    }

    const body = (await response.json()) as { response?: string }
    const answer = body.response ?? ''
    try {
      return parseParsedRecipeDraftJson(answer)
    } catch (error) {
      logAiAdapterFailure(FEATURE, 'ollama', error, `answer length ${answer.length}`)
      throw error
    }
  }

  async parseAudio(): Promise<ParsedRecipeDraft> {
    throw new AudioDictationUnavailableError('ollama')
  }
}
