import type { ParsedRecipeDraft, ParsedRecipeIngredient } from './parsed-recipe-draft.js'
import { RecipeTextParsingFailedError } from './recipe-text-parsing.errors.js'

/** Models sometimes wrap JSON in a ```json fenced block despite instructions — strip it. */
function extractJsonBlock(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  return fenced?.[1] ? fenced[1].trim() : text.trim()
}

function parseIngredient(raw: unknown): ParsedRecipeIngredient | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Record<string, unknown>
  if (typeof record.label !== 'string' || record.label.trim().length === 0) return null

  const quantity =
    typeof record.quantity === 'number' && Number.isFinite(record.quantity) && record.quantity > 0
      ? record.quantity
      : null
  const unit =
    typeof record.unit === 'string' && record.unit.trim().length > 0 ? record.unit.trim() : null

  return {
    label: record.label.trim(),
    quantity,
    unit,
    // A missing quantity is always surfaced, whatever the model claimed.
    uncertain: quantity === null || record.uncertain === true,
  }
}

function parseServings(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  const rounded = Math.round(raw)
  return rounded >= 1 && rounded <= 100 ? rounded : null
}

/**
 * Turns a model's raw answer into a `ParsedRecipeDraft`, keeping whatever is
 * usable — a single malformed ingredient must not cost the user their whole
 * dictation. Throws only when nothing usable is left.
 */
export function parseParsedRecipeDraftJson(text: string): ParsedRecipeDraft {
  let raw: unknown
  try {
    raw = JSON.parse(extractJsonBlock(text))
  } catch {
    throw new RecipeTextParsingFailedError('AI response was not valid JSON')
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new RecipeTextParsingFailedError('AI response is not a JSON object')
  }
  const record = raw as Record<string, unknown>

  const ingredients = Array.isArray(record.ingredients)
    ? record.ingredients
        .map(parseIngredient)
        .filter((i): i is ParsedRecipeIngredient => i !== null)
    : []
  const steps = Array.isArray(record.steps)
    ? record.steps
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    : []
  const title = typeof record.title === 'string' ? record.title.trim() : ''

  if (ingredients.length === 0 && steps.length === 0) {
    throw new RecipeTextParsingFailedError('AI response contained no recipe content')
  }

  return { title, servings: parseServings(record.servings), ingredients, steps }
}
