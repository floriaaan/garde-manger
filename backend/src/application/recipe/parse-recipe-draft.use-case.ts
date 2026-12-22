import type { UseCase } from '#application/shared/use-case'
import type {
  RecipeAudioInput,
  RecipeTextParsingPort,
} from '#domain/recipe/interfaces/recipe-text-parsing-port.interface'
import type { ParsedRecipeDraft } from '#domain/recipe/parsed-recipe-draft'
import type { AiLanguage } from '#domain/shared/ai-language'
import {
  AudioDictationUnavailableError,
  EmptyRecipeDictationError,
  RecipeTextParsingFailedError,
  RecipeTextParsingUnavailableError,
} from '#domain/recipe/recipe-text-parsing.errors'
import { AiQuotaExceededError } from '#domain/settings/ai-quota-exceeded.error'
import { Result } from '#domain/shared/result'
import type { Result as ResultType } from '#domain/shared/result'

export interface ParseRecipeDraftInput {
  householdId: string
  text?: string
  audio?: RecipeAudioInput
  language?: AiLanguage
}

export type ParseRecipeDraftError =
  | 'empty_recipe_text'
  | 'audio_dictation_unavailable'
  | 'recipe_parsing_failed'
  | 'provider_not_configured'
  | 'ai_quota_exceeded'

/**
 * Never persists: the draft goes back to the editor, and only
 * `POST /api/recipes` (SaveRecipe) keeps a recipe — the user always reviews.
 */
export class ParseRecipeDraft implements UseCase<
  ParseRecipeDraftInput,
  ResultType<ParsedRecipeDraft, ParseRecipeDraftError>
> {
  constructor(
    private readonly resolvePort: (householdId: string) => Promise<RecipeTextParsingPort>,
  ) {}

  async execute(
    input: ParseRecipeDraftInput,
  ): Promise<ResultType<ParsedRecipeDraft, ParseRecipeDraftError>> {
    const text = input.text?.trim()
    if (!input.audio && !text) return Result.err('empty_recipe_text')

    try {
      const port = await this.resolvePort(input.householdId)
      if (input.audio) {
        if (!port.supportsAudio) return Result.err('audio_dictation_unavailable')
        return Result.ok(await port.parseAudio({ ...input.audio, language: input.language }))
      }
      return Result.ok(await port.parseText({ text: text!, language: input.language }))
    } catch (error) {
      if (error instanceof AiQuotaExceededError) return Result.err('ai_quota_exceeded')
      if (error instanceof RecipeTextParsingUnavailableError) {
        return Result.err('provider_not_configured')
      }
      if (error instanceof AudioDictationUnavailableError) {
        return Result.err('audio_dictation_unavailable')
      }
      if (error instanceof EmptyRecipeDictationError) return Result.err('empty_recipe_text')
      if (error instanceof RecipeTextParsingFailedError) return Result.err('recipe_parsing_failed')
      // Provider SDK / transcription failures (network, 5xx, provider-side
      // limits): already logged by the adapter with their cause; the user
      // gets the same retryable 502, not an opaque 500.
      return Result.err('recipe_parsing_failed')
    }
  }
}
