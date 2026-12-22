/** Mirrors the backend's `ParsedRecipeDraft` — `POST /api/recipes/parse`'s answer, never persisted. */
export interface ParsedRecipeIngredient {
  label: string
  quantity: number | null
  unit: string | null
  /** The quantity was not stated clearly — surfaced to the user, never guessed. */
  uncertain: boolean
}

export interface ParsedRecipeDraft {
  title: string
  servings: number | null
  ingredients: ParsedRecipeIngredient[]
  steps: string[]
}

/** `POST /api/recipes` body. `source` is always `'user'`: the member reviewed and saved it. */
export interface SaveRecipeInput {
  title: string
  instructions: string
  ingredients: { label: string; quantity: number | null; unit: string | null; productId: null }[]
  servings: number | null
  preparationTime: number | null
  description: string | null
  tags: string[]
}
