import { defineMutation } from '../shared/define-mutation.js'
import type { SaveRecipeInput } from '../../domain/recipe/parsed-recipe-draft.js'

export const useSaveRecipeMutation = defineMutation((connector, input: SaveRecipeInput) =>
  connector.saveRecipe(input),
)

/** Persists nothing — the draft only fills the editor. */
export const useParseRecipeMutation = defineMutation(
  (connector, input: { kind: 'text'; text: string } | { kind: 'audio'; uri: string }) =>
    input.kind === 'text' ? connector.parseRecipeText(input.text) : connector.parseRecipeAudio(input.uri),
)
