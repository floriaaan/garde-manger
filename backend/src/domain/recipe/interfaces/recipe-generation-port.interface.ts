import type { AiLanguage } from '#domain/shared/ai-language'
import type { RecipeDraft } from '../recipe-draft.js'

export interface RecipeGenerationProduct {
  name: string
  category: string
  expiresAt: Date | null
}

export interface RecipeGenerationContext {
  products: RecipeGenerationProduct[]
  prompt?: string
  language?: AiLanguage
  prioritizeExpiringSoon: boolean
  /** Same contract as `ReceiptExtractionPort`. */
  signal?: AbortSignal
}

export interface RecipeGenerationPort {
  generate(context: RecipeGenerationContext): Promise<RecipeDraft[]>
}
