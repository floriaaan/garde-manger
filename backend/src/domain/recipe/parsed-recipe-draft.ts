/**
 * The result of structuring a dictated or pasted recipe — never persisted
 * as-is: the client shows it in the editor and saves through `SaveRecipe`.
 *
 * `uncertain` flags a quantity the user did not state clearly; the model
 * must leave it `null` rather than guess.
 */
export interface ParsedRecipeIngredient {
  label: string
  quantity: number | null
  unit: string | null
  uncertain: boolean
}

export interface ParsedRecipeDraft {
  title: string
  servings: number | null
  ingredients: ParsedRecipeIngredient[]
  steps: string[]
}
