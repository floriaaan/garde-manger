import type { AiLanguage } from '#domain/shared/ai-language'
import type { ParsedRecipeDraft } from '../parsed-recipe-draft.js'

export interface RecipeAudioInput {
  buffer: Buffer
  mimeType: string
}

export interface RecipeTextParsingPort {
  /** `false` when `parseAudio` would throw `AudioDictationUnavailableError`. */
  readonly supportsAudio: boolean
  parseText(input: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft>
  parseAudio(input: RecipeAudioInput & { language?: AiLanguage }): Promise<ParsedRecipeDraft>
}
