import type { ParsedRecipeDraft, SaveRecipeInput } from '../../domain/recipe/parsed-recipe-draft.js'

export interface IngredientRow {
  key: string
  label: string
  quantity: string
  unit: string
  /** Set by the dictation when the quantity wasn't said clearly; cleared once the user types one. */
  uncertain: boolean
}

export interface RecipeFormState {
  title: string
  servings: string
  preparationTime: string
  description: string
  tags: string
  ingredients: IngredientRow[]
  steps: string[]
}

let rowSeq = 0
export const newRowKey = () => `row-${++rowSeq}`

export const emptyIngredient = (): IngredientRow => ({ key: newRowKey(), label: '', quantity: '', unit: '', uncertain: false })

export const EMPTY_FORM = (): RecipeFormState => ({
  title: '',
  servings: '',
  preparationTime: '',
  description: '',
  tags: '',
  ingredients: [emptyIngredient()],
  steps: [''],
})

export function isFormEmpty(form: RecipeFormState): boolean {
  return (
    !form.title.trim() &&
    !form.servings.trim() &&
    !form.preparationTime.trim() &&
    !form.description.trim() &&
    !form.tags.trim() &&
    form.ingredients.every((i) => !i.label.trim() && !i.quantity.trim() && !i.unit.trim()) &&
    form.steps.every((s) => !s.trim())
  )
}

export function fromParsedDraft(draft: ParsedRecipeDraft): RecipeFormState {
  return {
    ...EMPTY_FORM(),
    title: draft.title,
    servings: draft.servings !== null ? String(draft.servings) : '',
    ingredients: draft.ingredients.length
      ? draft.ingredients.map((i) => ({
          key: newRowKey(),
          label: i.label,
          quantity: i.quantity !== null ? String(i.quantity) : '',
          unit: i.unit ?? '',
          uncertain: i.uncertain,
        }))
      : [emptyIngredient()],
    steps: draft.steps.length ? draft.steps : [''],
  }
}

function toNumber(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'))
  return raw.trim() && Number.isFinite(value) && value > 0 ? value : null
}

/** Steps become the numbered `instructions` text the rest of the app already reads ("1. …\n2. …"). */
export function toSaveRecipeInput(form: RecipeFormState): SaveRecipeInput {
  const steps = form.steps.map((s) => s.trim()).filter(Boolean)
  return {
    title: form.title.trim(),
    instructions: steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    servings: toNumber(form.servings) !== null ? Math.round(toNumber(form.servings)!) : null,
    preparationTime: toNumber(form.preparationTime),
    description: form.description.trim() || null,
    tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    ingredients: form.ingredients
      .filter((i) => i.label.trim())
      .map((i) => ({ label: i.label.trim(), quantity: toNumber(i.quantity), unit: i.unit.trim() || null, productId: null })),
  }
}

/** The backend requires a title, one ingredient and instructions. */
export function canSave(form: RecipeFormState): boolean {
  const input = toSaveRecipeInput(form)
  return input.title.length > 0 && input.ingredients.length > 0 && input.instructions.length > 0
}
