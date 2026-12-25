import type {
  RecipeGenerationPort,
  RecipeGenerationContext,
} from '#domain/recipe/interfaces/recipe-generation-port.interface'
import type { RecipeDraft } from '#domain/recipe/recipe-draft'
import { buildRecipeGenerationPrompt } from '#domain/recipe/recipe-generation-prompt'
import { parseRecipeDraftsJson } from '#domain/recipe/recipe-draft-parser'
import { RecipeGenerationUnavailableError } from '#domain/recipe/recipe-generation.errors'
import { generateWithGemini } from './generate-with-gemini.js'
import { logAiAdapterFailure } from './log-ai-adapter-failure.js'

export class GeminiRecipeGenerationAdapter implements RecipeGenerationPort {
  constructor(private readonly apiKey: string) {}

  async generate(context: RecipeGenerationContext): Promise<RecipeDraft[]> {
    if (!this.apiKey) throw new RecipeGenerationUnavailableError('gemini')

    const text = await generateWithGemini(
      this.apiKey,
      'recipe-generation',
      [{ text: buildRecipeGenerationPrompt(context) }],
      context.signal,
    )

    try {
      return parseRecipeDraftsJson(text)
    } catch (error) {
      logAiAdapterFailure('recipe-generation', 'gemini', error, text.slice(0, 500))
      throw error
    }
  }
}
