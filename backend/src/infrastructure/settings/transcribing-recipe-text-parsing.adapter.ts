import type { AiLanguage } from '#domain/shared/ai-language'
import type {
  RecipeAudioInput,
  RecipeTextParsingPort,
} from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { TranscriptionPort } from '#domain/recipe/interfaces/transcription-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import { EmptyRecipeDictationError } from '#domain/recipe/recipe-text-parsing.errors'

/** Gives a text-only provider audio support by transcribing first. */
export class TranscribingRecipeTextParsingAdapter implements RecipeTextParsingPort {
  readonly supportsAudio = true

  constructor(
    private readonly inner: RecipeTextParsingPort,
    private readonly transcription: TranscriptionPort,
  ) {}

  parseText(input: { text: string; language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    return this.inner.parseText(input)
  }

  async parseAudio({
    language,
    ...audio
  }: RecipeAudioInput & { language?: AiLanguage }): Promise<ParsedRecipeDraft> {
    const text = await this.transcription.transcribe(audio)
    if (!text.trim()) throw new EmptyRecipeDictationError('empty transcript')
    return this.inner.parseText({ text, language })
  }
}
